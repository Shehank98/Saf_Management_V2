// Builds email view-models from database rows and queues the emails.
const T = require('../lib/emailTemplates');
const mailer = require('../lib/mailer');
const settings = require('../lib/settings');
const qr = require('../lib/qr');
const secrets = require('../lib/secrets');
const { MEAL_LABELS, mealSummary } = require('../lib/pricing');
const { fmt12 } = require('../lib/util');

const ctx = async () => { const conf = await settings.load(); return { conf, base: settings.baseUrl(conf) }; };

async function loadMeals(db, bookingId) {
  const r = await db.query('SELECT guest_no, preference FROM booking_meals WHERE booking_id=$1 ORDER BY guest_no', [bookingId]);
  return r.rows.map(x => MEAL_LABELS[x.preference] || 'Non-veg');
}

/** Everything the templates need to know about a private booking. */
async function bookingView(db, b, c) {
  const session = c.conf.sessions[b.session_id] || { name: b.session_id, short: b.session_id, pickup: '', end: '00:00' };
  const prefs = b.has_meals ? await loadMeals(db, b.id) : [];
  const mealsText = b.has_meals ? mealSummary(prefs, b.allergy_note) : '';
  const extras = [b.has_meals ? 'Meal pack (' + prefs.filter(x => x !== 'No meal').length + ')' : '', b.has_bino ? 'Binoculars' : '', b.has_cam ? 'Camera' : ''].filter(Boolean).join(', ');
  const asg = await db.query('SELECT 1 FROM assignments WHERE booking_id=$1 AND role=\'JEEP\' AND status<>\'DECLINED\' LIMIT 1', [b.id]);
  return {
    id: b.id, cur: b.currency || 'LKR', code: b.code, name: b.lead_name, firstName: (b.lead_name || '').split(' ')[0], email: b.email,
    phone: `${b.phone_cc} ${b.phone}`.trim(), session: { ...session, end12: fmt12(session.end) },
    loc: b.location_id, date: b.date, guests: b.guests, jeeps: b.jeeps, status: b.status, total: b.total, paid: b.paid,
    pickupWhere: b.pickup_mode === 'HOTEL' ? (b.hotel_name || 'your hotel') : 'our office',
    mealsText, extrasText: extras, notes: b.notes, assigned: asg.rowCount > 0,
    ticketUrl: qr.ticketLink(c.base, b.code), manageUrl: `${c.base}/booking?code=${encodeURIComponent(b.code)}&k=${secrets.sign(b.code)}`,
  };
}

async function qrInline(link) {
  return [{ cid: 'qr', mime: 'image/png', base64: await qr.pngBase64(link) }];
}

async function send(db, template, built, extra = {}) {
  const inline = built.inline && built.inline.length && extra.qrLink ? await qrInline(extra.qrLink) : [];
  return mailer.enqueue(db, { template, to: extra.to, subject: built.subject, html: built.html, inline, entity: extra.entity, entityId: extra.entityId, replyTo: extra.replyTo });
}

const toCompany = async () => mailer.recipientsFor((await settings.load()));

/* ---- Private bookings ---- */
async function newRequest(db, b) {
  const c = await ctx(), v = await bookingView(db, b, c);
  await send(db, 'cust_request', T.cust_request(v, c), { to: v.email, entity: 'booking', entityId: v.code });
  await send(db, 'admin_new_request', { ...T.admin_new_private(v, c) }, { to: await toCompany(), entity: 'booking', entityId: v.code });
}

async function confirmed(db, b, { newBooking = false } = {}) {
  const c = await ctx(), v = await bookingView(db, b, c);
  await send(db, 'cust_confirmed', T.cust_confirmed(v, c), { to: v.email, entity: 'booking', entityId: v.code, qrLink: v.ticketUrl });
  await db.query('UPDATE bookings SET ticket_sent_at=now() WHERE id=$1', [b.id]);
  driverNoticeLater(db, { bookingId: b.id });
  if (newBooking) await send(db, 'admin_new_private', T.admin_new_private(v, c), { to: await toCompany(), entity: 'booking', entityId: v.code });
}

