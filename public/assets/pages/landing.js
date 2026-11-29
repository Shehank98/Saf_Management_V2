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
/* a photo for each park (built in; parks without one get the next gallery photo) */
const PARK_PHOTO = { yala: '02', udawalawe: '03', wilpattu: '05', minneriya: '01' }, SPARE = ['01', '09', '06', '11', '07'];
const parkPhoto = (l, i) => `/assets/gallery/${PARK_PHOTO[l.id] || SPARE[i % SPARE.length]}-s.jpg`;
function parks() {
  $('#parkGrid').innerHTML = LOCS.map((l, i) => {
    const ss = sessAt(l), page = `/${encodeURIComponent(l.id)}-shared-safari/`, short = l.name.replace(/ National Park$/, '');
    return `<article class="pk rv ${i % 3 ? 'd' + (i % 3) : ''}"><a class="pkart" href="${page}" tabindex="-1" aria-hidden="true"><img src="${parkPhoto(l, i)}" alt="" loading="lazy" decoding="async"><span class="tag">${ss.length} session${ss.length === 1 ? '' : 's'} a day</span></a>
    <div class="pkbody"><div><h3><a href="${page}">${esc(l.name)}</a></h3><p class="tl">${esc(l.tagline || 'Open jeep game drives with an experienced driver.')}</p></div>
    <dl class="pkdl">${l.office ? `<dt>Base</dt><dd>${esc(l.office.replace(/^.*,\s*/, ''))}</dd>` : ''}<dt>Pickup</dt><dd>Free within ${l.radiusKm} km</dd><dt>Sessions</dt><dd>${ss.map(([, s]) => esc(s.short)).join(' · ')}</dd></dl>
    <div class="pkfoot"><div><span class="per">from</span> <span class="price">${fmt(fromPrice(l))}</span></div><a class="btn primary" href="/shared?loc=${encodeURIComponent(l.id)}">${short.length > 12 ? "Book now" : `Book ${esc(short)}`}</a></div></div></article>`;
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

/* ---------- banner: next departures (real jeeps filling up, then the next free sessions) ---------- */
(async function departures() {
  const qa = (sel, root) => [...root.querySelectorAll(sel)];
  let list; try { list = (await GET('/api/next-departures')).items || [] } catch (e) { return }
  if (!list.length) return;
  const box = $('#dep'), stage = $('#depStage'), dots = $('#depDots'), prog = $('#depProg'), still = reduceMotion();
  const JP = '<svg viewBox="0 0 40 24" width="30" height="18" aria-hidden="true"><path d="M2 14 L6 9 L11 8 L13 3 L33 3 L35 8 L39 9 L39 18 L1 18 Z" fill="currentColor"/><circle cx="10" cy="19" r="4" fill="#241a10"/><circle cx="31" cy="19" r="4" fill="#241a10"/></svg>';
  const ME = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="currentColor"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7z" fill="currentColor"/></svg>';
  const day = s => { const t = D(0), n = D(1); return s === t ? 'Today' : s === n ? 'Tomorrow' : new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) };
  const left = ms => { const m = Math.max(0, Math.round(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60); return d ? `${d}d ${h}h` : `${h}h ${String(m % 60).padStart(2, '0')}m` };
  stage.innerHTML = list.map((t, i) => {
    const free = t.seats - t.held, goal = Math.min(t.minSeats, t.seats), pct = s => Math.min(100, s / t.seats * 100);
    const seats = Array.from({ length: t.seats }, (_, k) => k < t.held ? `<i class="t" style="--n:${k}" title="Booked">${ME}</i>` : `<i class="f" style="--n:${k}" title="Free seat"></i>`).join('');
    const note = !t.held ? `<b>Be the first</b><br>${t.seats} seats free` : free === 1 ? `<b class="hot">Last seat!</b><br>${t.held} people going` : `<b class="${free <= 2 ? 'hot' : ''}">${free} seats left</b><br>${t.held} ${t.held === 1 ? 'person' : 'people'} going`;
    return `<div class="dep-s" data-i="${i}" role="group" aria-label="${esc(t.park)}, ${esc(t.session)}, ${day(t.date)}">
      <div class="dep-top"><div><span class="dep-park">${esc(t.park)}</span><span class="dep-when">${esc(t.session)} · ${day(t.date)} · pickup ${esc(t.pickup)}</span></div><div class="dep-cd"><small>Leaves in</small><b data-start="${t.start}">${left(t.start - Date.now())}</b></div></div>
      <div class="dep-car"><div class="dep-seats">${seats}</div></div>
      <div class="dep-road"><span class="goal${t.held >= goal ? ' done' : ''}" style="left:${pct(goal)}%">${t.held >= goal ? 'Safari is on ✓' : `Runs at ${goal}`}</span><span class="jp" data-to="${Math.max(4, pct(t.held))}">${JP}</span></div>
      <div class="dep-foot"><span class="dep-left">${note}</span><a class="btn primary" href="${esc(t.url)}">${t.id ? 'Join' : 'Book'} · ${fmt(t.price)}</a></div></div>`;
  }).join('');
  dots.innerHTML = list.map((t, i) => `<button type="button" role="tab" aria-label="${esc(t.park)} ${esc(t.session)}"></button>`).join('');
  box.hidden = false; observe();
  const slides = qa('.dep-s', stage), dotb = qa('button', dots), T = 6000;
  let cur = -1, timer = 0;
  const show = i => {
    i = (i + slides.length) % slides.length; if (i === cur) return;
    slides.forEach((s, k) => { s.classList.toggle('on', k === i); s.classList.toggle('out', k === cur); s.setAttribute('aria-hidden', k === i ? 'false' : 'true') });
    dotb.forEach((b, k) => { b.classList.toggle('on', k === i); b.setAttribute('aria-selected', k === i) });
    const s = slides[i];
    // replay the seat and jeep animation each time the card comes in
    qa('.dep-seats i', s).forEach(x => { x.style.animation = 'none'; void x.offsetWidth; x.style.animation = '' });
    const jp = s.querySelector('.jp'); jp.style.transition = 'none'; jp.style.left = '0%'; void jp.offsetWidth; jp.style.transition = ''; requestAnimationFrame(() => jp.style.left = jp.dataset.to + '%');
    cur = i; restart();
  };
  const restart = () => { clearTimeout(timer); prog.classList.remove('run'); if (still || slides.length < 2) return; void prog.offsetWidth; prog.style.setProperty('--t', T + 'ms'); prog.classList.add('run'); timer = setTimeout(() => show(cur + 1), T) };
  const pause = () => { clearTimeout(timer); prog.classList.remove('run') };
  dotb.forEach((b, k) => b.onclick = () => show(k));
  box.addEventListener('mouseenter', pause); box.addEventListener('mouseleave', restart);
  box.addEventListener('focusin', pause); box.addEventListener('focusout', restart);
  let sx = null;
  stage.addEventListener('touchstart', e => { sx = e.touches[0].clientX; pause() }, { passive: true });
  stage.addEventListener('touchend', e => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(dx) > 40) show(cur + (dx < 0 ? 1 : -1)); else restart() });
  document.addEventListener('visibilitychange', () => document.hidden ? pause() : restart());
  setInterval(() => qa('.dep-cd b', stage).forEach(b => b.textContent = left(+b.dataset.start - Date.now())), 30000);
  show(0);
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
