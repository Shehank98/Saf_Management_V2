/* Choose your date: a month calendar with one dot per day (best state over all sessions). Tapping a day opens the day panel
   (a bottom sheet on phones, a side panel on wide screens) with that day's sessions, seats left and price, and one button. */
mount();
const ALL_LOCS = CFG.locations || [];
// A link with ?loc=yala belongs to that one park: only it is shown and nobody can switch to another park from here.
const LOCKED = ALL_LOCS.some(l => l.id === P.get('loc'));
try { if (LOCKED) sessionStorage.setItem('park', P.get('loc')) } catch (e) { }
const LOCS = LOCKED ? ALL_LOCS.filter(l => l.id === P.get('loc')) : ALL_LOCS;
let loc = (LOCS.find(l => l.id === P.get('loc')) || LOCS[0] || {}).id;
const LOC = () => LOCS.find(l => l.id === loc) || LOCS[0] || { sessions: SESS, name: '' };
const SES = () => Object.fromEntries(Object.entries(SESS).filter(([k]) => LOC().sessions[k]).map(([k, s]) => [k, { ...s, ...LOC().sessions[k] }]));
let ses = SES()[P.get('ses')] ? P.get('ses') : null, sel = P.get('date') || null, byDay = {};
let view = sel ? new Date(parseIso(sel).getFullYear(), parseIso(sel).getMonth(), 1) : new Date(TODAY.getFullYear(), TODAY.getMonth(), 1);
const maxMonth = new Date(TODAY.getFullYear(), TODAY.getMonth() + (CFG.maxAheadMonths || 4) + 1, 1);
const wide = matchMedia('(min-width: 901px)');
if (CFG.privateOn) $('#privLink').hidden = false;
$('#back').href = LOCKED ? `/${encodeURIComponent(loc)}-shared-safari/` : '/';
const keepUrl = () => { const q = new URLSearchParams({ loc }); if (ses) q.set('ses', ses); if (sel) q.set('date', sel); history.replaceState(null, '', '/shared?' + q) };
const fromPrice = () => { const p = Object.values(SES()).map(s => s.seat).filter(Boolean); return p.length ? Math.min(...p) : 0 };

/* ---------- what a session looks like on one day ---------- */
function stateOf(a) {
  if (!a) return null;
  const live = a.trips.filter(t => !t.full);
  const on = live.filter(t => t.ready).sort((x, y) => x.free - y.free)[0];
  const part = live.filter(t => !t.ready && t.held > 0).sort((x, y) => x.free - y.free)[0];
  if (a.state === 'full' || (!live.length && !a.canOpenNew)) return { k: 'full', rank: 0, text: 'Full', open: false };
  if (on) return { k: 'on', rank: 3, trip: on, text: `Safari is on ✓ · ${on.free} seat${on.free === 1 ? '' : 's'} left`, open: true, price: a.price };
  if (part) return { k: 'few', rank: 2, trip: part, text: `${part.free} seats left · ${part.held} going`, open: true, price: a.price };
  return { k: 'free', rank: 1, text: `${a.seatsMax} seats free`, open: true, price: a.price };
}
const dayBest = ds => { const m = byDay[ds]; if (!m) return null; return Object.values(m).map(stateOf).filter(Boolean).sort((x, y) => y.rank - x.rank)[0] || null };

/* ---------- park switch (only on the all-parks page) ---------- */
function locSeg() {
  $('#locWrap').hidden = LOCKED || LOCS.length < 2;
  $('#locSeg').innerHTML = LOCS.map(l => `<button type="button" data-l="${esc(l.id)}" class="${l.id === loc ? 'on' : ''}">${esc(l.name)}</button>`).join('');
  $$('#locSeg button').forEach(b => b.onclick = () => { loc = b.dataset.l; ses = null; sel = null; locSeg(); head(); keepUrl(); closePanel(); refresh(true) });
}
function head() { const p = fromPrice(); $('#fromP').innerHTML = p ? `from <b>${fmt(p)}</b> a seat` : '' }

