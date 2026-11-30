/* The public website pages that are built on the server so search engines can read them:
   park pages, packages, how it works, about us and the blog. Every piece of wording comes from Admin → Website text
   (with the original text as the default) and is marked data-c so the live preview can edit it. */
const U = require('./util');
const content = require('./content');
const seo = require('./seo');
const packagesSvc = require('../services/packages');

const esc = U.esc;
const lkr = n => 'LKR ' + Math.round(n).toLocaleString('en-US');
const parkSlug = l => `${l.id}-shared-safari`;
const parkPath = l => `/${parkSlug(l)}/`;
const PATHS = { packages: '/safari-packages/', how: '/how-shared-safaris-work/', about: '/about-us/', blog: '/blog/' };
const T = (conf, key, vars) => content.text(conf, key, vars);
/** An element whose text can be edited in Admin → Website text. */
const ce = (conf, key, vars, tag = 'span', cls = '') => `<${tag}${cls ? ` class="${cls}"` : ''} data-c="${key}">${esc(T(conf, key, vars))}</${tag}>`;
const bookUrl = (conf, l) => '/shared' + (l ? `?loc=${encodeURIComponent(l.id)}` : (seo.openParks(conf).length === 1 ? `?loc=${encodeURIComponent(seo.openParks(conf)[0].id)}` : ''));

const JEEP = '<svg viewBox="0 0 40 24" width="26" height="16" aria-hidden="true"><path d="M2 14 L6 9 L11 8 L13 3 L33 3 L35 8 L39 9 L39 18 L1 18 Z" fill="currentColor"/><circle cx="10" cy="19" r="4" fill="currentColor"/><circle cx="31" cy="19" r="4" fill="currentColor"/></svg>';
const logoHTML = conf => { const b = conf.branding || {}; return `<img class="sx-logoimg" src="${b.logoId ? `/brand/logo?v=${b.logoId}` : "/icons/logo.png?v=2"}" alt="">`; };

function header(conf, active) {
  const parks = seo.openParks(conf), brand = conf.business.name;
  const on = k => (active === k ? ' class="on" aria-current="page"' : '');
  return `<header class="sx-nav" id="sxNav"><div class="sx-wrap sx-navrow">
  <a class="sx-brand" href="/">${logoHTML(conf)}<span>${esc(brand)}</span></a>
  <nav class="sx-links" id="sxLinks" aria-label="Main">
    <div class="sx-dd${active === 'park' ? ' on' : ''}"><button type="button" class="sx-ddb" id="sxDd" aria-expanded="false" aria-haspopup="true">Parks <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
      <div class="sx-ddm" id="sxDdm">${parks.map(l => `<a href="${parkPath(l)}">${esc(l.name)}</a>`).join('') || '<a href="/">Our parks</a>'}</div></div>
    <a href="${PATHS.packages}"${on('packages')}>Packages</a><a href="${PATHS.how}"${on('how')}>How it works</a><a href="${PATHS.about}"${on('about')}>About us</a><a href="${PATHS.blog}"${on('blog')}>Blog</a><a class="sx-mobcta" href="${bookUrl(conf)}">Book a seat</a>
  </nav>
  <div class="sx-navcta"><a class="sx-btn sx-primary sx-sm" href="${bookUrl(conf)}">Book a seat</a><button type="button" class="sx-menu" id="sxMenu" aria-label="Open menu" aria-expanded="false"><span></span><span></span><span></span></button></div>
</div></header>`;
}
function footer(conf) {
  const parks = seo.openParks(conf), b = conf.business, tel = String(b.phone || '').replace(/[^\d+]/g, '');
  return `<footer class="sx-foot"><div class="sx-wrap sx-footgrid">
  <div><a class="sx-brand sx-ondark" href="/">${logoHTML(conf)}<span>${esc(b.name)}</span></a>${ce(conf, 'foot.about', null, 'p', 'sx-fabout')}</div>
  <div><b>Parks</b>${parks.map(l => `<a href="${parkPath(l)}">${esc(l.name)}</a>`).join('')}</div>
  <div><b>Explore</b><a href="${PATHS.packages}">Safari packages</a><a href="${PATHS.how}">How it works</a><a href="${PATHS.about}">About us</a><a href="${PATHS.blog}">Blog</a></div>
  <div><b>Contact</b>${b.phone ? `<a href="tel:${esc(tel)}">${esc(b.phone)}</a>` : ''}${b.email ? `<a href="mailto:${esc(b.email)}">${esc(b.email)}</a>` : ''}${b.office ? `<span class="sx-addr">${esc(b.office)}</span>` : ''}</div>
</div><div class="sx-wrap sx-copy">© ${new Date().getFullYear()} ${esc(b.name)}</div></footer>`;
}

