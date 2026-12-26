const { query } = require('../db');
const config = require('../config');
const { fmt12, todayStr } = require('./util');

const EVENTS = {
  // company
  admin_new_private: true, admin_new_request: true, admin_new_shared: true, admin_started: true,
  admin_shared_status: true, admin_cancelled: true, admin_vendor_app: true, admin_daily: true,
  // guests
  cust_request: true, cust_confirmed: true, cust_reminder: true, cust_started: true, cust_thanks: true, cust_driver: true,
  // partners
  vendor_job: true, vendor_payout: true,
};

const DEFAULTS = {
  business: { name: 'Shared Safaris Sri Lanka', domain: 'sharedsafarissrilanka.com', phone: '+94 77 000 0000', email: 'bookings@sharedsafarissrilanka.com', office: 'Main Street, Tissamaharama', reviewUrl: '' },
  rules: { fleet: 4, maxPerJeep: 6, minLead: 'daybefore20', maxAheadMonths: 4 },
  policy: [[48, 100], [24, 50], [0, 0]],
  content: {},
  branding: { logoId: null, faviconId: null, heroMode: 'image', heroImageId: null, heroOverlay: 0.4, v: 2 },
  shared: { seats: 6, minSeats: 4, payWindowH: 24, autoCancelH: 24, allowLater: true, privateUpgrade: true, soloWarnH: 12 },
  // currency = what guests see and pay in (LKR or USD); usdRate = LKR per 1 USD, used to report everything in LKR.
  payments: { deposit: 0.3, allowFull: true, allowLater: true, currency: 'LKR', usdRate: 300 },
  costs: { jeepFee: { morning: 12000, evening: 12000, full: 22000 }, guideFee: { morning: 4000, evening: 4000, full: 7000 }, mealCost: 900, camCost: 1500 },
  pickup: { radiusKm: 7, baseLat: 6.2833, baseLng: 81.2886 },
  emails: { recipients: ['bookings@sharedsafarissrilanka.com'], events: EVENTS },
  partners: { scanAny: false },
  // private = the private-jeep website and admin pages. Off: only shared safaris are shown (code stays, one switch brings it back).
  features: { private: false },
};

const DEFAULT_SESSIONS = [
  { id: 'morning', name: 'Morning safari', short: 'Morning', start_time: '05:30', end_time: '10:30', pickup_time: '05:00', private_jeep_price: 38000, shared_seat_price: 7500, sort: 1 },
  { id: 'evening', name: 'Evening safari', short: 'Evening', start_time: '14:30', end_time: '18:30', pickup_time: '14:00', private_jeep_price: 38000, shared_seat_price: 7500, sort: 2 },
  { id: 'full', name: 'Full-day safari', short: 'Full day', start_time: '05:30', end_time: '18:30', pickup_time: '05:00', private_jeep_price: 72000, shared_seat_price: 15000, sort: 3 },
];
const DEFAULT_EXTRAS = [
  { id: 'meals', name: 'Meal pack', price: 1500, per: 'person', sort: 1 },
  { id: 'bino', name: 'Binoculars', price: 1000, per: 'booking', sort: 2 },
  { id: 'cam', name: 'Camera + zoom lens', price: 3500, per: 'booking', sort: 3 },
  { id: 'guide', name: 'Naturalist guide', price: 5000, per: 'booking', sort: 4, active: false },
];
const DEFAULT_LOCATION = { id: 'yala', name: 'Yala National Park', tagline: 'Leopards, elephants and sloth bears', office: 'Main Street, Tissamaharama' };