/* ---------- calendar ---------- */
function render() {
  $('#mon').textContent = view.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const first = (view.getDay() + 6) % 7, n = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
  let h = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<div class="dow">${d}</div>`).join('') + '<div></div>'.repeat(first);
  for (let i = 1; i <= n; i++) {
    const ds = iso(new Date(view.getFullYear(), view.getMonth(), i)), b = dayBest(ds), open = b && b.open;
    h += `<button type="button" class="bd ${b ? 'k-' + b.k : ''} ${ds === iso(TODAY) ? 'today' : ''} ${ds === sel ? 'sel' : ''}" data-d="${ds}" ${open ? '' : 'disabled'} aria-label="${nice(ds)}${b ? ': ' + b.text : ': closed'}"><span>${i}</span><i></i></button>`;
  }
  $('#cal').innerHTML = h;
  $('#prev').disabled = view <= new Date(TODAY.getFullYear(), TODAY.getMonth(), 1);
  $('#nxt').disabled = new Date(view.getFullYear(), view.getMonth() + 1, 1) >= maxMonth;
  $$('#cal .bd:not(:disabled)').forEach(b => b.onclick = () => pickDay(b.dataset.d));
}

/* ---------- day panel ---------- */
function pickDay(ds) {
  sel = ds;
  const m = byDay[ds] || {};
  if (!ses || !stateOf(m[ses]) || !stateOf(m[ses]).open) ses = Object.keys(SES()).filter(k => stateOf(m[k]) && stateOf(m[k]).open).sort((a, b) => stateOf(m[b]).rank - stateOf(m[a]).rank)[0] || null;
  keepUrl(); render(); panel(); openPanel();
}
function panel() {
  const el = $('#panelIn');
  if (!sel || !byDay[sel]) {
    const soon = Object.keys(byDay).sort().filter(d => { const b = dayBest(d); return b && b.open }).slice(0, 3);
    el.innerHTML = `<b class="pt">Pick a date</b><p class="muted small" style="margin:4px 0 14px">Days with a dot have seats. Green means a jeep is already going.</p>
      ${soon.length ? `<span class="lbl">Soonest</span><div class="soon">${soon.map(d => `<button type="button" class="chip" data-d="${d}">${shortDate(d)}${dayBest(d).k === 'on' ? ' <i class="g"></i>' : ''}</button>`).join('')}</div>` : ''}`;
    $$('#panelIn .chip').forEach(b => b.onclick = () => pickDay(b.dataset.d));
    return;
  }
  const m = byDay[sel], rows = Object.entries(SES()).map(([k, s]) => {
    const st = stateOf(m[k]);
    const line = st ? st.text : 'Not running';
    return `<button type="button" class="srow ${k === ses ? 'on' : ''} ${st ? 'k-' + st.k : ''}" data-k="${k}" ${st && st.open ? '' : 'disabled'} role="radio" aria-checked="${k === ses}">
      <span><b>${esc(s.short)}</b> <span class="muted">· ${esc(s.time.split(' - ')[0])}</span><small>${esc(line)}</small></span><b class="pr">${st && st.open ? fmt(st.price) : ''}</b></button>`;
  }).join('');
  const s = ses && SES()[ses];
  el.innerHTML = `<div class="ph"><b class="pt">${shortDate(sel)}</b><span class="muted small">${esc(LOC().name.replace(/ National Park$/, ''))} · pick a session</span></div>
    <div class="srows" role="radiogroup" aria-label="Session">${rows}</div>
    <button type="button" class="btn primary block big" id="go" ${s ? '' : 'disabled'}>${s ? `Choose seats · ${esc(s.short)} →` : 'No seats this day'}</button>
    ${s ? `<p class="tiny muted pn">Pickup ${esc(s.pickup)} · goes ahead at ${CFG.minSeats || 4} paid seats, or a full refund</p>` : ''}`;
  $$('#panelIn .srow:not(:disabled)').forEach(b => b.onclick = () => { ses = b.dataset.k; keepUrl(); panel() });
  const go = $('#go');
  if (go && s) go.onclick = () => busy(go, async () => {
    const st = stateOf(byDay[sel][ses]);
    if (st && st.trip) { location.href = '/s/' + st.trip.id; return }
    const r = await POST('/api/shared-trips/open', { date: sel, ses, loc }); location.href = '/s/' + r.id;
  });
}
const scrim = $('#scrim'), pnl = $('#panel');
function openPanel() { if (wide.matches) return; pnl.classList.add('open'); scrim.hidden = false; requestAnimationFrame(() => scrim.classList.add('on')); setTimeout(() => { const g = $('#go'); if (g) g.focus({ preventScroll: true }) }, 250) }
function closePanel() { pnl.classList.remove('open'); scrim.classList.remove('on'); setTimeout(() => { scrim.hidden = true }, 250) }
// On phones the sheet must sit directly in <body>: an animated parent would pin a fixed element to itself instead of the screen.
const grid = $('.bk-grid');
const place = () => { if (wide.matches) { if (pnl.parentNode !== grid) grid.appendChild(pnl); closePanel() } else if (pnl.parentNode !== document.body) document.body.appendChild(pnl) };
place(); wide.addEventListener('change', place);
scrim.onclick = closePanel; $('#pClose').onclick = closePanel;
addEventListener('keydown', e => { if (e.key === 'Escape' && pnl.classList.contains('open')) closePanel() });
// drag the sheet down to close it
let sy = null;
$('#pGrab').addEventListener('touchstart', e => { sy = e.touches[0].clientY }, { passive: true });
$('#pGrab').addEventListener('touchmove', e => { if (sy == null) return; const d = Math.max(0, e.touches[0].clientY - sy); pnl.style.transition = 'none'; pnl.style.transform = `translateY(${d}px)` }, { passive: true });
$('#pGrab').addEventListener('touchend', e => { if (sy == null) return; const d = e.changedTouches[0].clientY - sy; sy = null; pnl.style.transition = ''; pnl.style.transform = ''; if (d > 80) closePanel() });

/* ---------- data: one call per session for the month ---------- */
async function load() {
  const keys = Object.keys(SES()), out = {};
  const res = await Promise.all(keys.map(k => GET(`/api/shared-trips?month=${monthKey(view)}&session=${k}&loc=${encodeURIComponent(loc)}`).then(r => r.days).catch(() => ({}))));
  res.forEach((days, i) => Object.entries(days || {}).forEach(([d, a]) => { (out[d] = out[d] || {})[keys[i]] = a }));
  return out;
}
async function refresh(seek) {
  $('#cal').style.opacity = .5;
  byDay = await load();
  // open on the first month that has a bookable day
  for (let n = 0; seek && n < 5 && !Object.keys(byDay).some(d => { const b = dayBest(d); return b && b.open }) && new Date(view.getFullYear(), view.getMonth() + 1, 1) < maxMonth; n++) {
    view = new Date(view.getFullYear(), view.getMonth() + 1, 1); byDay = await load();
  }
  $('#cal').style.opacity = 1; render(); panel();
  if (sel && byDay[sel] && seek === 'url') openPanel();
}
$('#prev').onclick = () => { view = new Date(view.getFullYear(), view.getMonth() - 1, 1); refresh() };
$('#nxt').onclick = () => { view = new Date(view.getFullYear(), view.getMonth() + 1, 1); refresh() };
locSeg(); head(); render(); refresh(sel ? 'url' : true);
autoRefresh(async () => { try { byDay = await load(); render(); panel() } catch (e) { } });