async function declined(db, b, message) {
  const c = await ctx(), v = await bookingView(db, b, c);
  await send(db, 'cust_declined', T.cust_declined(v, message, c), { to: v.email, entity: 'booking', entityId: v.code });
}

async function cancelled(db, b, { refund, pct, by }) {
  const c = await ctx(), v = await bookingView(db, b, c);
  await send(db, 'cust_cancelled', T.cust_cancelled(v, { refund, pct }, c), { to: v.email, entity: 'booking', entityId: v.code });
  await send(db, 'admin_cancelled', T.admin_cancelled(v, { refund, by }, c), { to: await toCompany(), entity: 'booking', entityId: v.code });
}

async function reminder(db, b) {
  const c = await ctx(), v = await bookingView(db, b, c);
  const a = await db.query(
    `SELECT a.role, p.name, p.phone, COALESCE(a.vehicle_plate, p.vehicle_plate) AS vehicle_plate FROM assignments a JOIN partners p ON p.id=a.partner_id
      WHERE a.booking_id=$1 AND a.status<>'DECLINED'`, [b.id]);
  const jeep = a.rows.find(x => x.role === 'JEEP'), guide = a.rows.find(x => x.role === 'GUIDE');
  await send(db, 'cust_reminder', T.cust_reminder(v, { driver: jeep && jeep.name, driverPhone: jeep && jeep.phone, plate: jeep && jeep.vehicle_plate, tracker: guide && guide.name }, c),
    { to: v.email, entity: 'booking', entityId: v.code, qrLink: v.ticketUrl });
}

async function started(db, b, { startedAt, by }) {
  const c = await ctx(), v = await bookingView(db, b, c);
  const a = await db.query(
    `SELECT a.role, p.name, p.phone, COALESCE(a.vehicle_plate, p.vehicle_plate) AS vehicle_plate FROM assignments a JOIN partners p ON p.id=a.partner_id
      WHERE a.booking_id=$1 AND a.status<>'DECLINED'`, [b.id]);
  const jeep = a.rows.find(x => x.role === 'JEEP'), guide = a.rows.find(x => x.role === 'GUIDE');
  await send(db, 'cust_started', T.cust_started(v, { startedAt, driver: jeep && jeep.name, plate: jeep && jeep.vehicle_plate, tracker: guide && guide.name }, c), { to: v.email, entity: 'booking', entityId: v.code });
  await send(db, 'admin_started', T.admin_started({ code: v.code, guestText: `${v.name} · ${v.guests} guests`, by, startedAt, collect: v.total - v.paid, cur: v.cur }, c), { to: await toCompany(), entity: 'booking', entityId: v.code });
}

async function thanks(db, b) {
  const c = await ctx(), v = await bookingView(db, b, c);
  await send(db, 'cust_thanks', T.cust_thanks(v, c), { to: v.email, entity: 'booking', entityId: v.code });
}

async function jobOffer(db, partner, { role, fee, booking, trip, aid }) {
  const c = await ctx();
  const roleLabel = { JEEP: 'Jeep + driver', GUIDE: 'Tracker / guide', MEALS: 'Meal supplier' }[role];
  let j;
  if (booking) {
    const v = await bookingView(db, booking, c);
    j = { code: v.code, date: v.date, session: v.session, roleLabel, pickupWhere: v.pickupWhere, guests: v.guests, leadName: v.name, phone: v.phone, mealsText: v.mealsText, collect: v.total - v.paid, cur: v.cur, fee, aid };
  } else {
    const session = require("../lib/settings").sessionAt(c.conf, trip.location_id, trip.session_id);
    j = { code: trip.id, date: trip.date, session, roleLabel, pickupWhere: 'several hotels (shared jeep)', guests: trip.heldCount || 0, fee, aid };
  }
  await send(db, 'vendor_job', T.vendor_job(j, c), { to: partner.email, entity: 'partner', entityId: partner.id });
  require('../lib/push').toPartner(partner.id, { title: `New job · ${j.session.short} ${j.date}`, body: `${roleLabel} · ${j.code} · fee LKR ${Number(fee || 0).toLocaleString('en-US')}. Tap to accept.`, tag: 'job-' + j.code });
}

