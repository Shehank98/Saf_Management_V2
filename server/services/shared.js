const { tx, query } = require('../db');
const settings = require('../lib/settings');
const secrets = require('../lib/secrets');
const pricing = require('../lib/pricing');
const avail = require('../lib/availability');
const live = require('../lib/live');
const activity = require('../lib/activity');
const qr = require('../lib/qr');
const T = require('../lib/emailTemplates');
const notify = require('./notify');
const paymentsSvc = require('./payments');
const assignments = require('./assignments');
const U = require('../lib/util');

const HOLD_MIN = 35;
const PICK_MIN = 15; // a seat someone is choosing stays locked to them this long
const sesOf = (conf, t) => { const L = settings.locOf(conf, t.location_id); return { ...settings.sessionAt(conf, t.location_id, t.session_id), park: L ? L.name : '' }; };
const ACTIVE = `('RESERVED','PAYMENT_PENDING','PAID')`;
const lockDate = (db, date) => db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['avail:' + date]);

const payUrl = (base, tripId, code) => `${base}/s/${tripId}?pay=${encodeURIComponent(code)}&k=${secrets.sign(code)}`;

async function activeSeats(db, tripId) {
  return (await db.query(`SELECT * FROM shared_seats WHERE trip_id=$1 AND status IN ${ACTIVE} ORDER BY seat_no`, [tripId])).rows;
}
const groupBy = (seats) => { const m = new Map(); seats.forEach(s => { if (!m.has(s.code)) m.set(s.code, []); m.get(s.code).push(s); }); return m; };

/**
 * The jeep guests should book on for a date + session: the first one with a free seat, or a new one
 * if a jeep is still free in the fleet. Returns null when everything is full.
 * Call inside a transaction (takes the same per-date lock as private bookings).
 */
async function ensureOpenJeep(db, date, sessionId, conf, { create = true, fresh = false, loc = null } = {}) {
  loc = loc && conf.locations[loc] ? loc : conf.defaultLoc;
  await lockDate(db, date);
  const trips = (await db.query(
    `SELECT t.*, (SELECT COUNT(*)::int FROM shared_seats s WHERE s.trip_id=t.id AND s.status IN ${ACTIVE}) AS held
       FROM shared_trips t WHERE t.date=$1 AND t.session_id=$2 AND t.location_id=$3 AND t.status IN ('OPEN','LINKS_SENT','CONFIRMED','FULL') ORDER BY t.created_at, t.id`, [date, sessionId, loc])).rows;
  // fresh = a jeep that is not already going ahead (used for "open another jeep" once a jeep has 4+ booked)
  const open = fresh ? trips.find(t => t.held < t.min_seats) : trips.find(t => t.held < t.seats);
  if (open || !create) return open || null;
  const L = conf.locations[loc];
  const s = settings.sessionAt(conf, loc, sessionId);
  if (!L || !L.active || !s || !s.active || avail.dateBlocked(date, s, conf)) return null;
  if (U.localDate(date, s.start).getTime() - Date.now() < conf.shared.autoCancelH * 3600e3) return null; // too late to fill a new jeep
  const usage = await avail.usageRange(db, date, date, loc);
  if (avail.jeepsFree(usage, date, sessionId, L.fleet) < 1) return null;
  const autoAt = new Date(U.localDate(date, s.start).getTime() - conf.shared.autoCancelH * 3600e3);
  for (let i = 0; i < 8; i++) {
    try {
      const r = await db.query(
        `INSERT INTO shared_trips(id, session_id, date, seat_price, seats, min_seats, auto_cancel_at, pay_window_h, auto, location_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,true,$9) RETURNING *`,
        [U.tripId(), sessionId, date, s.seat, conf.shared.seats, conf.shared.minSeats, autoAt, conf.shared.payWindowH, loc]);
      await activity.log(db, 'trip', r.rows[0].id, `Jeep ${trips.length + 1} opened automatically for ${date} at ${L.name}`, 'System');
      return { ...r.rows[0], held: 0 };
    } catch (e) { if (e.code !== '23505') throw e; }
  }
  return null;
}
const openJeep = async (date, sessionId, opts = {}) => { const conf = await settings.load(); return tx(db => ensureOpenJeep(db, date, sessionId, conf, opts)); };

function statusOf(trip, seats) {
  if (['STARTED', 'COMPLETED', 'CANCELLED'].includes(trip.status)) return trip.status;
  const held = seats.length, paid = seats.filter(s => s.status === 'PAID').length;
  if (held >= trip.seats) return 'FULL';
  if (paid >= trip.min_seats) return 'CONFIRMED';
  if (held >= trip.min_seats) return 'LINKS_SENT';
  return 'OPEN';
}

