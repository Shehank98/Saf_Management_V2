/* Shared-safari home page: animated hero, live finder, parks, sessions, timeline. All data comes from Settings (CFG). */
const LOCS = CFG.locations || [];
let loc = (LOCS.find(l => l.id === P.get('loc')) || LOCS[0] || {}).id;
const LOC = () => LOCS.find(l => l.id === loc) || LOCS[0];
const sessAt = l => Object.entries(SESS).filter(([k]) => l && l.sessions[k]).map(([k, s]) => [k, { ...s, ...l.sessions[k] }]);
const fromPrice = l => { const p = sessAt(l).map(([, s]) => s.seat); return p.length ? Math.min(...p) : 0 };
const ico = (d, s = 22) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  pin: '<path d="M12 22s-7-6.2-7-12a7 7 0 1 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="10" r="2.6"/>',
  ticket: '<path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4z"/><path d="M9 9h.01M9 12h.01M9 15h.01M13 9h4M13 13h4"/>',
  refund: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M12 8v4l3 2"/>',
  car: '<path d="M3 16V11l2-5h14l2 5v5"/><path d="M3 16h18"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
  gate: '<path d="M4 21V8l8-5 8 5v13"/><path d="M9 21v-7h6v7"/>',
  binoc: '<circle cx="7" cy="15" r="4"/><circle cx="17" cy="15" r="4"/><path d="M7 11V6h3l1 5M17 11V6h-3l-1 5M11 15h2"/>',
  home: '<path d="M3 11l9-8 9 8v10H3z"/><path d="M9 21v-6h6v6"/>',
  meal: '<path d="M4 3v8a3 3 0 0 0 6 0V3M7 3v18M17 3c-2 2-3 5-3 8h3v10"/>',
};
document.querySelectorAll('[data-icon]').forEach(el => el.innerHTML = ico(I[el.dataset.icon]));

/* ---------- nav ---------- */
const nav = $('#nav');
const onScroll = () => nav.classList.toggle('solid', scrollY > 40 || $('#links').classList.contains('open'));
addEventListener('scroll', onScroll, { passive: true }); onScroll();
$('#menuBtn').onclick = () => { const o = $('#links').classList.toggle('open'); $('#menuBtn').setAttribute('aria-expanded', o); onScroll() };
$$('#links a').forEach(a => a.addEventListener('click', () => { $('#links').classList.remove('open'); onScroll() }));
$$('[data-theme-toggle]').forEach(b => b.innerHTML = THEME_ICON);
wireChrome(); fillConfig();
$('#yr').textContent = new Date().getFullYear();
if (CFG.office) $('#office').textContent = ' · ' + CFG.office;
const tel = 'tel:' + String(CFG.phone || '').replace(/[^\d+]/g, '');
['#fPhone'].forEach(q => { const e = $(q); if (e) { e.href = tel; e.textContent = CFG.phone || '' } });
['#fMail'].forEach(q => { const e = $(q); if (e) { e.href = 'mailto:' + (CFG.email || ''); e.textContent = CFG.email || '' } });
const pt2 = $('#policyText2'); if (pt2) pt2.textContent = policyText() || 'Contact us about changes to your booking.';

