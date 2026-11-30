/* Search-engine pages: every park has its own "choose your date" page (/shared?loc=yala) with its own
   title, description, structured data and readable text, so people who search for that park land on it. */
const U = require('./util');
const content = require('./content');
const settings = require('./settings');

const esc = U.esc;
const lkr = n => 'LKR ' + Math.round(n).toLocaleString('en-US');

/** The parks that are open for booking. */
/** Search snippets: Google shows about 60 characters of a title and 155-160 of a description. */
const clip = (s, n = 158) => { s = String(s || '').replace(/\s+/g, ' ').trim(); if (s.length <= n) return s; const cut = s.slice(0, s.lastIndexOf(' ', n - 1)); return cut.replace(/[,.;:\s-]+$/, '') + '…'; };
/** "Main title | Brand", dropping the brand when the whole would be too long for the search result. */
const titled = (main, brand) => (brand && `${main} | ${brand}`.length <= 65 ? `${main} | ${brand}` : main);
const shortPark = l => String(l.name || '').replace(/ National Park$/, '');
/** A photo for each park (used for link previews on WhatsApp, Facebook, Google). */
const PARK_PHOTO = { yala: '02', udawalawe: '03', wilpattu: '05', minneriya: '01' };
const parkPhoto = l => `/assets/gallery/${PARK_PHOTO[l.id] || PARK_PHOTO[String(l.id).split('-')[0]] || '01'}.jpg`;
/** The search description of a park page. */
const parkDesc = (l, from, ses) => clip(`Shared jeep safari in ${l.name}${Number.isFinite(from) ? ` from ${lkr(from)} a seat` : ''}.${ses.length ? ' ' + ses.map(s => s.short).join(', ') + '.' : ''} Free hotel pickup within ${l.radiusKm} km, full refund if it doesn't run.`);
const openParks = conf => conf.locList.map(id => conf.locations[id]).filter(l => l && l.active);

/** The sessions of a park that guests can book, in the order Settings lists them. */
const parkSessions = l => Object.values(l.sessions || {}).filter(s => s.active);
const fromPrice = l => Math.min(...parkSessions(l).map(s => s.seat).filter(n => n > 0), Infinity);

/** Questions and answers about one park (shown on its page and in its search data). */
function faqFor(conf, l) {
  const ses = parkSessions(l), from = fromPrice(l), minSeats = conf.shared.minSeats, hours = conf.shared.autoCancelH;
  return [
    [`How much is a ${l.name} safari?`, Number.isFinite(from) ? `A seat on a shared jeep starts from ${lkr(from)}. ${ses.map(s => `${s.name} (${s.time}) is ${lkr(s.seat)} per seat`).join('; ')}.` : 'Prices are shown for each date when you choose it.'],
    ['What happens if not enough people book?', `A shared jeep goes ahead once ${minSeats} seats are paid. If it does not reach that, it is cancelled about ${hours} hours before the start and every guest gets a full refund.`],
    ['Is hotel pickup included?', `Yes. We pick you up free from your hotel within ${l.radiusKm} km of our base${l.office ? ' (' + l.office + ')' : ''}. If you stay further away you can meet us at the office.`],
    ['Can I choose my seat?', 'Yes. You pick your exact seat on a live seat map. The seat is held for you while you book.'],
    ['How do I get my ticket?', 'You receive a QR e-ticket by email as soon as the jeep is confirmed. Show it to your driver at pickup.'],
  ];}

function parkSeo(conf, l, base) {
  const brand = conf.business.name || 'Safari', ses = parkSessions(l), from = fromPrice(l), url = `${base}/${l.id}-shared-safari/`;
  const minSeats = conf.shared.minSeats, hours = conf.shared.autoCancelH;
  const title = titled(`Book a ${shortPark(l)} Safari Seat`, brand);
  const desc = parkDesc(l, from, ses);
  const faq = faqFor(conf, l);

  const ld = [
    { '@context': 'https://schema.org', '@type': 'TouristTrip', name: `${l.name} shared jeep safari`, description: desc, touristType: 'Wildlife safari', url,
      provider: { '@type': 'TravelAgency', name: brand, url: base, telephone: conf.business.phone || undefined, address: conf.business.office || undefined },
      ...(Number.isFinite(from) ? { offers: { '@type': 'Offer', priceCurrency: 'LKR', price: String(from), url, availability: 'https://schema.org/InStock' } } : {}) },
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: brand, item: base + '/' }, { '@type': 'ListItem', position: 2, name: `${l.name} safari`, item: url }] },
  ];
  const head = `<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(base + parkPhoto(l))}"><meta property="og:site_name" content="${esc(brand)}"><meta name="twitter:card" content="summary_large_image">
${ld.map(o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('\n')}`;
  const body = `<section class="seo" aria-labelledby="seoh">
  <h2 id="seoh" data-c="park.h2">${esc(content.text(conf, 'park.h2', { park: l.name, brand }))}</h2>
  <p data-c="park.intro">${esc(content.text(conf, 'park.intro', { park: l.name, brand, tagline: String(l.tagline || `Join a small group in an open 4×4 jeep and look for wildlife in ${l.name}`).replace(/[.\s]+$/, '') }))}</p>
  ${ses.length ? `<h3>Sessions in ${esc(l.name)}</h3><ul class="seolist">${ses.map(s => `<li><b>${esc(s.name)}</b> · ${esc(s.time)} · pickup from ${esc(s.pickup)} · ${lkr(s.seat)} per seat</li>`).join('')}</ul>` : ''}
  <h3>Good to know</h3>
  <ul class="seolist"><li>Free hotel pickup within ${l.radiusKm} km${l.office ? `, or meet us at ${esc(l.office)}` : ''}.</li><li>A shared jeep goes ahead once ${minSeats} seats are paid. If not, you get a full refund.</li><li>Seats are held for you while you book.</li></ul>
  <h3>Questions</h3>${faq.map(([q, a]) => `<details class="seofaq"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}
</section>`;
  return { title, head, body, desc, url, name: l.name };
}

function sitemap(conf, base, posts = []) {
  const urls = [['/', '1.0'], ...openParks(conf).map(l => [`/${l.id}-shared-safari/`, '0.9']), ['/safari-packages/', '0.8'], ['/how-shared-safaris-work/', '0.7'], ['/about-us/', '0.6'], ['/blog/', '0.7'],
    ...posts.map(p => [`/blog/${p.slug}/`, '0.6', p.updatedAt || p.publishedAt])];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u, p, d]) => `  <url><loc>${esc(base + u)}</loc>${d ? `<lastmod>${new Date(d).toISOString().slice(0, 10)}</lastmod>` : ''}<priority>${p}</priority></url>`).join('\n')}\n</urlset>\n`;
}

module.exports = { clip, titled, shortPark, parkPhoto, parkDesc, parkSeo, sitemap, openParks, faqFor, parkSessions, fromPrice, lkr };
