// Starting a trip (QR scan), finishing it, and the partner payout lines created at the start.
const { tx, query } = require('../db');
const settings = require('../lib/settings');
const secrets = require('../lib/secrets');
const live = require('../lib/live');
const activity = require('../lib/activity');
const T = require('../lib/emailTemplates');
const notify = require('./notify');
const U = require('../lib/util');

const bad = (title, msg) => ({ kind: 'bad', title, msg });
const warn = (title, msg, extra = {}) => ({ kind: 'warn', title, msg, ...extra });

async function partnerFor(db, where, key, role) {
  const r = await db.query(
    `SELECT a.*, p.name, p.type FROM assignments a JOIN partners p ON p.id=a.partner_id
      WHERE a.${where}=$1 AND a.role=$2 AND a.status<>'DECLINED' ORDER BY a.id LIMIT 1`, [key, role]);
  return r.rows[0] || null;
}

/** If the scanning partner has no job entry yet (the office hadn't assigned them), they take the job. */
async function adoptRole(db, actor, where, key, ids, conf, sessionId, jeeps) {
  if (actor.kind !== 'PARTNER') return;
  const role = actor.type === 'JEEP_DRIVER' ? 'JEEP' : actor.type === 'GUIDE' ? 'GUIDE' : null;
  if (!role) return;
  const have = await partnerFor(db, where, key, role);
  if (have) { if (have.status === 'OFFERED' && have.partner_id === actor.id) await db.query(`UPDATE assignments SET status='ACCEPTED', responded_at=now() WHERE id=$1`, [have.id]); return; }
  const fee = role === 'JEEP' ? jeeps * (conf.costs.jeepFee[sessionId] || 0) : jeeps * (conf.costs.guideFee[sessionId] || 0);
  await db.query(`INSERT INTO assignments(${where}, partner_id, role, fee, status, responded_at) VALUES($1,$2,$3,$4,'ACCEPTED',now())`, [key, actor.id, role, fee]);
}

async function defaultMealSupplier(db) {
  const r = await db.query(`SELECT id FROM partners WHERE type='MEAL_SUPPLIER' AND status='ACTIVE' ORDER BY id LIMIT 1`);
  return r.rows[0] ? r.rows[0].id : null;
}