/* ---------- finder ---------- */
$('#qLoc').innerHTML = LOCS.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('');
const d = $('#qDate'); d.min = D(1); d.value = D(3);
function fillSessions() {
  const cur = $('#qSes').value;
  $('#qSes').innerHTML = sessAt(LOC()).map(([k, s]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(s.short)} · ${s.time}</option>`).join('');
  const fp = fromPrice(LOC()); $('#fromPrice').innerHTML = fp ? `from <b>${fmt(fp)}</b> per seat` : '';
}
$('#qLoc').onchange = () => pick($('#qLoc').value);
$('#quick').onsubmit = e => {
  e.preventDefault();
  const q = new URLSearchParams({ loc: $('#qLoc').value, ses: $('#qSes').value }); if (d.value) q.set('date', d.value);
  location.href = '/shared?' + q;
};

/* ---------- parks ---------- */
const ART = [['#f4c48a', '#e98a5c', '#7b5a3c', '#4e5a2c'], ['#bfe0e8', '#f2d49a', '#5f7a52', '#38502c'], ['#f7d9b4', '#d98a7a', '#6e5266', '#3f3a2c']];
function parkArt(i) {
  const [a, b, c, g] = ART[i % ART.length];
  return `<svg viewBox="0 0 400 170" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="pa${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
  <rect width="400" height="170" fill="url(#pa${i})"/><circle cx="300" cy="80" r="26" fill="#fff4d6" opacity=".9"/>
  <path d="M0 120 C60 96 110 80 160 92 C200 100 220 70 260 72 C310 76 340 104 400 98 L400 170 L0 170Z" fill="${c}" opacity=".75"/>
  <path d="M0 140 C80 126 160 134 240 128 C320 122 360 132 400 128 L400 170 L0 170Z" fill="${g}"/>
  <g fill="${g}"><path d="M70 132 C71 116 70 104 72 94" stroke="${g}" stroke-width="3"/><ellipse cx="60" cy="92" rx="28" ry="6"/><ellipse cx="84" cy="88" rx="24" ry="6"/></g></svg>`;
}
function parks() {
  $('#parkGrid').innerHTML = LOCS.map((l, i) => {
    const ss = sessAt(l);
    return `<article class="pk rv ${i % 3 ? 'd' + (i % 3) : ''}"><div class="pkart">${parkArt(i)}<span class="tag">${ss.length} session${ss.length === 1 ? '' : 's'} a day</span></div>
    <div class="pkbody"><h3><a href="/${encodeURIComponent(l.id)}-shared-safari/" style="color:inherit;text-decoration:none">${esc(l.name)}</a></h3><p class="tl">${esc(l.tagline || 'Open jeep game drives with an experienced driver.')}</p>
    <div class="facts"><span>Free pickup ${l.radiusKm} km</span>${ss.map(([, s]) => `<span>${esc(s.short)} ${esc(s.time.split(' - ')[0])}</span>`).join('')}</div>
    <div class="pkfoot"><div><span class="per">from</span><div class="price">${fmt(fromPrice(l))}</div><span class="per">per seat</span></div><a class="btn primary" href="/${encodeURIComponent(l.id)}-shared-safari/">Explore park</a></div></div></article>`;
  }).join('') || '<p class="muted" style="text-align:center">No parks are open for booking right now.</p>';
}

/* ---------- demo seat map (how it works) ---------- */
(function demo() {
  const el = $('#jdSeats'); el.innerHTML = Array.from({ length: 6 }, (_, i) => `<i>${i + 1}</i>`).join('');
  const order = [2, 5, 1, 4, 6, 3]; let n = 2;
  const paint = () => {
    $$('#jdSeats i').forEach((s, i) => s.classList.toggle('t', order.slice(0, n).includes(i + 1)));
    $('#jdBar').style.width = (n / 6 * 100) + '%';
    const on = n >= (CFG.minSeats || 4);
    $('#jdState').textContent = on ? 'Safari is on' : 'Filling up'; $('#jdState').classList.toggle('on', on);
    $('#jdNote').textContent = on ? `${n} of 6 booked · e-tickets sent` : `${n} of 6 booked · runs at ${CFG.minSeats || 4} paid`;
  };
  paint();
  if (!reduceMotion()) setInterval(() => { n = n >= 6 ? 1 : n + 1; paint() }, 1600);
})();

function pick(id) { loc = id; $('#qLoc').value = id; fillSessions(); observe() }

/* ---------- motion: reveal on scroll, parallax, pause when hidden ---------- */
const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target) } }), { threshold: .12 }) : null;
function observe() { $$('.rv:not(.in)').forEach(el => io ? io.observe(el) : el.classList.add('in')) }
const hero = $('#hero'), scene = $('#scene');
if (!reduceMotion()) {
  let raf = 0;
  hero.addEventListener('pointermove', e => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; const r = hero.getBoundingClientRect(); scene.style.setProperty('--px', ((e.clientX - r.left) / r.width - .5).toFixed(3)); scene.style.setProperty('--py', ((e.clientY - r.top) / r.height - .5).toFixed(3)) }) });
  hero.addEventListener('pointerleave', () => { scene.style.setProperty('--px', 0); scene.style.setProperty('--py', 0) });
  addEventListener('scroll', () => { const y = Math.min(scrollY, innerHeight); $('.heroin').style.transform = `translateY(${y * .18}px)`; $('.heroin').style.opacity = String(1 - y / innerHeight * .9) }, { passive: true });
  if ('IntersectionObserver' in window) new IntersectionObserver(([e]) => { hero.classList.toggle('paused', !e.isIntersecting); try { e.isIntersecting ? scene.unpauseAnimations() : scene.pauseAnimations() } catch (x) { } }).observe(hero);
  document.addEventListener('visibilitychange', () => { try { document.hidden ? scene.pauseAnimations() : scene.unpauseAnimations() } catch (x) { } });
} else { try { scene.pauseAnimations() } catch (x) { } }


/* ---------- gallery + lightbox ---------- */
(async function gallery() {
  let g; try { g = await GET('/api/gallery') } catch (e) { return }
  const ph = (g.photos || []).slice(0, 12); if (!ph.length) return;
  $('#gallery').hidden = false;
  const shape = i => (i === 0 ? 'big' : i % 5 === 3 ? 'wide' : '');
  $('#galGrid').innerHTML = ph.map((p, i) => `<button type="button" class="gi rv ${shape(i)}" data-i="${i}" aria-label="Open photo: ${esc(p.title || 'safari photo')}"><img src="${esc(p.thumb || p.src)}" alt="${esc(p.title || 'Safari photo')}" loading="lazy" decoding="async">${p.title ? `<span class="cap">${esc(p.title)}${p.credit ? `<small>Photo: ${esc(p.credit)}</small>` : ''}</span>` : ''}</button>`).join('');
  $('#galNote').innerHTML = g.own ? '' : 'Photos from Wikimedia Commons, used under their Creative Commons licences (resized for the web). Tap a photo for the photographer, licence and source.';
  observe();
  let cur = 0, sx = null;
  const lb = $('#lb'); document.body.appendChild(lb); // fixed overlay must not sit inside an animated (transformed) container
  const show = i => {
    cur = (i + ph.length) % ph.length; const p = ph[cur];
    $('#lbImg').src = p.src; $('#lbImg').alt = p.title || 'Safari photo';
    $('#lbT').textContent = p.title || '';
    $('#lbC').textContent = p.credit ? 'Photo: ' + p.credit : '';
    $('#lbI').innerHTML = p.license ? `${p.creditUrl ? `<a href="${esc(p.creditUrl)}" target="_blank" rel="noopener">${esc(p.license)} · source</a>` : esc(p.license)} · ${cur + 1} / ${ph.length}` : `${cur + 1} / ${ph.length}`;
  };
  const open = i => { show(i); lb.hidden = false; document.body.style.overflow = 'hidden'; $('#lbX').focus() };
  const close = () => { lb.hidden = true; document.body.style.overflow = ''; const b = $(`.gi[data-i="${cur}"]`); if (b) b.focus() };
  $$('.gi').forEach(b => b.onclick = () => open(+b.dataset.i));
  $('#lbX').onclick = close; $('#lbP').onclick = () => show(cur - 1); $('#lbN').onclick = () => show(cur + 1);
  lb.onclick = e => { if (e.target === lb) close() };
  addEventListener('keydown', e => { if (lb.hidden) return; if (e.key === 'Escape') close(); if (e.key === 'ArrowLeft') show(cur - 1); if (e.key === 'ArrowRight') show(cur + 1) });
  lb.addEventListener('touchstart', e => { sx = e.touches[0].clientX }, { passive: true });
  lb.addEventListener('touchend', e => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 50) show(cur + (dx < 0 ? 1 : -1)); sx = null });
})();
motes(hero, 16);
parks(); pick(loc);
requestAnimationFrame(() => $$('.hero .rv').forEach(el => el.classList.add('in')));
// uploaded logo in the top bar and the footer
if (hasLogo()) $$('.brand .mk').forEach(m => { m.innerHTML = `<img src="${CFG.branding.logo}" alt="" style="height:30px;width:auto;max-width:110px;object-fit:contain;border-radius:6px">`; m.style.background = 'none'; m.style.width = 'auto' });