/** A full page. o: { title, desc, path, active, body, ld[], noindex, ogImage } */
function shell(conf, o, ver) {
  const base = require('./settings').baseUrl(conf), v = ver ? `?v=${ver}` : '', brand = conf.business.name, url = base + (o.path || '/');
  const b = conf.branding || {}, icon = b.faviconId || b.logoId ? '/brand/icon-192.png' : '/icons/icon-192.png';
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(o.desc || '')}">
<link rel="canonical" href="${esc(url)}">
${o.noindex ? '<meta name="robots" content="noindex, follow">' : '<meta name="robots" content="index, follow, max-image-preview:large">'}
<meta property="og:type" content="${o.ogType || 'website'}"><meta property="og:site_name" content="${esc(brand)}"><meta property="og:title" content="${esc(o.title)}"><meta property="og:description" content="${esc(o.desc || '')}"><meta property="og:url" content="${esc(url)}">
<meta property="og:locale" content="en_US"><meta property="og:image" content="${esc(base + (o.ogImage || '/assets/gallery/02.jpg'))}"><meta property="og:image:alt" content="${esc(o.title)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(o.title)}"><meta name="twitter:description" content="${esc(o.desc || '')}">
<meta name="theme-color" content="#c0682a">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" type="image/png" sizes="192x192" href="${icon}"><link rel="apple-touch-icon" href="/brand/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,700&family=Inter:wght@400;500;600;700;800&display=swap" media="print" onload="this.media='all'">
<noscript><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,700&family=Inter:wght@400;500;600;700;800&display=swap"></noscript>
<link rel="stylesheet" href="/assets/customer.css${v}"><link rel="stylesheet" href="/assets/site.css${v}">
${(o.ld || []).map(x => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, '\\u003c')}</script>`).join('\n')}
</head><body class="sx">
${header(conf, o.active)}
<main id="sxMain">${o.body}</main>
${footer(conf)}
<script defer src="/api/config.js"></script><script defer src="/assets/core.js${v}"></script><script defer src="/assets/content.js${v}"></script><script defer src="/assets/site.js${v}"></script>
</body></html>`;
}

const crumbs = (conf, trail) => `<nav class="sx-crumbs" aria-label="Breadcrumb"><a href="/">Home</a>${trail.map(([l, h]) => ` <span aria-hidden="true">›</span> ${h ? `<a href="${h}">${esc(l)}</a>` : `<span aria-current="page">${esc(l)}</span>`}`).join('')}</nav>`;
const crumbLD = (base, brand, trail) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: brand, item: base + '/' }, ...trail.map(([l, h], i) => ({ '@type': 'ListItem', position: i + 2, name: l, ...(h ? { item: base + h } : {}) }))] });
const hrs = (a, b) => { const [h1, m1] = String(a).split(':').map(Number), [h2, m2] = String(b).split(':').map(Number); const m = (h2 * 60 + m2) - (h1 * 60 + m1); return m > 0 ? (m / 60).toFixed(m % 60 ? 1 : 0) + ' hours' : ''; };
const SES_NOTE = { morning: 'Cool air and the first light, when many animals are most active.', evening: 'Golden light, with animals moving towards the water before sunset.', full: 'More time in the park, so you can wait at the best spots.' };
const waLink = (conf, text) => { const d = String(conf.business.phone || '').replace(/\D/g, ''); return `https://wa.me/${d}?text=${encodeURIComponent(text)}`; };