async function createTrip({ date, ses, price, jeep, loc }, actor) {
  const conf = await settings.load();
  loc = loc && conf.locations[loc] ? loc : conf.defaultLoc;
  const s = settings.sessionAt(conf, loc, ses);
  if (!s || !s.active) throw U.bad('Choose a session.');
  if (!U.isDate(date) || date <= U.todayStr()) throw U.bad('Pick a date in the future.');
  const seatPrice = U.clamp(U.int(price, s.seat), 0, 1_000_000);
  const created = await tx(async db => {
    await lockDate(db, date);
    const u = await avail.usageRange(db, date, date, loc);
    if (avail.jeepsFree(u, date, ses, settings.fleetOf(conf, loc)) < 1) throw U.conflict('No jeep is free for that date and session at this park.');
    const autoAt = new Date(U.localDate(date, s.start).getTime() - conf.shared.autoCancelH * 3600e3);
    let id, row;
    for (let i = 0; i < 8 && !row; i++) {
      id = U.tripId();
      try {
        row = (await db.query(
          `INSERT INTO shared_trips(id, session_id, date, seat_price, seats, min_seats, auto_cancel_at, pay_window_h, location_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
          [id, ses, date, seatPrice, conf.shared.seats, conf.shared.minSeats, autoAt, conf.shared.payWindowH, loc])).rows[0];
      } catch (e) { if (e.code !== '23505') throw e; }
    }
    if (!row) throw new Error('Could not create trip id');
    await activity.log(db, 'trip', id, 'Shared trip created', actor);
    if (jeep) {
      const res = await assignments.assign(db, { tripId: id, date, role: 'JEEP', partnerId: +jeep, fee: assignments.feeFor('JEEP', { sessionId: ses, jeeps: 1 }, conf), actor });
      if (res.partner) db.after(async () => { await tx(c => notify.jobOffer(c, res.partner, { role: 'JEEP', fee: res.fee, trip: row, aid: res.aid })); });
    }
    return row;
  });
  return created;
}

/** What the public link page may see: seat numbers only, never other guests' details. */
async function publicView(tripId, token = '') {
  const conf = await settings.load();
  const t = (await query('SELECT * FROM shared_trips WHERE id=$1', [U.normCode(tripId)])).rows[0];
  if (!t || ['CANCELLED', 'COMPLETED', 'STARTED'].includes(t.status) || t.date < U.todayStr()) return null;
  const seats = await activeSeats({ query }, t.id);
  const s = sesOf(conf, t);
  if (!s || U.localDate(t.date, s.start).getTime() <= Date.now()) return null;
  const sib = (await query(`SELECT id FROM shared_trips WHERE date=$1 AND session_id=$2 AND location_id=$3 AND status IN ('OPEN','LINKS_SENT','CONFIRMED','FULL') ORDER BY created_at, id`, [t.date, t.session_id, t.location_id])).rows.map(x => x.id);
  let nextId = null;
  if (seats.length >= t.seats) { const o = await openJeep(t.date, t.session_id, { loc: t.location_id }).catch(() => null); nextId = o && o.id !== t.id ? o.id : null; }
  const holds = await liveHolds({ query }, t.id);
  const L = settings.locOf(conf, t.location_id);
  return {
    jeepNo: sib.indexOf(t.id) + 1, nextId, loc: t.location_id, locName: L ? L.name : '', cur: t.currency || 'LKR',
    id: t.id, date: t.date, ses: t.session_id, price: t.seat_price, seatsMax: t.seats, minSeats: t.min_seats, payWindowH: t.pay_window_h,
    time: s.time, pickup: s.pickup,
    taken: seats.map(x => x.seat_no), paid: seats.filter(x => x.status === 'PAID').length, held: seats.length, allowLater: conf.shared.allowLater,
    locked: holds.filter(h => h.token !== token).map(h => h.seat_no),
    mine: holds.filter(h => token && h.token === token).map(h => ({ n: h.seat_no, until: h.expires_at })),
    holdMin: PICK_MIN, full: seats.length >= t.seats, cancelAt: t.auto_cancel_at,
  };
}

/* ---------------- Seat locks while choosing (15 minutes, per browser) ---------------- */
async function liveHolds(db, tripId) {
  return (await db.query(`SELECT seat_no, token, expires_at FROM seat_holds WHERE trip_id=$1 AND expires_at > now() ORDER BY seat_no`, [tripId])).rows;
}
const cleanToken = t => /^[A-Za-z0-9_-]{16,64}$/.test(String(t || '')) ? String(t) : null;

/**
 * Lock (on=true) or unlock a seat for this browser. Nobody else can pick a locked seat until it
 * expires. Re-locking keeps the original 15 minutes, so a seat can't be kept forever by clicking.
 */
async function holdSeat(tripId, seatNo, token, on = true) {
  token = cleanToken(token);
  if (!token) throw U.bad('Please refresh the page and try again.');
  seatNo = U.int(seatNo, 0);
  return tx(async db => {
    const t = (await db.query('SELECT * FROM shared_trips WHERE id=$1 FOR UPDATE', [U.normCode(tripId)])).rows[0];
    if (!t || ['CANCELLED', 'COMPLETED', 'STARTED'].includes(t.status)) throw U.notFound("This link isn't valid");
    if (seatNo < 1 || seatNo > t.seats) throw U.bad('Invalid seat.');
    const state = async () => {
      const holds = await liveHolds(db, t.id);
      return { taken: (await activeSeats(db, t.id)).map(x => x.seat_no), locked: holds.filter(h => h.token !== token).map(h => h.seat_no), mine: holds.filter(h => h.token === token).map(h => ({ n: h.seat_no, until: h.expires_at })) };
    };
    if (!on) {
      await db.query('DELETE FROM seat_holds WHERE trip_id=$1 AND seat_no=$2 AND token=$3', [t.id, seatNo, token]);
      return { ok: true, ...(await state()) };
    }
    if ((await activeSeats(db, t.id)).some(x => x.seat_no === seatNo)) throw U.conflict(`Seat ${seatNo} was just booked. Please pick another.`, await state());
    // A browser can't lock more seats than the jeep has left.
    const r = await db.query(
      `INSERT INTO seat_holds(trip_id, seat_no, token, expires_at) VALUES($1,$2,$3, now() + interval '${PICK_MIN} minutes')
       ON CONFLICT (trip_id, seat_no) DO UPDATE SET token=EXCLUDED.token, expires_at=EXCLUDED.expires_at
         WHERE seat_holds.expires_at <= now()
       RETURNING *`, [t.id, seatNo, token]);
    if (!r.rowCount) {
      const cur = (await db.query('SELECT token FROM seat_holds WHERE trip_id=$1 AND seat_no=$2', [t.id, seatNo])).rows[0];
      if (!cur || cur.token !== token) throw U.conflict(`Someone else is choosing seat ${seatNo} right now. Please pick another seat.`, await state());
    }
    return { ok: true, ...(await state()) };
  });
}

/** Move reserved seats to "payment pending" and email links once enough seats are held; confirm and issue tickets once enough are paid. */
async function evaluate(db, tripId) {
  const conf = await settings.load();
  const base = settings.baseUrl(conf);
  const t = (await db.query('SELECT * FROM shared_trips WHERE id=$1', [tripId])).rows[0];
  if (!t || ['CANCELLED', 'COMPLETED'].includes(t.status)) return t;
  const session = sesOf(conf, t);
  let seats = await activeSeats(db, tripId);
  const before = t.status;

  if (seats.length >= t.min_seats && !['STARTED'].includes(t.status)) {
    const reserved = seats.filter(s => s.status === 'RESERVED');
    if (reserved.length) {
      const deadline = new Date(Date.now() + t.pay_window_h * 3600e3);
      await db.query(`UPDATE shared_seats SET status='PAYMENT_PENDING', pay_deadline=$2 WHERE trip_id=$1 AND status='RESERVED'`, [tripId, deadline]);
      for (const [code, grp] of groupBy(reserved)) {
        if (!grp[0].email) continue;
        const built = T.cust_shared_pay({ trip: t, session, seats: grp.map(x => x.seat_no), amount: grp.reduce((a, x) => a + x.amount, 0), payUrl: payUrl(base, tripId, code), payWindowH: t.pay_window_h, name: grp[0].name }, { conf, base });
        await notify.send(db, 'cust_shared_pay', built, { to: grp[0].email, entity: 'trip', entityId: tripId });
      }
      await activity.log(db, 'trip', tripId, `Reached ${t.min_seats} held seats · payment links emailed (${t.pay_window_h}h to pay)`, 'System');
      seats = await activeSeats(db, tripId);
    }
  }

  const newStatus = statusOf(t, seats);
  const paidSeats = seats.filter(s => s.status === 'PAID');
  if (paidSeats.length >= t.min_seats) {
    // Trip runs: every paid guest gets a QR e-ticket (once).
    const todo = paidSeats.filter(s => !s.ticket_sent_at && s.email);
    for (const [code, grp] of groupBy(todo)) {
      const link = qr.ticketLink(base, code);
      await notify.send(db, 'cust_shared_ticket', T.cust_shared_ticket({ trip: t, session, seats: grp.map(x => x.seat_no), code, ticketUrl: link, name: grp[0].name }, { conf, base }), { to: grp[0].email, entity: 'trip', entityId: tripId, qrLink: link });
    }
    if (todo.length) {
      await db.query(`UPDATE shared_seats SET ticket_sent_at=now() WHERE id = ANY($1)`, [todo.map(s => s.id)]);
      notify.driverNoticeLater(db, { tripId }); // the driver may already be set: newly ticketed guests get the details too
    }
  }
  if (newStatus !== before) {
    await db.query('UPDATE shared_trips SET status=$2 WHERE id=$1', [tripId, newStatus]);
    if (newStatus === 'FULL') { // this jeep is full: open another one for the same day and session if the fleet allows
      const next = await ensureOpenJeep(db, t.date, t.session_id, conf);
      if (next) await activity.log(db, 'trip', tripId, `Jeep full · next jeep ${next.id} opened for ${t.date}`, 'System');
    }
    if (['CONFIRMED', 'FULL'].includes(newStatus) && !['CONFIRMED', 'FULL'].includes(before) && paidSeats.length >= t.min_seats) {
      await activity.log(db, 'trip', tripId, `${paidSeats.length} paid seats · trip confirmed · e-tickets emailed`, 'System');
      await notify.send(db, 'admin_shared_status', T.admin_shared_status({ trip: t, session, kind: 'confirmed', paid: paidSeats.length }, { conf, base }), { to: await notify.toCompany(), entity: 'trip', entityId: tripId });
    }
  }
  db.after(() => live.publish('shared', { id: tripId }));
  return { ...t, status: newStatus };
}

/** A guest picks seats on the shared link. */
/** "Go alone": if too few guests join, a guest can still go by paying for the empty seats the jeep needs to run. */
const soloOffer = (t, held) => { const need = Math.max(0, t.min_seats - held); return need ? { need, extra: need * t.seat_price, price: t.seat_price, cancelAt: t.auto_cancel_at, cur: t.currency || 'LKR' } : null; };

async function takeSeats(tripId, raw, { admin = null } = {}) {
  const conf = await settings.load();
  const base = settings.baseUrl(conf);
  const seatsWanted = [...new Set((raw.seats || []).map(n => U.int(n, 0)))].sort((a, b) => a - b);
  if (!seatsWanted.length) throw U.bad('Pick at least one seat.');
  const name = String(raw.name || '').trim().slice(0, 120);
  const phone = U.digits(raw.phone);
  const email = String(raw.email || '').trim().toLowerCase();
  if (name.length < 2) throw U.bad('Please enter your name.');
  if (phone.length < 7 || phone.length > 15) throw U.bad('Enter a valid mobile number.');
  if (!U.validEmail(email)) throw U.bad('Enter a valid email so we can send your e-ticket.');
  const cc = /^\+?\d{1,4}$/.test(String(raw.cc || '')) ? String(raw.cc).replace(/^(\d)/, '+$1') : '+94';
  const payNow = raw.pay === 'card';
  const token = cleanToken(raw.token);
  const extras = pricing.sharedExtras({ bino: !!raw.bino, guide: !!raw.guide }, conf);
  const hotel = String(raw.hotel || '').trim().slice(0, 160);
  const lat = raw.lat != null && raw.lat !== '' ? +raw.lat : null, lng = raw.lng != null && raw.lng !== '' ? +raw.lng : null;
  if (!payNow && !conf.shared.allowLater) throw U.bad('Please pay now to hold your seat.');

  const out = await tx(async db => {
    const t = (await db.query('SELECT * FROM shared_trips WHERE id=$1 FOR UPDATE', [U.normCode(tripId)])).rows[0];
    if (!t || ['CANCELLED', 'COMPLETED', 'STARTED'].includes(t.status)) throw U.notFound("This link isn't valid");
    const session = sesOf(conf, t);
    if (t.date < U.todayStr() || U.localDate(t.date, session.start).getTime() <= Date.now()) throw U.conflict('This trip has already started.');
    if (seatsWanted.some(n => n < 1 || n > t.seats)) throw U.bad('Invalid seat.');
    const taken = new Set((await activeSeats(db, t.id)).map(s => s.seat_no));
    const holds = await liveHolds(db, t.id);
    const lockedByOthers = holds.filter(h => h.token !== token).map(h => h.seat_no);
    const clash = seatsWanted.filter(n => taken.has(n) || lockedByOthers.includes(n));
    if (clash.length) throw U.conflict(`Seat ${clash.join(', ')} was just taken by someone else. Please pick another.`, { taken: [...taken], locked: lockedByOthers });
    // Pickup: free within the park's pickup range from its base; anything else meets us at the office.
    const L = settings.locOf(conf, t.location_id);
    let pickupKm = null;
    if (hotel && lat != null && lng != null && isFinite(lat) && isFinite(lng)) {
      if (!U.inSriLanka(lat, lng)) throw U.bad('That pin is outside Sri Lanka. Please drop it on your hotel.');
      pickupKm = Math.round(U.haversineKm(L.lat, L.lng, lat, lng) * 10) / 10;
      if (pickupKm > L.radiusKm) throw U.bad(`That hotel is ${pickupKm} km from our ${L.name} base. Free pickup is within ${L.radiusKm} km, so please choose "Meet at our office".`);
    }

    const mealPrice = conf.extras.meals && conf.extras.meals.active ? conf.extras.meals.price : 0;
    const code = U.seatCode();
    const status = payNow ? 'PAYMENT_PENDING' : 'RESERVED';
    const deadline = payNow ? new Date(Date.now() + HOLD_MIN * 60000) : null;
    let total = 0;
    for (const [i, n] of seatsWanted.entries()) {
      const meal = pricing.MEAL_CODES[(raw.meals || {})[n]] && (raw.meals || {})[n] !== 'No meal' ? (raw.meals || {})[n] : null;
      // Binoculars and the guide are per group: they are added to the first seat of the purchase.
      const amount = t.seat_price + (meal ? mealPrice : 0) + (i === 0 ? extras.total : 0);
      total += amount;
      await db.query(
        `INSERT INTO shared_seats(trip_id, seat_no, code, name, phone_cc, phone, email, hotel_name, meals, meal, pay_option, amount, status, pay_deadline, created_by,
                                  pickup_lat, pickup_lng, pickup_km, has_bino, has_guide)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'WEB',$15,$16,$17,$18,$19)`,
        [t.id, n, code, name, cc, phone, email, hotel || null, !!meal, meal ? pricing.MEAL_CODES[meal] : 'NONE', payNow ? 'NOW' : 'LATER', amount, status, deadline,
          pickupKm != null ? lat : null, pickupKm != null ? lng : null, pickupKm, i === 0 && extras.bino > 0, i === 0 && extras.guide > 0]);
    }
    if (token) await db.query('DELETE FROM seat_holds WHERE trip_id=$1 AND token=$2', [t.id, token]);
    let payment = null;
    if (payNow) payment = await paymentsSvc.createPending(db, { providerId: raw.provider, tripId: t.id, seatCode: code, amount: total, kind: 'FULL' });
    await activity.log(db, 'trip', t.id, `${name} took seat${seatsWanted.length > 1 ? 's' : ''} ${seatsWanted.join(', ')} (${payNow ? 'paying now' : 'reserved, pay later'})${extras.guide ? ' · guide requested' : ''}${extras.bino ? ' · binoculars' : ''}`, name);
    const after = await evaluate(db, t.id);
    const seats = await activeSeats(db, t.id);
    const held = seats.length, paid = seats.filter(s => s.status === 'PAID').length;
    const c = { conf, base };
    await notify.send(db, 'admin_new_shared', T.admin_new_shared({ trip: t, session, seats: seatsWanted, name, phone: `${cc} ${phone}`, payText: payNow ? 'Paying now (card)' : 'Reserved, not paid', held, paid, minSeats: t.min_seats, maxSeats: t.seats }, c), { to: await notify.toCompany(), entity: 'trip', entityId: t.id });
    if (!payNow && seats.find(s => s.code === code).status === 'RESERVED') { // otherwise the payment-link email already went out
      await notify.send(db, 'cust_shared_seat', T.cust_shared_seat({ trip: t, session, seats: seatsWanted, code, variant: 'reserved', name, payUrl: payUrl(base, t.id, code), minSeats: t.min_seats, payWindowH: t.pay_window_h, solo: soloOffer(t, held) }, c), { to: email, entity: 'trip', entityId: t.id });
    }
    const mine = seats.find(x => x.code === code);
    return { trip: t, code, total, payment, status: after.status, seatStatus: mine ? mine.status : status, deadline: mine ? mine.pay_deadline : null, solo: soloOffer(t, held), name, email, phone: `${cc}${phone}`, seats: seatsWanted };
  });
  out.k = secrets.sign(out.code);
  return out;
}

/** Called when a gateway confirms payment for a seat code. */
async function applySeatPayment(db, pay) {
  const conf = await settings.load();
  const base = settings.baseUrl(conf);
  const t = (await db.query('SELECT * FROM shared_trips WHERE id=$1 FOR UPDATE', [pay.trip_id])).rows[0];
  if (pay.meta && pay.meta.solo) return applySolo(db, t, pay, pay.provider);
  let seats = (await db.query(`SELECT * FROM shared_seats WHERE trip_id=$1 AND code=$2 ORDER BY seat_no`, [pay.trip_id, pay.seat_code])).rows;
  const live_ = seats.filter(s => ['RESERVED', 'PAYMENT_PENDING'].includes(s.status));
  const released = seats.filter(s => s.status === 'RELEASED');
  let toPay = live_;
  if (released.length && t.status !== 'CANCELLED') {
    // Paid after the hold expired: take the seats back if nobody else did.
    const taken = new Set((await activeSeats(db, t.id)).map(s => s.seat_no));
    const back = released.filter(s => !taken.has(s.seat_no));
    if (back.length) toPay = [...live_, ...back];
  }
  if (!toPay.length || ['CANCELLED', 'COMPLETED'].includes(t.status)) {
    const plan = await paymentsSvc.planRefund(db, { seatCode: pay.seat_code }, pay.amount);
    await activity.log(db, 'trip', t.id, `Payment ${U.fmtMoney(pay.amount, pay.currency)} for ${pay.seat_code} arrived but the seats are gone: refund started`, pay.provider);
    db.after(() => paymentsSvc.settleRefunds(plan));
    return;
  }
  await db.query(`UPDATE shared_seats SET status='PAID', pay_deadline=NULL WHERE id = ANY($1)`, [toPay.map(s => s.id)]);
  const session = sesOf(conf, t);
  const first = seats[0];
  await activity.log(db, 'trip', t.id, `${first.name} paid ${U.fmtMoney(pay.amount, pay.currency)} for seat${toPay.length > 1 ? 's' : ''} ${toPay.map(s => s.seat_no).join(', ')}`, pay.provider);
  const after = await evaluate(db, t.id);
  const ticketNow = ['CONFIRMED', 'FULL'].includes(after.status);
  if (first.email) {
    await notify.send(db, 'cust_shared_seat', T.cust_shared_seat({ trip: t, session, seats: toPay.map(s => s.seat_no), code: pay.seat_code, variant: 'paid', name: first.name, minSeats: t.min_seats, payWindowH: t.pay_window_h, solo: soloOffer(t, (await activeSeats(db, t.id)).length), ticketNow }, { conf, base }), { to: first.email, entity: 'trip', entityId: t.id });
  }
}

/** The guest opens the "pay now" link from the reminder email. */
async function payLinkInfo(tripId, code, k) {
  if (!secrets.verify(code, k)) throw U.forbidden('This payment link is not valid.');
  const seats = (await query(`SELECT * FROM shared_seats WHERE trip_id=$1 AND code=$2 AND status IN ('RESERVED','PAYMENT_PENDING','PAID') ORDER BY seat_no`, [U.normCode(tripId), code])).rows;
  if (!seats.length) throw U.notFound('Those seats are no longer held. Please pick seats again.');
  const t = (await query('SELECT * FROM shared_trips WHERE id=$1', [U.normCode(tripId)])).rows[0];
  return {
    trip: t, cur: t.currency || 'LKR', seats: seats.map(s => ({ n: s.seat_no, meal: s.meal, status: s.status })), name: seats[0].name, email: seats[0].email || '', phone: seats[0].phone_cc + seats[0].phone,
    amount: seats.filter(s => s.status !== 'PAID').reduce((a, s) => a + s.amount, 0), alreadyPaid: seats.every(s => s.status === 'PAID'),
    deadline: seats[0].pay_deadline,
  };
}

async function startPayment(tripId, code, k, providerId) {
  const info = await payLinkInfo(tripId, code, k);
  if (info.alreadyPaid) throw U.conflict('These seats are already paid.');
  if (!info.amount) throw U.conflict('Nothing to pay.');
  return tx(async db => {
    await db.query(`UPDATE shared_seats SET pay_deadline = GREATEST(COALESCE(pay_deadline, now()), now() + interval '${HOLD_MIN} minutes') WHERE trip_id=$1 AND code=$2 AND status='PAYMENT_PENDING'`, [info.trip.id, code]);
    const payment = await paymentsSvc.createPending(db, { providerId, tripId: info.trip.id, seatCode: code, amount: info.amount, kind: 'FULL' });
    return { payment, info };
  });
}

async function releaseExpired() {
  const conf = await settings.load();
  const base = settings.baseUrl(conf);
  const rows = (await query(`SELECT * FROM shared_seats WHERE status='PAYMENT_PENDING' AND pay_deadline < now()`)).rows;
  const trips = new Set();
  for (const [code, grp] of groupBy(rows)) {
    await tx(async db => {
      const upd = await db.query(`UPDATE shared_seats SET status='RELEASED' WHERE code=$1 AND status='PAYMENT_PENDING' AND pay_deadline < now() RETURNING *`, [code]);
      if (!upd.rowCount) return;
      const s0 = upd.rows[0];
      trips.add(s0.trip_id);
      await db.query(`UPDATE payments SET status='CANCELLED' WHERE seat_code=$1 AND status='PENDING'`, [code]);
      await activity.log(db, 'trip', s0.trip_id, `Seat${upd.rowCount > 1 ? 's' : ''} ${upd.rows.map(x => x.seat_no).join(', ')} released (${s0.name} did not pay in time)`, 'System');
      if (s0.pay_option === 'LATER' && s0.email) {
        const t = (await db.query('SELECT * FROM shared_trips WHERE id=$1', [s0.trip_id])).rows[0];
        await notify.send(db, 'cust_shared_released', T.cust_shared_released({ trip: t, session: sesOf(conf, t), seats: upd.rows.map(x => x.seat_no), name: s0.name }, { conf, base }), { to: s0.email, entity: 'trip', entityId: t.id });
      }
    });
  }
  for (const id of trips) await tx(db => evaluate(db, id));
  await query(`DELETE FROM seat_holds WHERE expires_at < now() - interval '1 minute'`);
  await query(`DELETE FROM shared_trips t WHERE t.auto AND t.status='OPEN' AND t.created_at < now() - interval '30 minutes' AND NOT EXISTS (SELECT 1 FROM shared_seats s WHERE s.trip_id=t.id)
                 AND NOT EXISTS (SELECT 1 FROM seat_holds h WHERE h.trip_id=t.id AND h.expires_at > now())`);
  return rows.length;
}

/** Cancel a shared trip: refund every paid seat and tell everyone. */
async function cancelTrip(tripId, { actor = 'System', reason = 'manual' } = {}) {
  const conf = await settings.load();
  const base = settings.baseUrl(conf);
  let plans = [];
  const trip = await tx(async db => {
    const t = (await db.query('SELECT * FROM shared_trips WHERE id=$1 FOR UPDATE', [U.normCode(tripId)])).rows[0];
    if (!t) throw U.notFound('Trip not found');
    if (['CANCELLED', 'COMPLETED', 'STARTED'].includes(t.status)) throw U.conflict('This trip can no longer be cancelled.');
    const seats = await activeSeats(db, t.id);
    const session = sesOf(conf, t);
    for (const [code, grp] of groupBy(seats)) {
      const paidAmt = grp.filter(s => s.status === 'PAID').reduce((a, s) => a + s.amount, 0);
      if (paidAmt) plans.push(...await paymentsSvc.planRefund(db, { seatCode: code }, paidAmt));
      await db.query(`UPDATE shared_seats SET status = CASE WHEN status='PAID' THEN 'REFUNDED' ELSE 'CANCELLED' END WHERE trip_id=$1 AND code=$2 AND status IN ${ACTIVE}`, [t.id, code]);
      await db.query(`UPDATE payments SET status='CANCELLED' WHERE seat_code=$1 AND status='PENDING'`, [code]);
      if (grp[0].email) await notify.send(db, 'cust_shared_cancel', T.cust_shared_cancel({ trip: t, session, refund: paidAmt, name: grp[0].name, privateUpgrade: conf.shared.privateUpgrade && !!conf.features.private }, { conf, base }), { to: grp[0].email, entity: 'trip', entityId: t.id });
    }
    await db.query(`UPDATE shared_trips SET status='CANCELLED' WHERE id=$1`, [t.id]);
    await db.query('DELETE FROM assignments WHERE shared_trip_id=$1', [t.id]);
    await activity.log(db, 'trip', t.id, `Trip cancelled (${reason}) · ${seats.length} guest(s) emailed · refunds started`, actor);
    await notify.send(db, 'admin_shared_status', T.admin_shared_status({ trip: t, session, kind: 'cancelled', paid: seats.filter(s => s.status === 'PAID').length }, { conf, base }), { to: await notify.toCompany(), entity: 'trip', entityId: t.id });
    db.after(() => live.publish('shared', { id: t.id }));
    return { ...t, status: 'CANCELLED' };
  });
  await paymentsSvc.settleRefunds(plans);
  return trip;
}

/** Hourly: cancel trips that are under the minimum paid seats at their deadline. */
async function autoCancel() {
  const r = await query(`SELECT id FROM shared_trips WHERE status IN ('OPEN','LINKS_SENT','CONFIRMED','FULL') AND auto_cancel_at <= now()`);
  let n = 0;
  for (const { id } of r.rows) {
    const t = (await query('SELECT min_seats FROM shared_trips WHERE id=$1', [id])).rows[0];
    const paid = (await query(`SELECT COUNT(*)::int n FROM shared_seats WHERE trip_id=$1 AND status='PAID'`, [id])).rows[0].n;
    if (paid < t.min_seats) { try { await cancelTrip(id, { reason: 'not enough paid seats' }); n++; } catch (e) { console.error('[shared] auto-cancel failed', id, e.message); } }
  }
  return n;
}

/* ---------------- Go alone ----------------
   If too few guests join, a guest can still go: they pay for their own seats plus the empty seats the jeep
   needs to run. The empty seats become PAID seats of the same booking code (solo=true, nobody sits there),
   so the jeep reaches its minimum, confirms and e-tickets go out as normal. */

/** What a guest (booking code) would pay to go alone right now. */
async function soloQuote(db, t, code) {
  const seats = await activeSeats(db, t.id);
  const mine = seats.filter(s => s.code === code);
  const paid = seats.filter(s => s.status === 'PAID').length;
  const myUnpaid = mine.filter(s => s.status !== 'PAID');
  const need = Math.max(0, t.min_seats - paid - myUnpaid.length);
  const own = myUnpaid.reduce((a, s) => a + s.amount, 0);
  return { need, free: t.seats - seats.length, own, ownSeats: myUnpaid.map(s => s.seat_no), seats: mine.map(s => s.seat_no), price: t.seat_price, extra: need * t.seat_price, total: own + need * t.seat_price, cur: t.currency || 'LKR', cancelAt: t.auto_cancel_at, mine };
}
const SOLO_OPEN = ['OPEN', 'LINKS_SENT'];
function soloCheck(t, q) {
  if (!t || !SOLO_OPEN.includes(t.status)) throw U.conflict(t && ['CONFIRMED', 'FULL'].includes(t.status) ? 'This jeep already has enough guests, so it is going ahead.' : 'This trip is closed.');
  if (!q.mine.length) throw U.notFound('Those seats are no longer held.');
  if (!q.need) throw U.conflict('Paying for your own seats is enough for this jeep to go ahead.');
  if (q.need > q.free) throw U.conflict('Other guests are holding seats on this jeep. Please contact us and we will sort it out.');
}

/** Turn `n` empty seats into PAID solo seats for this booking code. Returns the seat numbers. */
async function fillSoloSeats(db, t, first, n) {
  const taken = new Set((await activeSeats(db, t.id)).map(s => s.seat_no));
  const held = new Set((await db.query(`SELECT seat_no FROM seat_holds WHERE trip_id=$1 AND expires_at > now()`, [t.id])).rows.map(r => r.seat_no));
  const free = [];
  for (let i = 1; i <= t.seats; i++) if (!taken.has(i)) free.push(i);
  free.sort((a, b) => (held.has(a) - held.has(b)) || a - b); // seats nobody is looking at first
  const pick = free.slice(0, n);
  for (const no of pick) {
    await db.query(`INSERT INTO shared_seats(trip_id, seat_no, code, name, phone_cc, phone, email, hotel_name, pay_option, amount, status, solo, created_by, currency, fx)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,'NOW',$9,'PAID',true,'SOLO',$10,$11)`,
      [t.id, no, first.code, first.name, first.phone_cc, first.phone, first.email, first.hotel_name, t.seat_price, first.currency || 'LKR', first.fx || 1]);
  }
  if (pick.length) await db.query(`DELETE FROM seat_holds WHERE trip_id=$1 AND seat_no = ANY($2)`, [t.id, pick]).catch(() => {});
  return pick;
}

/** Guest pays online to go alone. Returns { payment, info } like startPayment. */
async function startSoloPayment(tripId, code, k, providerId) {
  if (!secrets.verify(code, k)) throw U.forbidden('This payment link is not valid.');
  return tx(async db => {
    const t = (await db.query('SELECT * FROM shared_trips WHERE id=$1 FOR UPDATE', [U.normCode(tripId)])).rows[0];
    const q = t ? await soloQuote(db, t, code) : null;
    soloCheck(t, q || { mine: [] });
    await db.query(`UPDATE shared_seats SET pay_deadline = GREATEST(COALESCE(pay_deadline, now()), now() + interval '${HOLD_MIN} minutes') WHERE trip_id=$1 AND code=$2 AND status='PAYMENT_PENDING'`, [t.id, code]);
    const payment = await paymentsSvc.createPending(db, { providerId, tripId: t.id, seatCode: code, amount: q.total, kind: 'FULL', meta: { solo: q.need } });
    const f = q.mine[0];
    return { payment, info: { trip: t, name: f.name, email: f.email || '', phone: f.phone_cc + f.phone } };
  });
}

/** A confirmed go-alone payment (online or cash): pay the guest's own seats, add the empty seats, confirm the jeep. */
async function applySolo(db, t, pay, method) {
  const seats = (await db.query(`SELECT * FROM shared_seats WHERE trip_id=$1 AND code=$2 ORDER BY seat_no`, [t.id, pay.seat_code])).rows;
  const mine = seats.filter(s => ['RESERVED', 'PAYMENT_PENDING', 'PAID'].includes(s.status));
  if (!mine.length || !SOLO_OPEN.concat(['CONFIRMED', 'FULL']).includes(t.status)) {
    const plan = await paymentsSvc.planRefund(db, { seatCode: pay.seat_code }, pay.amount);
    await activity.log(db, 'trip', t.id, `Go-alone payment ${U.fmtMoney(pay.amount, pay.currency)} from ${pay.seat_code} arrived but the trip is closed: refund started`, method);
    db.after(() => paymentsSvc.settleRefunds(plan));
    return;
  }
  const own = mine.filter(s => s.status !== 'PAID');
  if (own.length) await db.query(`UPDATE shared_seats SET status='PAID', pay_deadline=NULL WHERE id = ANY($1)`, [own.map(s => s.id)]);
  const paidNow = (await activeSeats(db, t.id)).filter(s => s.status === 'PAID').length;
  const want = Math.max(0, t.min_seats - paidNow), asked = +((pay.meta && pay.meta.solo) || 0);
  const added = await fillSoloSeats(db, t, mine[0], Math.min(want, asked));
  // Someone else joined in the meantime (or seats ran out): give back what was paid for seats we did not need.
  const unused = asked - added.length;
  if (unused > 0) {
    const plan = await paymentsSvc.planRefund(db, { seatCode: pay.seat_code }, unused * t.seat_price);
    db.after(() => paymentsSvc.settleRefunds(plan));
  }
  await activity.log(db, 'trip', t.id, `${mine[0].name} paid ${U.fmtMoney(pay.amount, pay.currency)} to go alone${added.length ? ` · empty seat${added.length > 1 ? 's' : ''} ${added.join(', ')} paid` : ''}${unused > 0 ? ` · ${unused} seat${unused > 1 ? 's' : ''} not needed, refund started` : ''}`, method);
  await evaluate(db, t.id);
}

/** Office: the guest paid the go-alone amount in cash or by bank transfer. */
async function goAloneManual(tripId, code, actor) {
  return tx(async db => {
    const t = (await db.query('SELECT * FROM shared_trips WHERE id=$1 FOR UPDATE', [U.normCode(tripId)])).rows[0];
    code = U.normCode(code);
    const q = t ? await soloQuote(db, t, code) : null;
    soloCheck(t, q || { mine: [] });
    const pay = (await db.query(`INSERT INTO payments(trip_id, seat_code, provider, amount, kind, method, status, completed_at, meta) VALUES($1,$2,'manual',$3,'FULL','CASH','SUCCEEDED',now(),$4) RETURNING *`,
      [t.id, code, q.total, JSON.stringify({ solo: q.need, by: actor })])).rows[0];
    await applySolo(db, t, { ...pay, currency: t.currency || 'LKR' }, actor);
    return { total: q.total, need: q.need };
  });
}

/** Before the cancel deadline: email every guest of a jeep that is still short, with the go-alone price and a pay link. */
async function soloWarn() {
  const conf = await settings.load(), base = settings.baseUrl(conf);
  const hours = Math.max(1, +((conf.shared || {}).soloWarnH) || 12);
  const due = (await query(`SELECT id FROM shared_trips WHERE status IN ('OPEN','LINKS_SENT') AND solo_warned_at IS NULL
      AND auto_cancel_at > now() AND auto_cancel_at <= now() + make_interval(hours => $1)`, [hours])).rows;
  let sent = 0;
  for (const { id } of due) {
    await tx(async db => {
      const t = (await db.query('SELECT * FROM shared_trips WHERE id=$1 FOR UPDATE', [id])).rows[0];
      if (!t || t.solo_warned_at || !SOLO_OPEN.includes(t.status)) return;
      const seats = await activeSeats(db, t.id);
      const session = sesOf(conf, t);
      let n = 0;
      for (const [code, grp] of groupBy(seats)) {
        const q = await soloQuote(db, t, code);
        if (!q.need || q.need > q.free || !grp[0].email) continue;
        const k = secrets.sign(code);
        await notify.send(db, 'cust_shared_solo', T.cust_shared_solo({ trip: t, session, name: grp[0].name, q, payUrl: `${base}/s/${t.id}?solo=${encodeURIComponent(code)}&k=${encodeURIComponent(k)}`, online: require('../payments').enabled().length > 0 }, { conf, base }), { to: grp[0].email, entity: 'trip', entityId: t.id });
        n++;
      }
      await db.query('UPDATE shared_trips SET solo_warned_at=now() WHERE id=$1', [t.id]);
      if (n) await activity.log(db, 'trip', t.id, `Not enough guests yet: ${n} guest${n > 1 ? 's' : ''} offered to go alone before the deadline`, 'System');
      sent += n;
    });
  }
  return sent;
}

/* ---------------- Office actions ---------------- */
async function addGuest(tripId, seatNo, { name, phone, email, status }, actor) {
  seatNo = U.int(seatNo, 0);
  const conf = await settings.load();
  return tx(async db => {
    const t = (await db.query('SELECT * FROM shared_trips WHERE id=$1 FOR UPDATE', [U.normCode(tripId)])).rows[0];
    if (!t || ['CANCELLED', 'COMPLETED'].includes(t.status)) throw U.notFound('Trip not found');
    if (seatNo < 1 || seatNo > t.seats) throw U.bad('Invalid seat.');
    if ((await activeSeats(db, t.id)).some(s => s.seat_no === seatNo)) throw U.conflict('That seat is taken.');
    if (!String(name || '').trim()) throw U.bad('Enter a name.');
    const code = U.seatCode(), paid = status === 'Paid';
    await db.query(
      `INSERT INTO shared_seats(trip_id, seat_no, code, name, phone, email, pay_option, amount, status, created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'ADMIN')`,
      [t.id, seatNo, code, String(name).trim(), U.digits(phone) || '0', String(email || '').trim().toLowerCase() || null, paid ? 'NOW' : 'LATER', t.seat_price, paid ? 'PAID' : 'RESERVED']);
    if (paid) await db.query(`INSERT INTO payments(trip_id, seat_code, provider, amount, kind, method, status, completed_at) VALUES($1,$2,'manual',$3,'FULL','CASH','SUCCEEDED',now())`, [t.id, code, t.seat_price]);
    await activity.log(db, 'trip', t.id, `Admin added ${String(name).trim()} to seat ${seatNo} (${paid ? 'paid' : 'not paid'})`, actor);
    return evaluate(db, t.id);
  });
}

async function markPaid(tripId, seatNo, actor) {
  return tx(async db => {
    const t = (await db.query('SELECT * FROM shared_trips WHERE id=$1 FOR UPDATE', [U.normCode(tripId)])).rows[0];
    if (!t) throw U.notFound('Trip not found');
    const s = (await db.query(`SELECT * FROM shared_seats WHERE trip_id=$1 AND seat_no=$2 AND status IN ('RESERVED','PAYMENT_PENDING')`, [t.id, U.int(seatNo, 0)])).rows[0];
    if (!s) throw U.notFound('Seat not found');
    // Mark every seat of the same purchase, they share one code and one ticket.
    const grp = (await db.query(`SELECT * FROM shared_seats WHERE trip_id=$1 AND code=$2 AND status IN ('RESERVED','PAYMENT_PENDING')`, [t.id, s.code])).rows;
    const amount = grp.reduce((a, x) => a + x.amount, 0);
    await db.query(`UPDATE shared_seats SET status='PAID', pay_deadline=NULL WHERE id = ANY($1)`, [grp.map(x => x.id)]);
    await db.query(`UPDATE payments SET status='CANCELLED' WHERE seat_code=$1 AND status='PENDING'`, [s.code]);
    await db.query(`INSERT INTO payments(trip_id, seat_code, provider, amount, kind, method, status, completed_at) VALUES($1,$2,'manual',$3,'FULL','CASH','SUCCEEDED',now())`, [t.id, s.code, amount]);
    await activity.log(db, 'trip', t.id, `${s.name} marked as paid (cash) for seat${grp.length > 1 ? 's' : ''} ${grp.map(x => x.seat_no).join(', ')}`, actor);
    return evaluate(db, t.id);
  });
}

async function removeGuest(tripId, seatNo, actor) {
  let plan = [];
  const r = await tx(async db => {
    const t = (await db.query('SELECT * FROM shared_trips WHERE id=$1 FOR UPDATE', [U.normCode(tripId)])).rows[0];
    if (!t) throw U.notFound('Trip not found');
    const s = (await db.query(`SELECT * FROM shared_seats WHERE trip_id=$1 AND seat_no=$2 AND status IN ${ACTIVE}`, [t.id, U.int(seatNo, 0)])).rows[0];
    if (!s) throw U.notFound('Seat not found');
    if (t.status === 'STARTED') throw U.conflict('The trip has started.');
    const wasPaid = s.status === 'PAID';
    await db.query(`UPDATE shared_seats SET status=$2 WHERE id=$1`, [s.id, wasPaid ? 'REFUNDED' : 'CANCELLED']);
    if (wasPaid) plan = await paymentsSvc.planRefund(db, { seatCode: s.code }, s.amount);
    await activity.log(db, 'trip', t.id, `Seat ${s.seat_no} (${s.name}) removed${wasPaid ? ' · refund started' : ''}`, actor);
    return evaluate(db, t.id);
  });
  await paymentsSvc.settleRefunds(plan);
  return r;
}

async function remind(tripId, actor) {
  const conf = await settings.load();
  const base = settings.baseUrl(conf);
  return tx(async db => {
    const t = (await db.query('SELECT * FROM shared_trips WHERE id=$1 FOR UPDATE', [U.normCode(tripId)])).rows[0];
    if (!t || ['CANCELLED', 'COMPLETED'].includes(t.status)) throw U.notFound('Trip not found');
    const unpaid = (await activeSeats(db, t.id)).filter(s => s.status !== 'PAID');
    const deadline = new Date(Date.now() + t.pay_window_h * 3600e3);
    await db.query(`UPDATE shared_seats SET status='PAYMENT_PENDING', pay_deadline=$2 WHERE trip_id=$1 AND status IN ('RESERVED','PAYMENT_PENDING')`, [t.id, deadline]);
    let n = 0;
    for (const [code, grp] of groupBy(unpaid)) {
      if (!grp[0].email) continue;
      await notify.send(db, 'cust_shared_pay', T.cust_shared_pay({ trip: t, session: sesOf(conf, t), seats: grp.map(x => x.seat_no), amount: grp.reduce((a, x) => a + x.amount, 0), payUrl: payUrl(base, t.id, code), payWindowH: t.pay_window_h, name: grp[0].name }, { conf, base }), { to: grp[0].email, entity: 'trip', entityId: t.id });
      n++;
    }
    await activity.log(db, 'trip', t.id, `Payment reminders re-sent to ${n} guest(s)`, actor);
    return n;
  });
}

async function assignPartners(tripId, { jeep, guide, meals }, actor) {
  const conf = await settings.load();
  return tx(async db => {
    const t = (await db.query('SELECT * FROM shared_trips WHERE id=$1', [U.normCode(tripId)])).rows[0];
    if (!t || ['CANCELLED', 'COMPLETED'].includes(t.status)) throw U.notFound('Trip not found');
    const held = (await activeSeats(db, t.id)).length;
    for (const [role, pid] of [['JEEP', jeep], ['GUIDE', guide], ['MEALS', meals]]) {
      if (pid === undefined) continue;
      const mealN = role === 'MEALS' ? (await db.query(`SELECT COUNT(*)::int n FROM shared_seats WHERE trip_id=$1 AND status IN ('RESERVED','PAYMENT_PENDING','PAID') AND meals`, [t.id])).rows[0].n : 0;
      const fee = assignments.feeFor(role, { sessionId: t.session_id, jeeps: 1, mealN }, conf);
      const res = await assignments.assign(db, { tripId: t.id, date: t.date, role, partnerId: pid ? +pid : null, fee, actor });
      if (res.partner && role === 'MEALS') { await assignments.mealOrderAssigned(db, res); continue; }
      if (res.partner) db.after(async () => { await tx(c => notify.jobOffer(c, res.partner, { role, fee, trip: { ...t, heldCount: held }, aid: res.aid })); });
    }
    return t;
  });
}

module.exports = { soloQuote, startSoloPayment, goAloneManual, soloWarn, soloOffer, holdSeat, liveHolds, ensureOpenJeep, openJeep, createTrip, publicView, evaluate, takeSeats, applySeatPayment, payLinkInfo, startPayment, releaseExpired, cancelTrip, autoCancel, addGuest, markPaid, removeGuest, remind, assignPartners, activeSeats, groupBy, payUrl };