async function insertLines(db, lines, ctxRow) {
  for (const l of lines) {
    if (!(l.amount > 0)) continue;
    await db.query(
      `INSERT INTO payout_lines(partner_id, booking_id, shared_trip_id, trip_code, trip_date, session_id, role, qty, amount, status)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [l.partner, ctxRow.bookingId || null, ctxRow.tripId || null, ctxRow.code, ctxRow.date, ctxRow.sessionId, l.role, l.qty, l.amount, l.partner ? 'UNPAID' : 'NA']);
  }
}

function canScan(actor, conf, assignedPartnerIds) {
  if (actor.kind === 'ADMIN' || actor.kind === 'TEMP') return true; // a temporary link is already tied to its one trip
  return conf.partners.scanAny || assignedPartnerIds.includes(actor.id);
}

/** The jeep job on a trip right now (driver + the vehicle doing it). */
async function currentDriver(where, key) {
  const temp = await require('./tempDrivers').activeFor({ query }, where, key);
  if (temp) return { temp: true, id: temp.id, partner_id: null, name: temp.name, plate: temp.plate, phone: temp.phone };
  return (await query(
    `SELECT a.*, p.name, p.phone, COALESCE(a.vehicle_plate, p.vehicle_plate) AS plate FROM assignments a JOIN partners p ON p.id=a.partner_id
      WHERE a.${where}=$1 AND a.role='JEEP' AND a.status<>'DECLINED' ORDER BY a.id DESC LIMIT 1`, [key])).rows[0] || null;
}
/**
 * Only the driver who holds the jeep job (or the office) can start the trip from a QR scan.
 * If the office has not assigned a driver yet, the first driver who scans takes the job.
 * Returns null when allowed, or an error result to show on the scanner.
 */
function startBlock(actor, drv) {
  if (actor.kind === 'ADMIN') return null;
  const who = drv ? `${drv.name}${drv.plate ? ' (' + drv.plate + ')' : ''}` : '';
  if (drv && drv.temp) {
    if (actor.kind === 'TEMP' && actor.id === drv.id) return null;
    return bad('✕ Handed to a temporary driver', `This trip was handed to ${who} with a one-trip link. Only they, or the office, can start it.`);
  }
  if (actor.kind === 'TEMP') return bad('✕ Link not active', 'This temporary link has been stopped or has expired. Please call the office.');
  if (actor.type !== 'JEEP_DRIVER') return bad('✕ Only the driver can start', drv ? `This trip is started by the assigned driver: ${who}.` : 'Only a jeep driver can start this trip.');
  if (drv && drv.partner_id !== actor.id) return bad('✕ Not your trip', `This trip is assigned to ${who}. Only that driver can start it. If you are driving instead, ask the office or ${drv.name} to hand the job to you.`);
  return null;
}

/**
 * POST /api/checkin. The first scan of a confirmed ticket on its day starts the trip:
 * status STARTED, payout lines created, guest emailed, dashboard updated.
 */
async function checkin({ code, sig, force = false, preview = false, actor }) {
  code = U.normCode(code);
  if (!code) return bad('Enter a code', 'Type the booking code or scan the QR.');
  if (sig && !secrets.verify(code, sig)) return bad('✕ Not our ticket', 'This QR code is not valid. Check the code, or the QR may not be ours.');
  const conf = await settings.load();
  const today = U.todayStr();

  const booking = (await query('SELECT * FROM bookings WHERE code=$1', [code])).rows[0];
  const seat0 = booking ? null : (await query(`SELECT trip_id FROM shared_seats WHERE code=$1 LIMIT 1`, [code])).rows[0];
  if (actor.kind === 'TEMP' && (booking ? booking.id : seat0 && seat0.trip_id) !== actor.tempTrip) return bad('✕ Not this trip', 'This ticket is for a different trip. Your link only works for the trip you were given.');
  if (booking) return checkinPrivate(booking, { force, preview, actor, conf, today });
  const seat = (await query(`SELECT * FROM shared_seats WHERE code=$1 ORDER BY seat_no LIMIT 1`, [code])).rows[0];
  if (seat) return checkinShared(seat, { force, preview, actor, conf, today });
  return bad('✕ Not found', `No ticket with code ${code}. Check the code, or the QR may not be ours.`);
}

async function checkinPrivate(b0, { force, preview, actor, conf, today }) {
  const session = conf.sessions[b0.session_id];
  const assigned = (await query(`SELECT partner_id FROM assignments WHERE booking_id=$1 AND status<>'DECLINED'`, [b0.id])).rows.map(r => r.partner_id);
  if (!canScan(actor, conf, assigned)) return startBlock(actor, await currentDriver('booking_id', b0.id)) || bad('✕ Not your trip', `${b0.code} is assigned to another driver.`);
  if (['CANCELLED', 'DECLINED'].includes(b0.status)) return bad('✕ Cancelled', `${b0.code} · ${b0.lead_name} was cancelled. Don't board.`);
  if (['REQUEST', 'PENDING_PAYMENT'].includes(b0.status)) return bad('! Not confirmed yet', `${b0.code} is still a request. The office must confirm it first.`);
  if (b0.status === 'COMPLETED') return bad('! Already completed', `This safari finished on ${U.shortDate(b0.date)}.`);
  const info = b => ({ code: b.code, name: b.lead_name, guests: b.guests, sessionName: session.name, email: b.email, balance: b.total - b.paid, startedAt: b.started_at ? U.hhmm(b.started_at) : null, kind: 'Private' });
  if (b0.status === 'STARTED') return warn('Already started', `${b0.code} started at ${U.hhmm(b0.started_at)}. Nothing else to do.`, { info: info(b0) });
  const drv0 = await currentDriver('booking_id', b0.id);
  const blocked = startBlock(actor, drv0);
  if (blocked) return blocked;
  if (b0.date !== today && !force) return warn('! Different day', `This ticket is for ${U.niceDate(b0.date)} (${session.short}).`, { canForce: true });
  // Scanning only looks the ticket up; the driver taps "Start the trip" to actually begin.
  if (preview) return { kind: 'ready', title: 'Ready to start', info: { ...info(b0), mealsText: await mealsText(b0), driver: drv0 ? drv0.name : '', plate: drv0 ? drv0.plate || '' : '' } };

  const started = await tx(async db => {
    const b = (await db.query('SELECT * FROM bookings WHERE id=$1 FOR UPDATE', [b0.id])).rows[0];
    if (b.status !== 'CONFIRMED') return null;
    const d1 = await currentDriver('booking_id', b.id);
    if (startBlock(actor, d1)) throw U.forbidden('Only the assigned driver can start this trip.');
    await adoptRole(db, actor, 'booking_id', b.id, null, conf, b.session_id, b.jeeps);
    const jeep = await partnerFor(db, 'booking_id', b.id, 'JEEP');
    const guide = await partnerFor(db, 'booking_id', b.id, 'GUIDE');
    const mealPartner = (await partnerFor(db, 'booking_id', b.id, 'MEALS'));
    const mealN = b.has_meals ? (await db.query(`SELECT COUNT(*)::int n FROM booking_meals WHERE booking_id=$1 AND preference<>'NONE'`, [b.id])).rows[0].n : 0;
    const c = conf.costs;
    const lines = [{ partner: jeep ? jeep.partner_id : null, role: 'JEEP', qty: b.jeeps, amount: b.jeeps * (c.jeepFee[b.session_id] || 0) }];
    if (guide) lines.push({ partner: guide.partner_id, role: 'GUIDE', qty: b.jeeps, amount: b.jeeps * (c.guideFee[b.session_id] || 0) });
    if (mealN) lines.push({ partner: mealPartner ? mealPartner.partner_id : await defaultMealSupplier(db), role: 'MEALS', qty: mealN, amount: mealN * c.mealCost });
    if (b.has_cam) lines.push({ partner: null, role: 'CAMERA', qty: 1, amount: c.camCost });
    // costs the office already typed in by hand win over the standard fees
    if (!(await require('./costs').hasLines(db, b.code))) await insertLines(db, lines, { bookingId: b.id, code: b.code, date: b.date, sessionId: b.session_id });
    const r = await db.query(`UPDATE bookings SET status='STARTED', started_at=now(), started_by=$2 WHERE id=$1 RETURNING *`, [b.id, actor.name]);
    await activity.log(db, 'booking', b.code, `Trip started ${U.hhmm(r.rows[0].started_at)} (ticket scanned) · “safari started” email sent`, actor.name);
    const row = r.rows[0];
    db.after(async () => {
      await tx(c2 => notify.started(c2, row, { startedAt: U.hhmm(row.started_at), by: actor.name }));
      live.publish('started', { code: row.code, name: row.lead_name, at: U.hhmm(row.started_at), by: actor.name });
    });
    return row;
  });
  if (!started) { const cur = (await query('SELECT * FROM bookings WHERE id=$1', [b0.id])).rows[0]; return warn('Already started', `${cur.code} started at ${cur.started_at ? U.hhmm(cur.started_at) : '-'}. Nothing else to do.`, { info: info(cur) }); }
  const meals = started.has_meals ? (await query(`SELECT preference FROM booking_meals WHERE booking_id=$1 ORDER BY guest_no`, [started.id])).rows.map(r => r.preference) : [];
  return { kind: 'ok', title: 'Trip started', info: { ...info(started), meals: meals.length ? meals : null, mealsText: await mealsText(started) } };
}

async function mealsText(b) {
  if (!b.has_meals) return '';
  const { MEAL_LABELS, mealSummary } = require('../lib/pricing');
  const prefs = (await query(`SELECT preference FROM booking_meals WHERE booking_id=$1 ORDER BY guest_no`, [b.id])).rows.map(r => MEAL_LABELS[r.preference]);
  return mealSummary(prefs, b.allergy_note);
}

async function checkinShared(s0, { force, preview, actor, conf, today }) {
  const t0 = (await query('SELECT * FROM shared_trips WHERE id=$1', [s0.trip_id])).rows[0];
  const session = settings.sessionAt(conf, t0.location_id, t0.session_id);
  const assigned = (await query(`SELECT partner_id FROM assignments WHERE shared_trip_id=$1 AND status<>'DECLINED'`, [t0.id])).rows.map(r => r.partner_id);
  if (!canScan(actor, conf, assigned)) return startBlock(actor, await currentDriver('shared_trip_id', t0.id)) || bad('✕ Not your trip', `${t0.id} is assigned to another driver.`);
  if (t0.status === 'CANCELLED') return bad('✕ Trip cancelled', `${t0.id} was cancelled. Don't board.`);
  const seats = (await query(`SELECT * FROM shared_seats WHERE trip_id=$1 AND code=$2 AND status IN ('RESERVED','PAYMENT_PENDING','PAID') ORDER BY seat_no`, [t0.id, s0.code])).rows;
  if (!seats.length) return bad('✕ Seat released', `The seats on ${s0.code} are no longer held.`);
  if (seats.some(s => s.status !== 'PAID')) return bad('! Not paid yet', `${s0.name} has not paid for seat ${seats.map(s => s.seat_no).join(', ')}. Collect payment first, or ask the office to mark it paid.`);
  if (t0.status === 'COMPLETED') return bad('! Already completed', `This safari finished on ${U.shortDate(t0.date)}.`);
  const people = seats.filter(s => !s.solo); // seats paid to "go alone" carry nobody
  const info = (startedAt, at) => ({ code: s0.code, name: s0.name, guests: people.length || 1, sessionName: 'Shared · ' + session.name, email: s0.email, balance: 0, startedAt, kind: 'Shared', seats: people.map(s => s.seat_no), checkedInAt: at });
  if (seats.every(s => s.checked_in_at)) return warn('Already checked in', `${s0.name} (seat ${seats.map(s => s.seat_no).join(', ')}) is already on board.`, { info: info(t0.started_at ? U.hhmm(t0.started_at) : null) });
  const drv0 = await currentDriver('shared_trip_id', t0.id);
  const blocked = startBlock(actor, drv0);
  if (blocked) return blocked;
  if (t0.date !== today && !force) return warn('! Different day', `This ticket is for ${U.niceDate(t0.date)} (${session.short}).`, { canForce: true });
  if (preview) return { kind: 'ready', action: 'board', title: 'Ready to board', info: { ...info(t0.started_at ? U.hhmm(t0.started_at) : null), mealsText: '', driver: drv0 ? drv0.name : '', plate: drv0 ? drv0.plate || '' : '' }, tripRunning: t0.status === 'STARTED' };

  // Shared jeeps pick up several groups: scanning a ticket marks that group ON BOARD.
  // The safari itself starts when the driver taps "Start the safari" (startShared).
  const boarded = await tx(async db => {
    const t = (await db.query('SELECT * FROM shared_trips WHERE id=$1 FOR UPDATE', [t0.id])).rows[0];
    if (startBlock(actor, await currentDriver('shared_trip_id', t.id))) throw U.forbidden('Only the assigned driver can board guests on this trip.');
    await adoptRole(db, actor, 'shared_trip_id', t.id, null, conf, t.session_id, 1);
    await db.query(`UPDATE shared_seats SET checked_in_at=now() WHERE trip_id=$1 AND code=$2 AND checked_in_at IS NULL`, [t.id, s0.code]);
    if (t.next_code === s0.code) await db.query(`UPDATE shared_trips SET next_code=NULL, next_at=NULL WHERE id=$1`, [t.id]);
    await activity.log(db, 'trip', t.id, `${s0.name} on board (seat ${seats.map(s => s.seat_no).join(', ')})${t.status === 'STARTED' ? '' : ' · pickup run'}`, actor.name);
    db.after(() => live.publish('shared', { id: t.id }));
    let run = await pickupRun(db, t.id);
    // The system keeps the run going: the closest guest still waiting becomes "next" and is told the driver is coming.
    const nxt = t.status === 'STARTED' ? null : run.groups.find(g => !g.boarded);
    if (nxt) {
      const row = (await db.query(`SELECT * FROM shared_seats WHERE trip_id=$1 AND code=$2 AND status='PAID' ORDER BY seat_no LIMIT 1`, [t.id, nxt.code])).rows[0];
      if (row) { await markNext(db, t, row, actor, conf); run = await pickupRun(db, t.id); }
    }
    return run;
  });
  const left = boarded.groups.filter(g => !g.boarded).length;
  const running = t0.status === 'STARTED';
  return { kind: 'ok', boarded: true, title: running ? 'On board' : `On board · ${left ? left + ' more to pick up' : 'everyone is on board'}`,
    info: { ...info(running ? U.hhmm(t0.started_at) : null, U.hhmm(new Date())), left, running, tripId: t0.id } };
}

/** Order a pickup run like a real driver would drive it: first the guest closest to where the driver is now,
 *  then the closest to that pickup, and so on. Guests already on board stay at the top in the order they boarded. */
function orderRun(groups, base, drv) {
  const at = g => (g.lat != null && g.lng != null ? { lat: +g.lat, lng: +g.lng } : base ? { lat: +base.lat, lng: +base.lng } : null);
  const dist = (a, b) => (a && b ? Math.round(U.haversineKm(a.lat, a.lng, b.lat, b.lng) * 10) / 10 : null);
  const done = groups.filter(g => g.boarded).sort((a, b) => (a.boardedAt || 0) - (b.boardedAt || 0));
  let left = groups.filter(g => !g.boarded);
  const last = done[done.length - 1];
  let ref = null, from = '';
  if (last && at(last)) { ref = at(last); from = 'last'; } else if (drv) { ref = drv; from = 'you'; } else if (base) { ref = { lat: +base.lat, lng: +base.lng }; from = 'base'; }
  const out = [];
  if (!ref) { left.sort((a, b) => (b.km ?? -1) - (a.km ?? -1)); left.forEach(g => out.push({ ...g, leg: null, legFrom: '' })); }
  else {
    while (left.length) {
      let best = 0, bd = Infinity;
      left.forEach((g, i) => { const d = dist(ref, at(g)); if (d != null && d < bd) { bd = d; best = i; } });
      const g = left.splice(best, 1)[0];
      out.push({ ...g, leg: bd === Infinity ? null : bd, legFrom: out.length ? 'previous' : from });
      ref = at(g) || ref;
    }
  }
  const res = [...done.map(g => ({ ...g, leg: null, legFrom: '' })), ...out];
  const firstLeft = res.find(g => !g.boarded);
  res.forEach(g => { g.suggest = !!firstLeft && g.code === firstLeft.code; });
  return res;
}

/** Everything the driver needs for the pickup run of a shared jeep: groups in driving order, pins, who is on board, who is next. */
async function pickupRun(db, tripId) {
  const conf = await settings.load();
  const t = (await db.query('SELECT * FROM shared_trips WHERE id=$1', [tripId])).rows[0];
  if (!t) throw U.notFound('Trip not found');
  const L = settings.locOf(conf, t.location_id), s = settings.sessionAt(conf, t.location_id, t.session_id);
  const seats = (await db.query(`SELECT * FROM shared_seats WHERE trip_id=$1 AND status='PAID' ORDER BY seat_no`, [tripId])).rows;
  const by = new Map();
  for (const x of seats) {
    if (!by.has(x.code)) by.set(x.code, { code: x.code, name: x.name, phone: `${x.phone_cc} ${x.phone}`.trim(), seats: [], hotel: x.hotel_name || '', lat: x.pickup_lat, lng: x.pickup_lng, km: x.pickup_km == null ? null : +x.pickup_km, boarded: true, boardedAt: 0 });
    const g = by.get(x.code); if (!x.solo) g.seats.push(x.seat_no); if (!x.checked_in_at) g.boarded = false; else g.boardedAt = Math.max(g.boardedAt, new Date(x.checked_in_at).getTime());
  }
  const base = L ? { lat: L.lat, lng: L.lng, name: L.name, office: L.office } : null;
  const fresh = t.drv_at && t.drv_lat != null && Date.now() - new Date(t.drv_at).getTime() < 30 * 60e3;
  const drv = fresh ? { lat: +t.drv_lat, lng: +t.drv_lng } : null;
  const groups = orderRun([...by.values()].map(g => ({ ...g, people: g.seats.length, next: t.next_code === g.code })), base, drv);
  return { id: t.id, status: t.status, date: t.date, session: { name: s.name, short: s.short, pickup: s.pickup, time: s.time },
    base, groups, next: t.next_code, driver: drv, started: t.status === 'STARTED', startedAt: t.started_at ? U.hhmm(t.started_at) : null };
}

/** Driver authority for a shared trip (assigned driver, temporary link holder, or the office). */
async function runAuth(tripId, actor) {
  const conf = await settings.load();
  const t = (await query('SELECT * FROM shared_trips WHERE id=$1', [U.normCode(tripId)])).rows[0];
  if (!t) throw U.notFound('Trip not found');
  if (actor.kind === 'TEMP' && actor.tempTrip !== t.id) throw U.forbidden('This is not your trip.');
  const blocked = startBlock(actor, await currentDriver('shared_trip_id', t.id));
  if (blocked) throw U.forbidden(blocked.msg);
  return { t, conf };
}

/** Mark a group as "next" and tell that guest the driver is on the way. */
async function markNext(db, t, g0, actor, conf) {
  await db.query(`UPDATE shared_trips SET next_code=$2, next_at=now() WHERE id=$1`, [t.id, g0.code]);
  await activity.log(db, 'trip', t.id, `Driver on the way to ${g0.name}${g0.hotel_name ? ' (' + g0.hotel_name + ')' : ''}`, actor.name);
  if (g0.email) {
    const drv = await currentDriver('shared_trip_id', t.id);
    const base = settings.baseUrl(conf), session = settings.sessionAt(conf, t.location_id, t.session_id);
    await notify.send(db, 'cust_driver_next', T.cust_driver_next({ name: g0.name, driver: drv ? drv.name : '', plate: drv ? drv.plate : '', trackUrl: require('../lib/qr').ticketLink(base, g0.code), session, hotel: g0.hotel_name }, { conf, base }), { to: g0.email, entity: 'trip', entityId: t.id });
  }
  db.after(() => live.publish('shared', { id: t.id }));
}

/** Driver picks who to collect next: that guest is told the driver is on the way. */
async function setNext(tripId, code, actor) {
  const { t, conf } = await runAuth(tripId, actor);
  if (['STARTED', 'COMPLETED', 'CANCELLED'].includes(t.status)) throw U.conflict('The pickup run is over for this trip.');
  const g = (await query(`SELECT * FROM shared_seats WHERE trip_id=$1 AND code=$2 AND status='PAID' ORDER BY seat_no`, [t.id, U.normCode(code)])).rows;
  if (!g.length) throw U.notFound('Guest not found on this trip');
  if (g.every(x => x.checked_in_at)) throw U.conflict(`${g[0].name} is already on board.`);
  await tx(async db => { await markNext(db, t, { ...g[0], code: g[0].code }, actor, conf); });
  return pickupRun({ query }, t.id);
}

/** The driver's phone shares its position while it is on the way to the next guest. */
async function driverLocation(tripId, { lat, lng }, actor) {
  const { t } = await runAuth(tripId, actor);
  lat = +lat; lng = +lng;
  if (!isFinite(lat) || !isFinite(lng) || !U.inSriLanka(lat, lng)) throw U.bad('Location outside Sri Lanka');
  if (['COMPLETED', 'CANCELLED'].includes(t.status)) return { ok: false };
  await query(`UPDATE shared_trips SET drv_lat=$2, drv_lng=$3, drv_at=now() WHERE id=$1`, [t.id, lat, lng]);
  return { ok: true };
}

/** "Start the safari": everyone (or everyone the driver could find) is on board. */
async function startShared(tripId, actor, { force = false } = {}) {
  const { conf } = await runAuth(tripId, actor);
  const run0 = await pickupRun({ query }, U.normCode(tripId));
  const onBoard = run0.groups.filter(g => g.boarded);
  if (!onBoard.length) throw U.conflict('Scan at least one guest on board first.');
  const missing = run0.groups.filter(g => !g.boarded);
  if (missing.length && !force) throw U.conflict(`${missing.map(g => g.name).join(', ')} ${missing.length > 1 ? 'are' : 'is'} not on board yet. Start anyway?`, { missing: missing.map(g => g.name), canForce: true });
  const res = await tx(async db => {
    const t = (await db.query('SELECT * FROM shared_trips WHERE id=$1 FOR UPDATE', [run0.id])).rows[0];
    if (t.status === 'STARTED') return t;
    if (['COMPLETED', 'CANCELLED'].includes(t.status)) throw U.conflict('This trip is closed.');
    const s0 = { name: onBoard[0].name };
    let startedNow = false;
    {
      await adoptRole(db, actor, 'shared_trip_id', t.id, null, conf, t.session_id, 1);
      const jeep = await partnerFor(db, 'shared_trip_id', t.id, 'JEEP');
      const guide = await partnerFor(db, 'shared_trip_id', t.id, 'GUIDE');
      const mealPartner = await partnerFor(db, 'shared_trip_id', t.id, 'MEALS');
      const mealN = (await db.query(`SELECT COUNT(*)::int n FROM shared_seats WHERE trip_id=$1 AND status='PAID' AND meals`, [t.id])).rows[0].n;
      const c = conf.costs;
      const lines = [{ partner: jeep ? jeep.partner_id : null, role: 'JEEP', qty: 1, amount: c.jeepFee[t.session_id] || 0 }];
      if (guide) lines.push({ partner: guide.partner_id, role: 'GUIDE', qty: 1, amount: c.guideFee[t.session_id] || 0 });
      if (mealN) lines.push({ partner: mealPartner ? mealPartner.partner_id : await defaultMealSupplier(db), role: 'MEALS', qty: mealN, amount: mealN * c.mealCost });
      if (!(await require('./costs').hasLines(db, t.id))) await insertLines(db, lines, { tripId: t.id, code: t.id, date: t.date, sessionId: t.session_id });
      await db.query(`UPDATE shared_trips SET status='STARTED', started_at=now(), started_by=$2 WHERE id=$1`, [t.id, actor.name]);
      await activity.log(db, 'trip', t.id, `Safari started (${onBoard.length} group${onBoard.length > 1 ? 's' : ''} on board${missing.length ? ', ' + missing.length + ' not picked up' : ''}) · guests emailed`, actor.name);
      startedNow = true;
    }
    const cur = (await db.query('SELECT * FROM shared_trips WHERE id=$1', [t.id])).rows[0];
    db.after(async () => {
      if (startedNow) {
        await tx(c2 => notify.sharedStarted(c2, cur, { startedAt: U.hhmm(cur.started_at) }));
        const guests = (await query(`SELECT COUNT(*)::int n FROM shared_seats WHERE trip_id=$1 AND status='PAID' AND NOT solo`, [t.id])).rows[0].n;
        await tx(async c2 => notify.send(c2, 'admin_started', T.admin_started({ code: t.id, guestText: `Shared trip · ${guests} guests`, by: actor.name, startedAt: U.hhmm(cur.started_at), collect: null, isShared: true }, await notify.ctx()), { to: await notify.toCompany(), entity: 'trip', entityId: t.id }));
      }
      live.publish('started', { code: t.id, name: s0.name, at: U.hhmm(cur.started_at), by: actor.name, shared: true });
    });
    await db.query(`UPDATE shared_trips SET next_code=NULL, next_at=NULL WHERE id=$1`, [t.id]);
    return cur;
  });
  return { ok: true, startedAt: res.started_at ? U.hhmm(res.started_at) : null };
}

/** Partner (or office) taps "Trip finished". */
async function finish({ code, actor }) {
  code = U.normCode(code);
  const b0 = (await query('SELECT * FROM bookings WHERE code=$1', [code])).rows[0];
  if (actor.kind === 'TEMP') {
    if ((b0 ? b0.id : code) !== actor.tempTrip) throw U.forbidden('This is not your trip.');
    return b0 ? require('./bookings').markCompleted(code, actor.name) : completeShared(code, actor.name);
  }
  if (b0) {
    const assigned = (await query(`SELECT partner_id FROM assignments WHERE booking_id=$1 AND status<>'DECLINED'`, [b0.id])).rows.map(r => r.partner_id);
    if (actor.kind === 'PARTNER' && !assigned.includes(actor.id)) throw U.forbidden('This is not your trip.');
    return require('./bookings').markCompleted(code, actor.name);
  }
  const t0 = (await query('SELECT * FROM shared_trips WHERE id=$1', [code])).rows[0];
  if (!t0) throw U.notFound('Trip not found');
  const assigned = (await query(`SELECT partner_id FROM assignments WHERE shared_trip_id=$1 AND status<>'DECLINED'`, [t0.id])).rows.map(r => r.partner_id);
  if (actor.kind === 'PARTNER' && !assigned.includes(actor.id)) throw U.forbidden('This is not your trip.');
  return completeShared(t0.id, actor.name);
}

async function completeShared(id, actorName) {
  return tx(async db => {
    const t = (await db.query('SELECT * FROM shared_trips WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!['STARTED', 'CONFIRMED', 'FULL', 'OPEN', 'LINKS_SENT'].includes(t.status)) throw U.conflict('This trip is not running.');
    if (!(await db.query(`SELECT 1 FROM shared_seats WHERE trip_id=$1 AND status='PAID' LIMIT 1`, [id])).rowCount) throw U.conflict('No paid guests on this trip. Cancel it instead.');
    await db.query(`UPDATE shared_trips SET status='COMPLETED', completed_at=now() WHERE id=$1`, [id]);
    await require('./costs').ensureDefaultLines(db, id);   // finished by hand: make sure the profit report has the partner costs
    await activity.log(db, 'trip', id, 'Completed · thank-you emails sent', actorName);
    db.after(async () => { await tx(c => notify.sharedThanks(c, t)); live.publish('shared', { id }); });
    return t;
  });
}

/** Cron: trips that ended 2 hours ago complete by themselves. */
async function autoComplete() {
  const conf = await settings.load();
  let n = 0;
  const bs = (await query(`SELECT * FROM bookings WHERE status='STARTED'`)).rows;
  for (const b of bs) {
    const end = U.localDate(b.date, conf.sessions[b.session_id].end).getTime();
    if (end + 2 * 3600e3 < Date.now()) { try { await require('./bookings').markCompleted(b.code, 'System'); n++; } catch (e) { console.error('[trips] autoComplete', b.code, e.message); } }
  }
  const ts = (await query(`SELECT * FROM shared_trips WHERE status='STARTED'`)).rows;
  for (const t of ts) {
    const end = U.localDate(t.date, settings.sessionAt(conf, t.location_id, t.session_id).end).getTime();
    if (end + 2 * 3600e3 < Date.now()) { try { await completeShared(t.id, 'System'); n++; } catch (e) { console.error('[trips] autoComplete', t.id, e.message); } }
  }
  return n;
}

module.exports = { orderRun, checkin, finish, autoComplete, completeShared, pickupRun, setNext, driverLocation, startShared };
