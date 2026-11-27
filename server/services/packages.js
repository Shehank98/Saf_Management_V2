/* Safari packages (Budget, Premium, …). Each package has a price per park and session.
   A package marked "base" uses the park's normal seat price wherever no price is typed in. */
const { tx, query } = require('../db');
const settings = require('../lib/settings');
const U = require('../lib/util');

async function load() {
  const pk = (await query('SELECT * FROM packages ORDER BY sort, id')).rows;
  const pr = (await query('SELECT * FROM package_prices')).rows;
  return { packages: pk.map(p => ({ id: p.id, name: p.name, tagline: p.tagline, badge: p.badge, items: p.items || [], base: p.base, active: p.active, sort: p.sort })), prices: pr.map(r => ({ package: r.package_id, loc: r.location_id, ses: r.session_id, price: r.price })) };
}

/** The price of a package for one park and session, or null when it is not offered there. */
function priceOf(data, conf, pkg, locId, sesId) {
  const hit = data.prices.find(x => x.package === pkg.id && x.loc === locId && x.ses === sesId);
  if (hit) return hit.price;
  if (pkg.base) { const l = conf.locations[locId], s = l && l.sessions[sesId]; return s && s.active ? s.seat : null; }
  return null;
}

/** Everything one park offers: for each active package, the price for each session it is available in. */
function forPark(data, conf, l) {
  const ses = Object.values(l.sessions).filter(s => s.active);
  return data.packages.filter(p => p.active).map(p => {
    const rows = ses.map(s => ({ id: s.id, name: s.name, short: s.short, time: s.time, price: priceOf(data, conf, p, l.id, s.id) })).filter(r => r.price != null);
    return { ...p, rows, from: rows.length ? Math.min(...rows.map(r => r.price)) : null };
  }).filter(p => p.rows.length);
}

const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

/** Save the whole set: packages with their lists and the price grid. */
async function save(input) {
  const list = Array.isArray(input && input.packages) ? input.packages : [], prices = Array.isArray(input && input.prices) ? input.prices : [];
  if (list.length > 12) throw U.bad('Too many packages.');
  const conf = await settings.load();
  return tx(async db => {
    const ids = new Set(), keep = [];
    let n = 0;
    for (const p of list) {
      const name = String(p.name || '').trim().slice(0, 40); if (!name) throw U.bad('Every package needs a name.');
      let id = slug(p.id || name) || 'package'; while (ids.has(id)) id += '-2'; ids.add(id);
      const items = (Array.isArray(p.items) ? p.items : String(p.items || '').split('\n')).map(x => String(x).trim().slice(0, 140)).filter(Boolean).slice(0, 20);
      await db.query(`INSERT INTO packages(id,name,tagline,badge,items,base,active,sort) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, tagline=EXCLUDED.tagline, badge=EXCLUDED.badge, items=EXCLUDED.items, base=EXCLUDED.base, active=EXCLUDED.active, sort=EXCLUDED.sort`,
        [id, name, String(p.tagline || '').trim().slice(0, 120), String(p.badge || '').trim().slice(0, 30), items, !!p.base, p.active !== false, ++n]);
      keep.push(id);
    }
    await db.query('DELETE FROM packages WHERE NOT (id = ANY($1))', [keep]);
    await db.query('DELETE FROM package_prices');
    for (const x of prices) {
      const pid = slug(x.package); if (!ids.has(pid)) continue;
      const price = Math.round(Number(x.price)); if (!Number.isFinite(price) || price <= 0) continue;
      if (!conf.locations[x.loc] || !conf.sessions[x.ses]) continue;
      if (price > 10000000) throw U.bad('A price is too large.');
      await db.query('INSERT INTO package_prices(package_id, location_id, session_id, price) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING', [pid, x.loc, x.ses, price]);
    }
    return keep.length;
  });
}

module.exports = { load, forPark, priceOf, save };