/* ---------- cards used on several pages ---------- */
function packageCard(conf, p, { link } = {}) {
  return `<article class="sx-card sx-pkg${p.badge ? ' pop' : ''}">${p.badge ? `<span class="sx-badge">${esc(p.badge)}</span>` : ''}<h3>${esc(p.name)}</h3><p class="sx-muted">${esc(p.tagline || '')}</p>
  ${p.items && p.items.length ? `<ul class="sx-ticks">${p.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : '<p class="sx-muted sx-soon">Details coming soon.</p>'}
  ${p.from != null ? `<div class="sx-from">from <b>${lkr(p.from)}</b> <span>per seat</span></div>` : ''}${link || ''}</article>`;
}
function priceTable(conf, l, data) {
  const pk = packagesSvc.forPark(data, conf, l); if (!pk.length) return '';
  const ses = Object.values(l.sessions).filter(s => s.active);
  return `<div class="sx-tblw"><table class="sx-table"><thead><tr><th>Session</th>${pk.map(p => `<th>${esc(p.name)}</th>`).join('')}</tr></thead><tbody>${ses.map(s => `<tr><td><b>${esc(s.name)}</b><span class="sx-muted">${esc(s.time)} · pickup ${esc(s.pickup)}</span></td>${pk.map(p => { const r = p.rows.find(x => x.id === s.id); return `<td>${r ? `<b>${lkr(r.price)}</b>` : '<span class="sx-muted">–</span>'}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
}

/* ================= Park page ================= */
function parkPage(conf, l, data, ver) {
  const base = require('./settings').baseUrl(conf), brand = conf.business.name, pg = l.page || {}, ses = seo.parkSessions(l), from = seo.fromPrice(l), faq = seo.faqFor(conf, l);
  const vars = { park: l.name, brand, tagline: String(l.tagline || '').replace(/[.\s]+$/, '') };
  const title = pg.seoTitle || seo.titled(`${seo.shortPark(l)} Shared Jeep Safari`, brand);
  const desc = pg.seoDesc || seo.parkDesc(l, from, ses);
  const path = parkPath(l), pk = packagesSvc.forPark(data, conf, l);
  const intro = pg.intro ? esc(pg.intro) : esc(String(l.tagline || `Join a small group in an open 4×4 jeep and look for wildlife in ${l.name}`).replace(/[.\s]+$/, '') + '.');
  const incl = [`A seat in an open 4×4 safari jeep (up to ${conf.shared.seats} guests)`, 'An experienced local safari driver', `Free pickup and drop-off at your hotel within ${l.radiusKm} km of the park base`, 'Choose your exact seat on a live seat map', 'QR e-ticket by email', 'Live pickup updates: see when your driver is on the way'];
  const body = `<section class="sx-hero sx-park"><div class="sx-wrap">${crumbs(conf, [[l.name]])}
    <span class="sx-kicker">${esc(l.tagline || 'Shared jeep safari')}</span><h1 data-c="parkpage.h1">${esc(T(conf, 'parkpage.h1', vars))}</h1>
    <p class="sx-lead" data-c="park.intro">${esc(T(conf, 'park.intro', vars))}</p>${pg.intro ? `<p class="sx-lead2">${esc(pg.intro)}</p>` : ''}
    <div class="sx-chips"><span>Free pickup within ${l.radiusKm} km</span><span>${ses.length} session${ses.length === 1 ? '' : 's'} a day</span>${Number.isFinite(from) ? `<span>From ${lkr(from)} per seat</span>` : ''}<span>Full refund if the jeep does not run</span></div>
    <div class="sx-cta"><a class="sx-btn sx-primary sx-big" href="${bookUrl(conf, l)}" data-c="parkpage.cta">${esc(T(conf, 'parkpage.cta'))}</a>${pk.length > 1 ? `<a class="sx-btn sx-big" href="#packages" data-c="parkpage.cta2">${esc(T(conf, 'parkpage.cta2'))}</a>` : ''}</div></div></section>
  <section class="sx-sec" id="sessions"><div class="sx-wrap"><h2 data-c="parkpage.ses.h2">${esc(T(conf, 'parkpage.ses.h2', vars))}</h2>
    <div class="sx-grid sx-g3">${ses.map(s => `<article class="sx-card sx-ses"><h3>${esc(s.name)}</h3><dl><div><dt>Safari</dt><dd>${esc(s.time)}</dd></div><div><dt>Pickup</dt><dd>${esc(s.pickup)}</dd></div><div><dt>Duration</dt><dd>${hrs(s.start, s.end) || '–'}</dd></div><div><dt>Per seat</dt><dd><b>${lkr(s.seat)}</b></dd></div></dl>
      <p class="sx-muted">${esc(SES_NOTE[s.id] || '')}</p><a class="sx-btn sx-primary" href="/shared?loc=${encodeURIComponent(l.id)}&amp;ses=${encodeURIComponent(s.id)}">Choose a date</a></article>`).join('')}</div></div></section>
  ${pk.length > 1 || pk.some(p => p.items.length) ? `<section class="sx-sec sx-alt" id="packages"><div class="sx-wrap"><h2 data-c="parkpage.pkg.h2">${esc(T(conf, 'parkpage.pkg.h2', vars))}</h2>
    <div class="sx-grid sx-g2">${pk.map(p => packageCard(conf, p, { link: p.base ? `<a class="sx-btn sx-primary" href="${bookUrl(conf, l)}">Choose your date</a>` : `<a class="sx-btn" target="_blank" rel="noopener" href="${waLink(conf, `Hi! I would like the ${p.name} safari at ${l.name}.`)}">Ask on WhatsApp</a>` })).join('')}</div>${priceTable(conf, l, data)}<p class="sx-muted sx-small" data-c="pkg.note">${esc(T(conf, 'pkg.note'))}</p></div></section>` : ''}
  <section class="sx-sec"><div class="sx-wrap sx-two"><div><h2 data-c="parkpage.about.h2">${esc(T(conf, 'parkpage.about.h2', vars))}</h2><p>${intro}</p>${pg.bestTime ? `<p><b>Best time to go.</b> ${esc(pg.bestTime)}</p>` : ''}</div>
    ${(pg.wildlife || []).length ? `<div><h2 data-c="parkpage.wild.h2">${esc(T(conf, 'parkpage.wild.h2'))}</h2><ul class="sx-tags">${pg.wildlife.map(w => `<li>${esc(w)}</li>`).join('')}</ul><p class="sx-muted sx-small">Sightings depend on nature and are never guaranteed.</p></div>` : `<div><h2 data-c="parkpage.incl.h2">${esc(T(conf, 'parkpage.incl.h2'))}</h2><ul class="sx-ticks">${incl.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`}</div></section>
  ${(pg.wildlife || []).length ? `<section class="sx-sec sx-alt"><div class="sx-wrap"><h2 data-c="parkpage.incl.h2">${esc(T(conf, 'parkpage.incl.h2'))}</h2><ul class="sx-ticks sx-cols">${incl.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div></section>` : ''}
  <section class="sx-sec"><div class="sx-wrap sx-narrow"><h2 data-c="parkpage.faq.h2">${esc(T(conf, 'parkpage.faq.h2', vars))}</h2>${faq.map(([q, a]) => `<details class="sx-faq"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div></section>
  ${finalCta(conf, 'parkpage.final.h2', 'parkpage.final.p', bookUrl(conf, l), 'parkpage.cta', vars)}
  <section class="sx-sec sx-alt sx-small-sec"><div class="sx-wrap"><b>More parks</b> ${seo.openParks(conf).filter(x => x.id !== l.id).map(x => `<a class="sx-pill" href="${parkPath(x)}">${esc(x.name)}</a>`).join(' ') || '<span class="sx-muted">More parks are coming soon.</span>'}</div></section>`;
  const ld = [
    { '@context': 'https://schema.org', '@type': 'TouristTrip', name: `${l.name} shared jeep safari`, description: desc, touristType: 'Wildlife safari', url: base + path,
      provider: { '@type': 'TravelAgency', name: brand, url: base, ...(conf.business.phone ? { telephone: conf.business.phone } : {}) },
      ...(Number.isFinite(from) ? { offers: { '@type': 'Offer', priceCurrency: 'LKR', price: String(from), url: base + bookUrl(conf, l), availability: 'https://schema.org/InStock' } } : {}) },
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
    crumbLD(base, brand, [[l.name, path]]),
  ];
  return shell(conf, { title, desc, path, active: 'park', body, ld, ogImage: seo.parkPhoto(l) }, ver);
}
function finalCta(conf, hKey, pKey, href, btnKey, vars) {
  return `<section class="sx-final"><div class="sx-wrap"><h2 data-c="${hKey}">${esc(T(conf, hKey, vars))}</h2><p data-c="${pKey}">${esc(T(conf, pKey, vars))}</p><a class="sx-btn sx-light sx-big" href="${href}" data-c="${btnKey}">${esc(T(conf, btnKey))}</a></div></section>`;
}

/* ================= Packages page ================= */
function packagesPage(conf, data, ver) {
  const base = require('./settings').baseUrl(conf), brand = conf.business.name, parks = seo.openParks(conf), active = data.packages.filter(p => p.active);
  const title = seo.titled('Safari Packages: Budget & Premium', brand), desc = 'Compare Budget and Premium shared jeep safari packages for each national park in Sri Lanka. See prices per seat for every park and session.';
  const body = `<section class="sx-hero"><div class="sx-wrap">${crumbs(conf, [['Safari packages']])}<h1 data-c="pkg.h1">${esc(T(conf, 'pkg.h1'))}</h1><p class="sx-lead" data-c="pkg.intro">${esc(T(conf, 'pkg.intro'))}</p></div></section>
  <section class="sx-sec"><div class="sx-wrap"><div class="sx-grid sx-g2">${active.map(p => packageCard(conf, p)).join('')}</div></div></section>
  ${parks.map(l => `<section class="sx-sec sx-alt" id="${esc(l.id)}"><div class="sx-wrap"><div class="sx-rowhead"><h2>${esc(l.name)}</h2><a class="sx-btn sx-primary" href="${bookUrl(conf, l)}" data-c="pkg.cta">${esc(T(conf, 'pkg.cta'))}</a></div>${priceTable(conf, l, data) || '<p class="sx-muted">Prices are coming soon.</p>'}<p><a href="${parkPath(l)}">More about ${esc(l.name)} →</a></p></div></section>`).join('')}
  <section class="sx-sec"><div class="sx-wrap sx-narrow"><p class="sx-muted" data-c="pkg.note">${esc(T(conf, 'pkg.note'))}</p></div></section>`;
  return shell(conf, { title, desc, path: PATHS.packages, active: 'packages', ogImage: '/assets/gallery/09.jpg', body, ld: [crumbLD(base, brand, [['Safari packages', PATHS.packages]])] }, ver);
}

/* ================= How it works ================= */
function howPage(conf, ver) {
  const base = require('./settings').baseUrl(conf), brand = conf.business.name, v = { minSeats: conf.shared.minSeats, payWindowH: conf.shared.payWindowH };
  const steps = [1, 2, 3, 4].map(i => [`how.s${i}t`, `how.s${i}p`]);
  const faq = [1, 2, 3, 4, 6, 7].map(i => [`faq.q${i}`, `faq.a${i}`]);
  const title = seo.titled('How Shared Safaris Work', brand), desc = 'How to join a shared jeep safari in Sri Lanka: pick a park, session and date, choose your seat, pay, and get your QR e-ticket by email.';
  const body = `<section class="sx-hero"><div class="sx-wrap">${crumbs(conf, [['How it works']])}<h1 data-c="howp.h1">${esc(T(conf, 'howp.h1'))}</h1><p class="sx-lead" data-c="howp.intro">${esc(T(conf, 'howp.intro'))}</p><div class="sx-cta"><a class="sx-btn sx-primary sx-big" href="${bookUrl(conf)}" data-c="howp.cta">${esc(T(conf, 'howp.cta'))}</a></div></div></section>
  <section class="sx-sec"><div class="sx-wrap sx-narrow"><ol class="sx-steps">${steps.map(([t, p], i) => `<li><span class="sx-n">${i + 1}</span><div>${ce(conf, t, v, 'h3')}${ce(conf, p, v, 'p')}</div></li>`).join('')}</ol></div></section>
  <section class="sx-sec sx-alt"><div class="sx-wrap sx-narrow"><h2 data-c="howp.alone.h2">${esc(T(conf, 'howp.alone.h2'))}</h2><p data-c="howp.alone.p">${esc(T(conf, 'howp.alone.p', v))}</p></div></section>
  <section class="sx-sec"><div class="sx-wrap sx-narrow"><h2 data-c="howp.faq.h2">${esc(T(conf, 'howp.faq.h2'))}</h2>${faq.map(([q, a]) => `<details class="sx-faq"><summary data-c="${q}">${esc(T(conf, q))}</summary><p data-c="${a}">${esc(T(conf, a, v))}</p></details>`).join('')}</div></section>
  ${finalCta(conf, 'final.h2', 'final.p', bookUrl(conf), 'howp.cta')}`;
  const ld = [{ '@context': 'https://schema.org', '@type': 'HowTo', name: 'How to join a shared jeep safari', step: steps.map(([t, p]) => ({ '@type': 'HowToStep', name: T(conf, t, v), text: T(conf, p, v) })) },
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: T(conf, q), acceptedAnswer: { '@type': 'Answer', text: T(conf, a, v) } })) }, crumbLD(base, brand, [['How it works', PATHS.how]])];
  return shell(conf, { title, desc, path: PATHS.how, active: 'how', ogImage: '/assets/gallery/06.jpg', body, ld }, ver);
}

/* ================= About us ================= */
function aboutPage(conf, ver) {
  const base = require('./settings').baseUrl(conf), brand = conf.business.name;
  const title = seo.titled('About Us: Our Safari Team', brand), desc = `Meet the team behind ${brand}. We run shared jeep safaris in Sri Lanka's national parks with local drivers, small groups and clear refunds.`;
  const body = `<section class="sx-hero"><div class="sx-wrap">${crumbs(conf, [['About us']])}<h1 data-c="about.h1">${esc(T(conf, 'about.h1'))}</h1><p class="sx-lead" data-c="about.intro">${esc(T(conf, 'about.intro'))}</p></div></section>
  <section class="sx-sec"><div class="sx-wrap sx-narrow"><h2 data-c="about.story.h2">${esc(T(conf, 'about.story.h2'))}</h2><p data-c="about.story.p1">${esc(T(conf, 'about.story.p1'))}</p><p data-c="about.story.p2">${esc(T(conf, 'about.story.p2'))}</p></div></section>
  <section class="sx-sec sx-alt"><div class="sx-wrap"><h2 data-c="about.why.h2">${esc(T(conf, 'about.why.h2'))}</h2><div class="sx-grid sx-g3">${[1, 2, 3].map(i => `<article class="sx-card">${ce(conf, `about.why${i}.t`, null, 'h3')}${ce(conf, `about.why${i}.p`, null, 'p')}</article>`).join('')}</div></div></section>
  <section class="sx-final"><div class="sx-wrap"><h2 data-c="about.cta.h2">${esc(T(conf, 'about.cta.h2'))}</h2><a class="sx-btn sx-light sx-big" href="${bookUrl(conf)}" data-c="about.cta.btn">${esc(T(conf, 'about.cta.btn'))}</a></div></section>`;
  return shell(conf, { title, desc, path: PATHS.about, active: 'about', ogImage: '/assets/gallery/01.jpg', body, ld: [{ '@context': 'https://schema.org', '@type': 'AboutPage', name: `About ${brand}`, url: base + PATHS.about }, crumbLD(base, brand, [['About us', PATHS.about]])] }, ver);
}

/* ================= Blog ================= */
const dateFmt = d => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Colombo' });
const postCard = p => `<article class="sx-card sx-post"><a class="sx-pcover" href="/blog/${esc(p.slug)}/" tabindex="-1" aria-hidden="true">${p.cover ? `<img src="${esc(p.cover)}" alt="" loading="lazy">` : '<span class="sx-pph"></span>'}</a><div class="sx-pbody">${p.category ? `<span class="sx-cat">${esc(p.category)}</span>` : ''}<h3><a href="/blog/${esc(p.slug)}/">${esc(p.title)}</a></h3><p class="sx-muted">${esc(p.excerpt)}</p><span class="sx-small sx-muted">${dateFmt(p.publishedAt)}</span></div></article>`;
function blogListPage(conf, posts, ver) {
  const base = require('./settings').baseUrl(conf), brand = conf.business.name;
  const title = seo.titled('Safari Blog: Wildlife Guides', brand), desc = "Wildlife guides, park tips and safari information for Sri Lanka's national parks.";
  const body = `<section class="sx-hero"><div class="sx-wrap">${crumbs(conf, [['Blog']])}<h1 data-c="blog.h1">${esc(T(conf, 'blog.h1'))}</h1><p class="sx-lead" data-c="blog.intro">${esc(T(conf, 'blog.intro'))}</p></div></section>
  <section class="sx-sec"><div class="sx-wrap">${posts.length ? `<div class="sx-grid sx-g3">${posts.map(postCard).join('')}</div>` : `<p class="sx-muted" data-c="blog.empty">${esc(T(conf, 'blog.empty'))}</p>`}</div></section>`;
  return shell(conf, { title, desc, path: PATHS.blog, active: 'blog', ogImage: '/assets/gallery/05.jpg', body, ld: [{ '@context': 'https://schema.org', '@type': 'Blog', name: `${brand} blog`, url: base + PATHS.blog }, crumbLD(base, brand, [['Blog', PATHS.blog]])] }, ver);
}
/** "## Frequently asked questions" with "### question" + answer paragraphs in a post becomes FAQ search data. */
function faqFrom(body) {
  const m = String(body || '').replace(/\r\n?/g, '\n').match(/^## +(?:frequently asked questions|faqs?)\s*$([\s\S]*?)(?=^## |(?![\s\S]))/im);
  if (!m) return null;
  const plain = t => t.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*]+)\*/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\s+/g, ' ').trim();
  const qa = m[1].split(/^### +/m).slice(1).map(x => { const [q, ...rest] = x.split('\n'); return { q: plain(q), a: plain(rest.join(' ')) }; }).filter(x => x.q && x.a);
  return qa.length ? { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: qa.map(x => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a } })) } : null;
}