/** A job (and its vehicle) was handed to another partner: they hold it now and can start the trip. */
async function handover(db, partner, { role, fee, code, date, session, from, plate }) {
  const c = await ctx();
  const roleLabel = { JEEP: 'Jeep + driver', GUIDE: 'Tracker / guide', MEALS: 'Meal supplier' }[role];
  await send(db, 'vendor_job', T.vendor_handover({ code, date, session, roleLabel, fee, from, plate }, c), { to: partner.email, entity: 'partner', entityId: partner.id });
  require('../lib/push').toPartner(partner.id, { title: `Job handed to you · ${session.short} ${date}`, body: `${from} gave you ${code}${plate ? ' (vehicle ' + plate + ')' : ''}. You can start the trip.`, tag: 'job-' + code });
}

async function tempDriver(db, { to, name, plate, url, trip, from }) {
  const c = await ctx();
  const session = settings.sessionAt(c.conf, trip.loc, trip.ses);
  await send(db, 'temp_driver', T.temp_driver({ name, plate, url, code: trip.code, date: trip.date, session, from }, c), { to, entity: trip.kind === 'shared' ? 'trip' : 'booking', entityId: trip.code });
}

/* ---- Driver details for the guest ---- */
/** Who drives this trip: an active stand-in link wins, otherwise the jeep partner (offered or accepted). */
async function driverFor(db, col, key) {
  const t = (await db.query(`SELECT name, phone, plate FROM temp_drivers WHERE ${col}=$1 AND revoked_at IS NULL AND expires_at > now() ORDER BY id DESC LIMIT 1`, [key])).rows[0];
  if (t) return { name: t.name, phone: t.phone, plate: t.plate, model: null };
  const a = (await db.query(
    `SELECT p.name, p.phone, COALESCE(a.vehicle_plate, p.vehicle_plate) AS plate, COALESCE(a.vehicle_model, p.vehicle_model) AS model
       FROM assignments a JOIN partners p ON p.id=a.partner_id WHERE a.${col}=$1 AND a.role='JEEP' AND a.status<>'DECLINED' ORDER BY a.id DESC LIMIT 1`, [key])).rows[0];
  return a || null;
}

/**
 * Email the guests of a confirmed, upcoming trip their driver's name, mobile and jeep number.
 * Safe to call any time: it sends nothing until a driver is set and the trip is confirmed, sends each
 * guest the details once, and sends an "updated" email only when the driver or jeep changes.
 */