let cache = null, cacheAt = 0;
const TTL = 15000; // saved changes clear this instantly on the instance that saved them

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
function merge(base, over) {
  if (!isObj(base) || !isObj(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const k of Object.keys(over)) out[k] = isObj(base[k]) ? merge(base[k], over[k]) : over[k];
  return out;
}

function invalidate() { cache = null; }

async function load() {
  if (cache && Date.now() - cacheAt < TTL) return cache;
  const [s, ses, ex, cl, locs] = await Promise.all([
    query(`SELECT key, value FROM settings WHERE key NOT LIKE 'secret:%'`),
    query('SELECT * FROM sessions ORDER BY sort, id'),
    query('SELECT * FROM extras ORDER BY sort, id'),
    query('SELECT date, reason FROM closed_dates ORDER BY date'),
    query('SELECT * FROM locations ORDER BY sort, name'),
  ]);
  const stored = Object.fromEntries(s.rows.map(r => [r.key, r.value]));
  const conf = {};
  for (const k of Object.keys(DEFAULTS)) conf[k] = merge(DEFAULTS[k], stored[k]);
  // policy is an array: take as stored
  if (Array.isArray(stored.policy)) conf.policy = stored.policy;
  if (stored.emails && Array.isArray(stored.emails.recipients)) conf.emails.recipients = stored.emails.recipients;
  conf.sessions = Object.fromEntries(ses.rows.map(r => [r.id, {
    id: r.id, name: r.name, short: r.short, start: r.start_time, end: r.end_time, pickupRaw: r.pickup_time,
    time: `${fmt12(r.start_time)} - ${fmt12(r.end_time)}`, pickup: fmt12(r.pickup_time),
    jeep: r.private_jeep_price, seat: r.shared_seat_price, active: r.active, sort: r.sort,
  }]));
  conf.extras = Object.fromEntries(ex.rows.map(r => [r.id, { id: r.id, name: r.name, price: r.price, per: r.per, active: r.active }]));
  conf.closed = cl.rows.map(r => ({ date: r.date, reason: r.reason }));
  conf.locations = {};
  for (const r of locs.rows) conf.locations[r.id] = locationOf(r, conf.sessions);
  conf.locList = locs.rows.map(r => r.id);
  conf.defaultLoc = locs.rows.filter(r => r.active).map(r => r.id)[0] || conf.locList[0] || 'yala';
  const main = conf.locations[conf.defaultLoc];
  if (main) conf.pickup = { radiusKm: main.radiusKm, baseLat: main.lat, baseLng: main.lng }; // the main park is the private-safari base
  cache = conf; cacheAt = Date.now();
  return conf;
}

/** A location with its sessions merged over the main ones (times, seat price and on/off can differ per park). */
function locationOf(r, sessions) {
  const ses = {};
  for (const [id, base] of Object.entries(sessions)) {
    const o = (r.sessions && r.sessions[id]) || {};
    const start = o.start || base.start, end = o.end || base.end, pickupRaw = o.pickup || base.pickupRaw;
    ses[id] = { ...base, start, end, pickupRaw, time: `${fmt12(start)} - ${fmt12(end)}`, pickup: fmt12(pickupRaw),
      seat: Number.isFinite(+o.seat) && o.seat !== '' && o.seat != null ? +o.seat : base.seat, active: base.active && o.active !== false };
  }
  return { id: r.id, name: r.name, tagline: r.tagline, office: r.office, lat: r.base_lat, lng: r.base_lng, radiusKm: +r.radius_km,
    fleet: r.fleet, active: r.active, sort: r.sort, sessions: ses, raw: r.sessions || {}, page: r.page || {} };
}

/** Session details for a park (falls back to the main session). */
function sessionAt(conf, loc, sessionId) {
  const L = conf.locations && conf.locations[loc];
  return (L && L.sessions[sessionId]) || conf.sessions[sessionId];
}
const locOf = (conf, loc) => (conf.locations && conf.locations[loc]) || (conf.locations && conf.locations[conf.defaultLoc]) || null;
/** Jeeps a park has (private bookings use the main location). */
const fleetOf = (conf, loc) => { const L = locOf(conf, loc); return L ? L.fleet : conf.rules.fleet; };

async function set(key, value) {
  await query(`INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [key, JSON.stringify(value)]);
  invalidate();
}

/** Insert default sessions, extras and settings on first start. Never overwrites edits. */
async function seedDefaults() {
  for (const s of DEFAULT_SESSIONS) {
    await query(`INSERT INTO sessions(id,name,short,start_time,end_time,pickup_time,private_jeep_price,shared_seat_price,sort)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (id) DO NOTHING`,
      [s.id, s.name, s.short, s.start_time, s.end_time, s.pickup_time, s.private_jeep_price, s.shared_seat_price, s.sort]);
  }
  for (const e of DEFAULT_EXTRAS) {
    await query(`INSERT INTO extras(id,name,price,per,sort,active) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`, [e.id, e.name, e.price, e.per, e.sort, e.active !== false]);
  }
  // One time: the guide request is hidden for now (it was briefly on). Turning it on again in Settings sticks.
  const once = await query(`INSERT INTO settings(key,value) VALUES('secret:once-guide-off','true') ON CONFLICT (key) DO NOTHING RETURNING key`);
  if (once.rowCount) await query(`UPDATE extras SET active=false WHERE id='guide'`);
  for (const k of Object.keys(DEFAULTS)) {
    await query(`INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT (key) DO NOTHING`, [k, JSON.stringify(DEFAULTS[k])]);
  }
  // First park: takes the base, pickup range and fleet already saved in Settings.
  const has = await query('SELECT 1 FROM locations LIMIT 1');
  if (!has.rowCount) {
    const st = Object.fromEntries((await query(`SELECT key, value FROM settings WHERE key IN ('pickup','rules','business')`)).rows.map(r => [r.key, r.value]));
    const pk = merge(DEFAULTS.pickup, st.pickup), ru = merge(DEFAULTS.rules, st.rules), bz = merge(DEFAULTS.business, st.business);
    const L = DEFAULT_LOCATION;
    await query(`INSERT INTO locations(id,name,tagline,office,base_lat,base_lng,radius_km,fleet,sort) VALUES($1,$2,$3,$4,$5,$6,$7,$8,1) ON CONFLICT (id) DO NOTHING`,
      [L.id, L.name, L.tagline, bz.office || L.office, pk.baseLat, pk.baseLng, pk.radiusKm, ru.fleet]);
  }
  await seedSite();
  invalidate();
}

/* One time: Udawalawe and Wilpattu (open for booking, with times and prices copied from the main sessions until the
   office changes them), and the Budget and Premium packages. Editing or deleting them later sticks. */
async function seedSite() {
  const once = async key => (await query(`INSERT INTO settings(key,value) VALUES($1,'true') ON CONFLICT (key) DO NOTHING RETURNING key`, [key])).rowCount > 0;
  if (await once('secret:once-parks-v2')) {
    const parks = [
      ['udawalawe', 'Udawalawe National Park', 'Elephants up close, all year round', 'Udawalawe town', 6.4376, 80.8884, 8, 3, 3,
        { intro: 'Udawalawe is known for its elephants. Open grassland and a big reservoir make it one of the easiest parks in Sri Lanka to watch herds, from tiny calves to old bulls.', bestTime: 'Elephants can be seen all year. The dry months are often the easiest for sightings around the water.', wildlife: ['Asian elephants', 'Water buffalo', 'Sambar and spotted deer', 'Crocodiles', 'Peacocks and many birds'] }],
      ['wilpattu', 'Wilpattu National Park', 'Leopards, lakes and quiet forest tracks', 'Hunuwilagama gate area', 8.4586, 79.9968, 10, 3, 4,
        { intro: 'Wilpattu is Sri Lanka\'s largest national park, known for its natural lakes (villus), thick forest and quiet tracks. It is a good choice if you want a calmer safari away from the crowds.', bestTime: 'The dry months are best, when animals gather around the villus.', wildlife: ['Leopards', 'Sloth bears', 'Elephants', 'Spotted deer', 'Water birds on the villus'] }],
    ];
    for (const [id, name, tag, office, lat, lng, km, fleet, sort, page] of parks) {
      await query(`INSERT INTO locations(id,name,tagline,office,base_lat,base_lng,radius_km,fleet,sort,page) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO NOTHING`, [id, name, tag, office, lat, lng, km, fleet, sort, JSON.stringify(page)]);
    }
    await query(`UPDATE locations SET page=$1 WHERE id='yala' AND page='{}'::jsonb`, [JSON.stringify({ intro: 'Yala is Sri Lanka\'s best-known national park. Rocky outcrops, scrub forest, lagoons and open plains make it one of the best places in the country to look for leopards, as well as elephants, sloth bears and crocodiles.', bestTime: 'Early mornings are best for leopards and the dry months bring animals to the waterholes.', wildlife: ['Leopards', 'Asian elephants', 'Sloth bears', 'Crocodiles', 'Peacocks, eagles and many birds'] })]);
  }
  // One time: the website is called "Shared Safari Sri Lanka" (only when the name is still the old default).
  if (await once('secret:once-rename-v1')) await query(`UPDATE settings SET value = jsonb_set(value, '{name}', '"Shared Safari Sri Lanka"') WHERE key='business' AND value->>'name'='Yala Wild Safaris'`);
  // One time: the first five blog posts, each with a park photo as its cover. Editing or deleting them later sticks.
  if (await once('secret:once-blog-v1')) {
    const fs = require('fs'), path = require('path');
    for (const p of require('../content/blog-seed')) {
      if ((await query('SELECT 1 FROM blog_posts WHERE slug=$1', [p.slug])).rowCount) continue;
      let cover = null;
      try {
        const data = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'assets', 'gallery', `${p.cover}.jpg`));
        cover = (await query(`INSERT INTO site_images(kind, mime, data) VALUES('blog','image/jpeg',$1) RETURNING id`, [data])).rows[0].id;
      } catch (e) { /* no photo: the post still goes up */ }
      await query(`INSERT INTO blog_posts(slug,title,excerpt,body,category,cover_id,seo_title,seo_desc,author,published,published_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,true, now() - make_interval(days => $10)) ON CONFLICT (slug) DO NOTHING`,
        [p.slug, p.title, p.excerpt, p.body, p.category, cover, p.seoTitle, p.seoDesc, 'Our safari team', p.daysAgo]);
    }
  }
  // One time: the site is sharedsafarIssrilanka.com. Fix the name, domain and email only if they still hold the old defaults.
  if (await once('secret:once-rename-v2')) {
    await query(`UPDATE settings SET value = value || jsonb_build_object('name', 'Shared Safaris Sri Lanka') WHERE key='business' AND value->>'name'='Shared Safari Sri Lanka'`);
    await query(`UPDATE settings SET value = value || jsonb_build_object('domain', 'sharedsafarissrilanka.com') WHERE key='business' AND value->>'domain'='sharedsafarisrilanka.com'`);
    await query(`UPDATE settings SET value = value || jsonb_build_object('email', 'bookings@sharedsafarissrilanka.com') WHERE key='business' AND value->>'email'='bookings@sharedsafarisrilanka.com'`);
  }
  // One time: office alerts still going to the old template address go to the business email instead.
  if (await once('secret:once-recipients-v1')) {
    await query(`UPDATE settings SET value = jsonb_set(value, '{recipients}', jsonb_build_array(COALESCE((SELECT value->>'email' FROM settings WHERE key='business'), 'bookings@sharedsafarissrilanka.com')))
      WHERE key='emails' AND value->'recipients' = '["bookings@yalawildsafaris.lk"]'::jsonb`);
  }
  if (await once('secret:once-packages-v1')) {
    await query(`INSERT INTO packages(id,name,tagline,badge,items,base,active,sort) VALUES
      ('budget','Budget','A seat on a shared safari jeep','',$1,true,true,1),
      ('premium','Premium','More comfort and extras','Most popular',$2,false,true,2) ON CONFLICT (id) DO NOTHING`,
      [['A seat in a shared open 4×4 safari jeep', 'An experienced local driver', 'Free hotel pickup inside the pickup area', 'QR e-ticket by email'], []]);
  }
}

/** Public base URL (no trailing slash): env, then the saved domain. */
function baseUrl(conf) {
  if (config.appUrl) return config.appUrl;
  const d = conf && conf.business && conf.business.domain;
  return d ? (/^https?:/.test(d) ? d : 'https://' + d).replace(/\/$/, '') : 'http://localhost:' + config.port;
}

/** The guest currency now and its LKR rate (fx). */
const money = conf => { const cur = conf.payments.currency === 'USD' ? 'USD' : 'LKR'; return { cur, fx: cur === 'USD' ? (+conf.payments.usdRate || 1) : 1 }; };

module.exports = { money, load, set, invalidate, seedDefaults, baseUrl, DEFAULTS, EVENTS, todayStr, sessionAt, locOf, fleetOf, locationOf };