function blogPostPage(conf, post, related, ver) {
  const base = require('./settings').baseUrl(conf), brand = conf.business.name, path = `/blog/${post.slug}/`;
  const title = post.seoTitle || seo.titled(post.title, brand);
  let desc = post.seoDesc || post.excerpt || '';
  // a short or missing summary: use the start of the post itself
  if (desc.length < 70) desc = seo.clip(String(post.html || '').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ')) || post.title;
  const body = `<article class="sx-hero sx-postpage"><div class="sx-wrap sx-narrow">${crumbs(conf, [['Blog', PATHS.blog], [post.title]])}${post.category ? `<span class="sx-kicker">${esc(post.category)}</span>` : ''}<h1>${esc(post.title)}</h1>
    <p class="sx-muted sx-small">${dateFmt(post.publishedAt)}${post.author ? ' · ' + esc(post.author) : ''}</p>${post.cover ? `<img class="sx-cover" src="${esc(post.cover)}" alt="${esc(post.title)}">` : ''}</div>
    <div class="sx-wrap sx-narrow sx-prose">${post.html}</div></article>
  ${related.length ? `<section class="sx-sec sx-alt"><div class="sx-wrap"><h2>More from the blog</h2><div class="sx-grid sx-g3">${related.map(postCard).join('')}</div></div></section>` : ''}
  ${finalCta(conf, 'final.h2', 'final.p', bookUrl(conf), 'final.cta1')}`;
  const ld = [{ '@context': 'https://schema.org', '@type': 'BlogPosting', headline: post.title, description: desc, datePublished: post.publishedAt, dateModified: post.updatedAt || post.publishedAt, author: { '@type': 'Organization', name: post.author || brand }, publisher: { '@type': 'Organization', name: brand }, mainEntityOfPage: base + path, ...(post.cover ? { image: base + post.cover } : {}) }, crumbLD(base, brand, [['Blog', PATHS.blog], [post.title, path]])];
  const faq = faqFrom(post.body); if (faq) ld.push(faq);
  return shell(conf, { title, desc, path, active: 'blog', body, ld, ogType: 'article', ogImage: post.cover || '/assets/gallery/05.jpg' }, ver);
}

/* ================= Sections injected into the home page ================= */
/** Home page packages: one wide card per package with a photo, what is included and its seat price at every park and session. */
function homePackages(conf, data) {
  const parks = seo.openParks(conf), order = Object.keys(conf.sessions || {});
  const priced = data.packages.filter(p => p.active).map(p => {
    const grid = parks.map(l => ({ l, rows: (packagesSvc.forPark(data, conf, l).find(x => x.id === p.id) || { rows: [] }).rows })).filter(g => g.rows.length);
    return { ...p, grid };
  }).filter(p => p.grid.length || p.items.length);
  if (!priced.length) return '';
  const PHOTO = ['09', '11', '01', '06'];
  const cards = priced.map((p, i) => {
    const cols = order.filter(id => p.grid.some(g => g.rows.some(r => r.id === id)));
    const colName = id => { const r = p.grid.flatMap(g => g.rows).find(x => x.id === id); return r ? r.short || r.name : id; };
    const table = p.grid.length ? `<div class="hp-tbl" role="table" aria-label="${esc(p.name)} price per seat"><div class="hp-tr hp-th" role="row" style="--c:${cols.length}"><span role="columnheader">LKR / seat</span>${cols.map(id => `<span role="columnheader">${esc(colName(id))}</span>`).join('')}</div>
      ${p.grid.map(g => `<a class="hp-tr" role="row" style="--c:${cols.length}" href="${parkPath(g.l)}"><span role="rowheader">${esc(g.l.name.replace(/ National Park$/, ''))}</span>${cols.map(id => { const r = g.rows.find(x => x.id === id); return `<b role="cell">${r ? Math.round(r.price).toLocaleString('en-US') : '–'}</b>`; }).join('')}</a>`).join('')}</div>` : '<p class="sx-muted">Prices coming soon.</p>';
    const cta = p.base ? `<a class="btn primary" href="${bookUrl(conf)}">Book ${esc(p.name)}</a>` : `<a class="btn primary" target="_blank" rel="noopener" href="${waLink(conf, `Hi! I would like to know more about the ${p.name} safari.`)}">Ask about ${esc(p.name)}</a>`;
    return `<article class="hp rv${p.base ? '' : ' dark'}"><img class="hp-img" src="/assets/gallery/${PHOTO[i % PHOTO.length]}-s.jpg" alt="" loading="lazy" decoding="async">
    <div class="hp-body">${p.badge ? `<span class="hp-badge">${esc(p.badge)}</span>` : ''}<h3>${esc(p.name)}</h3>${p.tagline ? `<p class="hp-tag">${esc(p.tagline)}</p>` : ''}
      ${p.items.length ? `<ul class="hp-ticks">${p.items.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p class="hp-tag">Details coming soon.</p>'}${cta}</div>${table}</article>`;
  }).join('');
  return `<section class="sec" id="packages"><div class="wrap"><div class="sh left hp-sh rv"><div><span class="kicker" data-c="pkh.kicker">${esc(T(conf, 'pkh.kicker'))}</span><h2 data-c="pkh.h2">${esc(T(conf, 'pkh.h2'))}</h2></div><p data-c="pkh.sub">${esc(T(conf, 'pkh.sub'))}</p></div>
  <div class="hp-list">${cards}</div>
  <p style="text-align:center;margin-top:26px"><a class="btn" href="${PATHS.packages}" data-c="pkh.cta">${esc(T(conf, 'pkh.cta'))}</a></p></div></section>`;
}
function homeAbout(conf) {
  return `<section class="sec alt" id="about"><div class="wrap"><div class="sx-aboutrow rv"><div><span class="kicker" data-c="abt.kicker">${esc(T(conf, 'abt.kicker'))}</span><h2 data-c="abt.h2">${esc(T(conf, 'abt.h2'))}</h2><p class="sx-lead" data-c="abt.p">${esc(T(conf, 'abt.p'))}</p><a class="btn primary" href="${PATHS.about}" data-c="abt.cta">${esc(T(conf, 'abt.cta'))}</a></div>
  <ul class="sx-ticks">${[1, 2, 3].map(i => `<li><b data-c="about.why${i}.t">${esc(T(conf, `about.why${i}.t`))}</b></li>`).join('')}</ul></div></div></section>`;
}
function homeBlog(conf, posts) {
  return `<section class="sec" id="blog"><div class="wrap"><div class="sh rv"><span class="kicker" data-c="blogh.kicker">${esc(T(conf, 'blogh.kicker'))}</span><h2 data-c="blogh.h2">${esc(T(conf, 'blogh.h2'))}</h2></div>
  ${posts.length ? `<div class="sx-grid sx-g3 sx-home">${posts.slice(0, 3).map(postCard).join('')}</div>` : `<p class="sx-muted" style="text-align:center" data-c="blog.empty">${esc(T(conf, 'blog.empty'))}</p>`}
  <p style="text-align:center;margin-top:26px"><a class="btn" href="${PATHS.blog}" data-c="blogh.cta">${esc(T(conf, 'blogh.cta'))}</a></p></div></section>`;
}
/** Style that switches the home banner from the animated scene to a photo (the office's own, or the built-in one):
    darker at the top for the menu and at the bottom for the booking bar, lighter in the middle so the photo shows. */
function heroStyle(conf) {
  const b = require('../services/branding').forClient(conf);
  if (b.heroMode !== 'image') return '';
  const o = b.heroOverlay, a = n => Math.min(0.92, Math.max(0, n)).toFixed(2);
  return `<style>.hero .scene,.hero .motes{display:none!important}.hero{background:linear-gradient(180deg,rgba(14,9,5,${a(o + 0.15)}) 0%,rgba(14,9,5,${a(o * 0.45)}) 40%,rgba(14,9,5,${a(o + 0.35)}) 100%),url('${b.heroImage}') center 35%/cover no-repeat!important}</style>`;
}

/** Home page <head>: search title and description, canonical address, link preview and structured data about the business. */
function homeHead(conf) {
  const base = require('./settings').baseUrl(conf), brand = conf.business.name, b = conf.business, parks = seo.openParks(conf);
  const from = Math.min(...parks.map(seo.fromPrice).filter(Number.isFinite), Infinity);
  const names = parks.map(seo.shortPark), list = names.length > 1 ? names.slice(0, -1).join(', ') + ' or ' + names.slice(-1) : names[0] || 'Sri Lanka';
  const title = seo.titled('Shared Safari Tours in Sri Lanka', brand);
  const desc = seo.clip(`Join a shared jeep safari in ${list}${Number.isFinite(from) ? ` from ${lkr(from)} a seat` : ''}. Free hotel pickup, choose your seat, QR e-ticket, full refund if it doesn't run.`);
  const brandImg = require('../services/branding').forClient(conf);
  const img = base + (brandImg.heroImage || '/assets/gallery/02.jpg').replace(/\?.*$/, ''), logo = base + String(brandImg.logo || '/icons/logo.png').replace(/\?.*$/, '');
  const ld = [
    { '@context': 'https://schema.org', '@type': 'TravelAgency', name: brand, url: base + '/', logo, image: img, description: desc, priceRange: Number.isFinite(from) ? `From ${lkr(from)} per seat` : undefined,
      ...(b.phone ? { telephone: b.phone } : {}), ...(b.email ? { email: b.email } : {}), ...(b.office ? { address: { '@type': 'PostalAddress', streetAddress: b.office, addressCountry: 'LK' } } : { address: { '@type': 'PostalAddress', addressCountry: 'LK' } }),
      areaServed: parks.map(l => ({ '@type': 'Place', name: l.name })) },
    { '@context': 'https://schema.org', '@type': 'WebSite', name: brand, url: base + '/' },
    { '@context': 'https://schema.org', '@type': 'ItemList', name: 'Shared jeep safaris by park', itemListElement: parks.map((l, i) => ({ '@type': 'ListItem', position: i + 1, name: `${l.name} shared jeep safari`, url: base + parkPath(l) })) },
  ];
  return { title, desc, head: `<link rel="canonical" href="${esc(base + '/')}">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta property="og:type" content="website"><meta property="og:site_name" content="${esc(brand)}"><meta property="og:locale" content="en_US"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(base + '/')}"><meta property="og:image" content="${esc(img)}"><meta property="og:image:alt" content="${esc(brand)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}">
${ld.map(x => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, '\\u003c')}</script>`).join('\n')}` };
}

module.exports = { homeHead, parkSlug, parkPath, PATHS, parkPage, packagesPage, howPage, aboutPage, blogListPage, blogPostPage, homePackages, homeAbout, homeBlog, heroStyle, lkr, shell };