async function driverNotice(db, { bookingId = null, tripId = null }) {
  const { todayStr } = require('../lib/util');
  const c = await ctx();
  let key, col, list = [], when, sesId, loc;
  if (tripId) {
    const t = (await db.query('SELECT * FROM shared_trips WHERE id=$1', [tripId])).rows[0];
    if (!t || !['CONFIRMED', 'FULL'].includes(t.status)) return 0;
    key = t.id; col = 'shared_trip_id'; when = t.date; sesId = t.session_id; loc = t.location_id;
    // Guests who already have their e-ticket (the jeep is going ahead), one email per booking code.
    const seats = (await db.query(`SELECT code, name, email, hotel_name FROM shared_seats WHERE trip_id=$1 AND status='PAID' AND ticket_sent_at IS NOT NULL AND email IS NOT NULL ORDER BY seat_no`, [t.id])).rows;
    const seen = new Set();
    for (const x of seats) if (!seen.has(x.code)) { seen.add(x.code); list.push({ code: x.code, name: x.name, email: x.email, pickupWhere: x.hotel_name || 'your hotel' }); }
  } else {
    const b = (await db.query('SELECT * FROM bookings WHERE id=$1', [bookingId])).rows[0];
    if (!b || b.status !== 'CONFIRMED' || !b.email) return 0;
    key = 'B' + b.id; col = 'booking_id'; when = b.date; sesId = b.session_id; loc = b.location_id;
    list = [{ code: b.code, name: b.lead_name, email: b.email, pickupWhere: b.pickup_mode === 'HOTEL' ? (b.hotel_name || 'your hotel') : 'our office' }];
  }
  if (!list.length || String(when) < todayStr()) return 0;
  const d = await driverFor(db, col, tripId || bookingId);
  if (!d || !d.name) return 0;
  const sig = [d.name, d.phone, d.plate].map(x => String(x || '').trim().toLowerCase()).join('|');
  const session = settings.sessionAt(c.conf, loc || c.conf.defaultLoc, sesId);
  let sent = 0;
  for (const g of list) {
    const prev = (await db.query('SELECT sig FROM driver_notices WHERE key=$1 AND code=$2', [key, g.code])).rows[0];
    if (prev && prev.sig === sig) continue;
    await db.query(`INSERT INTO driver_notices(key, code, sig) VALUES($1,$2,$3) ON CONFLICT (key, code) DO UPDATE SET sig=$3, sent_at=now()`, [key, g.code, sig]);
    const ticketUrl = qr.ticketLink(c.base, g.code);
    await send(db, 'cust_driver', T.cust_driver({ name: g.name, driver: d.name, phone: d.phone, plate: d.plate, model: d.model, date: when, session, pickupWhere: g.pickupWhere, code: g.code, ticketUrl, loc, update: !!prev }, c),
      { to: g.email, entity: tripId ? 'trip' : 'booking', entityId: tripId || g.code });
    sent++;
  }
  return sent;
}

/** Run driverNotice after the current transaction commits, in its own transaction (never blocks the caller). */
function driverNoticeLater(db, ref) {
  const run = () => require('../db').tx(x => driverNotice(x, ref)).catch(e => console.warn('[driver-notice]', e.message));
  if (db && typeof db.after === 'function') db.after(run); else return run();
}

module.exports = { driverNotice, driverNoticeLater, driverFor, tempDriver, ctx, bookingView, send, toCompany, newRequest, confirmed, declined, cancelled, reminder, started, thanks, jobOffer, handover, qrInline };

/* ---- Shared trips: started / thanks go to every paid guest ---- */
async function sharedGuests(db, trip, c) {
  const session = require("../lib/settings").sessionAt(c.conf, trip.location_id, trip.session_id);
  const seats = (await db.query(`SELECT * FROM shared_seats WHERE trip_id=$1 AND status='PAID' AND email IS NOT NULL ORDER BY seat_no`, [trip.id])).rows;
  const groups = new Map();
  seats.forEach(s => { if (!groups.has(s.code)) groups.set(s.code, s); });
  return [...groups.values()].map(s => ({
    code: s.code, email: s.email, name: s.name, firstName: s.name.split(' ')[0], mealsText: '',
    session: { ...session, end12: fmt12(session.end) }, ticketUrl: qr.ticketLink(c.base, s.code),
  }));
}
async function sharedStarted(db, trip, { startedAt }) {
  const c = await ctx();
  const a = await db.query(`SELECT a.role, p.name, COALESCE(a.vehicle_plate, p.vehicle_plate) AS vehicle_plate FROM assignments a JOIN partners p ON p.id=a.partner_id WHERE a.shared_trip_id=$1 AND a.status<>'DECLINED'`, [trip.id]);
  const jeep = a.rows.find(x => x.role === 'JEEP'), guide = a.rows.find(x => x.role === 'GUIDE');
  for (const g of await sharedGuests(db, trip, c))
    await send(db, 'cust_started', T.cust_started(g, { startedAt, driver: jeep && jeep.name, plate: jeep && jeep.vehicle_plate, tracker: guide && guide.name }, c), { to: g.email, entity: 'trip', entityId: trip.id });
}
async function sharedThanks(db, trip) {
  const c = await ctx();
  for (const g of await sharedGuests(db, trip, c)) await send(db, 'cust_thanks', T.cust_thanks(g, c), { to: g.email, entity: 'trip', entityId: trip.id });
}
module.exports.sharedStarted = sharedStarted;
module.exports.sharedThanks = sharedThanks;
