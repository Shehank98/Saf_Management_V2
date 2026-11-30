mount();
const code = decodeURIComponent(location.pathname.split('/').pop()), K = P.get('k') || '';
const ticketUrl = () => `${CFG.baseUrl}/t/${encodeURIComponent(code)}?k=${K}`;
let lastSig = '', TK = null;

/* ---------- Download as a JPG picture of the ticket ---------- */
function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath() }
const loadImg = src => new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src });
/** Text that fits the width: shrinks the font first, then cuts with an ellipsis. */
function fitText(c, t, maxW, size, weight, family, min = 18) {
  t = String(t || '');
  for (let sz = size; sz >= min; sz -= 2) { c.font = `${weight} ${sz}px ${family}`; if (c.measureText(t).width <= maxW) return t }
  while (t.length > 3 && c.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}
/* The picture is the same wallet card as the page: park photo, green card with the details, QR strip. */
async function drawTicket() {
  const k = TK.card, W = 900, M = 40, CW = W - 2 * M, PH = 330, R = 40;
  const [photo, logo] = await Promise.all([loadImg(k.photo), loadImg(k.logo)]);
  const narrow = k.fields.filter(f => !f[2]), wide = k.fields.filter(f => f[2]);
  const FH = 70 + Math.ceil(narrow.length / 3) * 96 + wide.length * 96;
  const QH = 590, H = M + PH + FH + QH + 110;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d');
  c.fillStyle = '#fbf6ea'; c.fillRect(0, 0, W, H);
  // card shadow + clip
  c.save(); c.shadowColor = 'rgba(30,45,20,.35)'; c.shadowBlur = 40; c.shadowOffsetY = 14; roundRect(c, M, M, CW, PH + FH + QH, R); c.fillStyle = '#2a3d1e'; c.fill(); c.restore();
  c.save(); roundRect(c, M, M, CW, PH + FH + QH, R); c.clip();
  // green body
  const g = c.createLinearGradient(0, M + PH, 0, M + PH + FH); g.addColorStop(0, '#3f5a2e'); g.addColorStop(1, '#2a3d1e'); c.fillStyle = g; c.fillRect(M, M + PH, CW, FH);
  // photo header (cover)
  c.save(); c.beginPath(); c.rect(M, M, CW, PH); c.clip();
  if (photo) { const s = Math.max(CW / photo.width, PH / photo.height), w = photo.width * s, h = photo.height * s; c.drawImage(photo, M + (CW - w) / 2, M + (PH - h) / 2, w, h) } else { c.fillStyle = '#7a4a2a'; c.fillRect(M, M, CW, PH) }
  c.restore();
  const sh = c.createLinearGradient(0, M, 0, M + PH); sh.addColorStop(0, 'rgba(14,9,5,.6)'); sh.addColorStop(.42, 'rgba(14,9,5,.08)'); sh.addColorStop(1, 'rgba(30,45,20,.95)'); c.fillStyle = sh; c.fillRect(M, M, CW, PH);
  // top row: logo, brand, date
  const lx = M + 30, ly = M + 26, ls = 64;
  c.save(); c.beginPath(); c.arc(lx + ls / 2, ly + ls / 2, ls / 2 + 3, 0, 7); c.fillStyle = '#f3e8d0'; c.fill(); c.beginPath(); c.arc(lx + ls / 2, ly + ls / 2, ls / 2, 0, 7); c.clip(); c.fillStyle = '#fbf6ea'; c.fillRect(lx, ly, ls, ls); if (logo) c.drawImage(logo, lx, ly, ls, ls); c.restore();
  c.fillStyle = '#fff8ee'; c.textBaseline = 'middle';
  c.textAlign = 'right'; c.font = '700 26px Arial, Helvetica, sans-serif'; c.fillText(k.date, M + CW - 30, ly + ls / 2);
  c.textAlign = 'left'; c.fillText(fitText(c, BRAND, CW - 300, 26, 700, 'Georgia, serif'), lx + ls + 16, ly + ls / 2);
  // status chip + title
  c.textBaseline = 'alphabetic';
  c.font = '800 22px Arial, Helvetica, sans-serif'; const st = k.status, sw = c.measureText(st).width + 36;
  roundRect(c, M + 30, M + PH - 150, sw, 44, 22); c.fillStyle = k.used ? '#6f604f' : k.live ? '#2f6a8a' : '#3a6f34'; c.fill();
  c.fillStyle = '#fff'; c.fillText(st, M + 48, M + PH - 120);
  c.fillStyle = '#fff8ee'; c.fillText(fitText(c, `${k.park} · ${k.session}`, CW - 60, 58, 700, 'Georgia, serif', 34), M + 30, M + PH - 40);
  // details grid
  let y = M + PH + 50; const colW = (CW - 60) / 3;
  const field = (lab, val, x, yy, w) => { c.fillStyle = '#b9cc9a'; c.font = '700 19px Arial, Helvetica, sans-serif'; c.fillText(lab.toUpperCase(), x, yy); c.fillStyle = '#f3f7e6'; c.fillText(fitText(c, val, w - 16, 32, 700, 'Arial, Helvetica, sans-serif'), x, yy + 42) };
  narrow.forEach((f, i) => field(f[0], f[1], M + 30 + (i % 3) * colW, y + Math.floor(i / 3) * 96, colW));
  y += Math.ceil(narrow.length / 3) * 96;
  wide.forEach((f, i) => field(f[0], f[1], M + 30, y + i * 96, CW - 60));
  // QR strip
  const qy0 = M + PH + FH; c.fillStyle = '#f3f7e6'; c.fillRect(M, qy0, CW, QH);
  const q = qrcode(0, 'M'); q.addData(ticketUrl()); q.make(); const n = q.getModuleCount(), cell = Math.floor(400 / (n + 4)), qw = cell * (n + 4), qx = (W - qw) / 2, qy = qy0 + 44;
  c.save(); c.shadowColor = 'rgba(40,60,20,.18)'; c.shadowBlur = 18; roundRect(c, qx - 18, qy - 18, qw + 36, qw + 36, 26); c.fillStyle = '#fff'; c.fill(); c.restore();
  c.fillStyle = '#1d150c'; for (let r = 0; r < n; r++) for (let kk = 0; kk < n; kk++) if (q.isDark(r, kk)) c.fillRect(qx + (kk + 2) * cell, qy + (r + 2) * cell, cell, cell);
  c.textAlign = 'center'; c.fillStyle = '#2b2118'; c.font = '800 44px "Courier New", monospace'; c.fillText(code, W / 2, qy + qw + 86);
  c.fillStyle = '#5b6b3a'; c.font = '600 23px Arial, Helvetica, sans-serif'; c.fillText(fitText(c, k.hint, CW - 80, 23, 600, 'Arial, Helvetica, sans-serif'), W / 2, qy + qw + 130);
  c.restore();
  // footer under the card
  c.textAlign = 'center'; c.fillStyle = '#6f604f';
  if (k.ready) c.fillText(fitText(c, k.ready, W - 80, 22, 600, 'Arial, Helvetica, sans-serif'), W / 2, H - 60);
  c.font = '500 19px Arial, Helvetica, sans-serif'; c.fillText('Keep this picture on your phone. It works without signal in the park.', W / 2, H - 28);
  return cv;
}
async function downloadJpg() {
  const btn = $('#dl');
  await busy(btn, async () => {
    const cv = await drawTicket();
    await new Promise(done => cv.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `ticket-${code}.jpg`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast('Ticket saved as a picture'); done() }, 'image/jpeg', .93));
  });
}

/* ---------- Page ---------- */
async function load() {
  let t;
  try { t = await GET(`/api/ticket/${encodeURIComponent(code)}?k=${encodeURIComponent(K)}`) }
  catch (e) {
    // Busy server or no signal: keep the ticket that is already on screen, or retry quietly. Only a real "not found" says so.
    if (e.status !== 404 && e.status !== 403) { if (!lastSig) { $('#root').innerHTML = `<div class="card locked"><h2>Loading your ticket…</h2><p class="muted">${e.status === 429 ? 'The server is busy.' : 'Check your internet connection.'} Trying again in a few seconds.</p></div>`; setTimeout(load, 5000) } return }
    if (!lastSig) $('#root').innerHTML = `<div class="card locked"><div style="font-size:40px">🎟️</div><h2>Ticket not found</h2><p class="muted">${esc(e.message)}</p><a class="btn primary" href="${CFG.privateOn ? '/booking' : '/'}">${CFG.privateOn ? 'Find my booking' : 'Back to the website'}</a></div>`; return }
  const sig = JSON.stringify(t); if (sig === lastSig) return; lastSig = sig;
  const s = SESS[t.ses] || Object.values(SESS)[0], shared = t.kind === 'shared';
  if (t.cur) fmt = n => fmtCur(n, t.cur);
  if (!t.ok) {
    $('#root').innerHTML = `<div class="card locked"><div style="font-size:40px">⏳</div><h2>Ticket not ready yet</h2><p class="muted">${shared ? `Your shared jeep needs ${t.minSeats} paid seats before it runs (${t.paidSeats} so far). We'll email your ticket as soon as it's confirmed.` : `Booking <b>${esc(code)}</b> is ${t.rawStatus === 'REQUEST' ? 'waiting for confirmation' : 'not active'}. We'll email your ticket as soon as it's confirmed.`}</p><a class="btn primary" href="${shared ? '/s/' + esc(t.trip) : link('my-booking.html', { code, k: K }, false)}">${shared ? 'Back to the trip' : 'View booking'}</a></div>`; return;
  }
  const started = shared ? t.started : t.rawStatus === 'STARTED' || t.rawStatus === 'COMPLETED', startedAt = t.startedAt;
  const rows = shared ? [['Safari', `Shared jeep · ${s.short}`], ['Date', shortDate(t.date)], ['Pickup', s.pickup], ['Seats', t.seats.join(', ')], ['Name', t.name], ['Trip', t.trip]]
    : [['Safari', `Private jeep · ${s.short}`], ['Date', shortDate(t.date)], ['Pickup', s.pickup], ['From', t.pmode === 'hotel' ? t.hotel : 'Our office'], ['Lead guest', t.name], ['Group', `${ppl(t.guests)} · ${t.jeeps} jeep${t.jeeps > 1 ? 's' : ''}`]];
  const bal = shared ? 0 : t.balance, done = shared ? t.done : t.rawStatus === 'COMPLETED';
  const statusText = done ? 'Used · safari completed' : started ? `Trip started at ${startedAt} · enjoy!` : `Valid · ${bal > 0 ? 'pay ' + fmt(bal) + ' at pickup' : 'fully paid'}`;
  TK = { rows, statusText, s };
  $('#root').innerHTML = walletTicket(t, s, shared, started, done, statusText, bal);
  drawPickupMap(t); tickCountdown();
  $('#dl').onclick = downloadJpg;
  const ci = $('#ci');
  if (ci) ci.onclick = () => busy(ci, async () => { const r = await POST('/api/checkin', { code, sig: K }); $('#ciRes').innerHTML = scanResultHTML(r); if (r.kind === 'ok') { toast('Trip started · guest emailed'); lastSig = ''; load() } });
}

/* ---------- The ticket: a wallet card with the park photo, plus the countdown and the safari-day plan ---------- */
const PARK_PHOTO = { yala: '02', udawalawe: '03', wilpattu: '05', minneriya: '01' };
const to24 = t => { const m = String(t || '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i); if (!m) return null; let h = +m[1]; if (m[3]) { h %= 12; if (/pm/i.test(m[3])) h += 12 } return h * 60 + +m[2] };
const fmt12m = mins => { mins = (mins + 1440) % 1440; const h = Math.floor(mins / 60), m = mins % 60; return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` };
let cdAt = 0;
function walletTicket(t, s0, shared, started, done, statusText, bal) {
  const L = (CFG.locations || []).find(l => l.id === (t.loc || CFG.defaultLoc)) || (CFG.locations || [])[0] || { name: '', sessions: {} };
  const s = { ...s0, ...((L.sessions || {})[t.ses] || {}) }, park = String(L.name || '').replace(/ National Park$/, '') || 'Safari';
  const photo = `/assets/gallery/${PARK_PHOTO[L.id] || '01'}-s.jpg`, logo = (CFG.branding && CFG.branding.logo) || '/icons/logo.png?v=2';
  const pick = to24(s.pickup), start = to24(String(s.time || '').split(' - ')[0]), end = to24(String(s.time || '').split(' - ')[1]);
  const from = shared ? (t.from || (t.pickup && t.pickup.me && t.pickup.me.hotel) || '') : (t.pmode === 'hotel' ? t.hotel : '');
  const where = from || (L.office ? `our office, ${L.office}` : 'our office');
  cdAt = !started && !done && pick != null ? new Date(`${t.date}T${String(Math.floor(pick / 60)).padStart(2, '0')}:${String(pick % 60).padStart(2, '0')}:00+05:30`).getTime() : 0;
  const tag = done ? '<span class="wt-st used">Used · completed</span>' : started ? `<span class="wt-st live">Trip started ${esc(t.startedAt || '')}</span>` : `<span class="wt-st">✓ ${esc(statusText.replace(/^Valid · /, 'Valid · '))}</span>`;
  const raw = [];
  const f = (k, v, wide) => { raw.push([k, String(v == null ? '' : v), !!wide]); return `<div class="${wide ? 'wide' : ''}"><span class="wt-k">${k}</span><b>${esc(v)}</b></div>` };
  const fields = shared
    ? [f('Pickup', s.pickup), f('Seat' + (t.seats.length > 1 ? 's' : ''), t.seats.join(', ')), f('Safari starts', start != null ? fmt12m(start) : (s.short || '')), f('Passenger', t.name, 1), f('Pickup from', from || 'Our office', 1)]
    : [f('Pickup', s.pickup), f('Group', `${ppl(t.guests)}`), f('Jeeps', String(t.jeeps)), f('Lead guest', t.name, 1), f('Pickup from', t.pmode === 'hotel' ? t.hotel : 'Our office', 1)];
  if (TK) TK.card = { photo, logo, park, session: s.short || 'Safari', date: shortDate(t.date), status: done ? 'Used · completed' : started ? `Trip started ${t.startedAt || ''}` : '✓ ' + statusText, live: started && !done, used: done, fields: raw, hint: `${bal > 0 ? 'Pay ' + fmt(bal) + ' at pickup · ' : ''}Show this QR to your driver`, ready: pick != null ? `Be ready by ${fmt12m(pick - 15)} at ${where}` : '' };
  const plan = [['Day before', 'We email your driver\'s name and jeep number.'],
    pick != null ? [fmt12m(pick - 15), `Be ready at ${esc(where)}.`] : null,
    pick != null ? [fmt12m(pick), 'Pickup. Show this QR to your driver.'] : null,
    start != null ? [fmt12m(start), `Into ${esc(L.name || 'the park')} 🐾`] : null,
    end != null ? [fmt12m(end), 'Safari ends, then back to your pickup point.'] : null].filter(Boolean);
  return `<div class="wt-wrap">
  <article class="wt" aria-label="Your e-ticket">
    <div class="wt-ph"><img src="${photo}" alt="${esc(L.name || 'Safari')}">
      <div class="wt-top"><img class="wt-logo" src="${esc(logo)}" alt=""><b>${esc(BRAND)}</b><span>${shortDate(t.date)}</span></div>
      <div class="wt-in">${tag}<h1>${esc(park)} · ${esc(s.short || 'Safari')}</h1></div></div>
    ${pickupBanner(t, started)}${started && !done ? `<div class="onway"><span class="paw">🐾</span><div><b>Your safari is under way!</b><div class="small">Started ${esc(t.startedAt || '')} · back around ${esc(s.end ? fmt12m(to24(s.end)) : '')}</div></div></div>` : ''}
    <div class="wt-f">${fields.join('')}</div>
    <div class="wt-qr"><div class="qrwrap qr">${qrSVG(ticketUrl())}</div><div class="code">${esc(code)}</div>
      <p class="wt-hint">${bal > 0 ? `Pay <b>${fmt(bal)}</b> at pickup · ` : ''}Show this QR to your driver</p></div>
  </article>
  <aside class="wt-side">
    ${cdAt && cdAt > Date.now() ? `<div class="wt-cd" id="cd" aria-live="off"><span class="wt-k">Your pickup is in</span><div class="wt-cdg"><div><b id="cdD">00</b><span>days</span></div><div><b id="cdH">00</b><span>hours</span></div><div><b id="cdM">00</b><span>min</span></div><div><b id="cdS">00</b><span>sec</span></div></div></div>` : ''}
    ${!done ? `<div class="wt-plan"><h2>Safari day plan</h2><ol>${plan.map(([w, d]) => `<li><b>${w}</b><span>${d}</span></li>`).join('')}</ol></div>` : ''}
    <div class="acts noprint"><button class="btn primary" id="dl">⬇ Save ticket</button>${shared ? `<a class="btn" target="_blank" rel="noopener" href="${calLink(t, s, L)}">📅 Calendar</a>` : `<a class="btn" href="${link('my-booking.html', { code, k: K }, false)}">Manage booking</a>`}${t.staff && !started ? '<button class="btn ok" id="ci" style="grid-column:1/-1">Check in this guest</button>' : ''}</div>
    <p class="tiny muted noprint" style="text-align:center;margin:10px 0 0">No signal in the park? Save the picture now and show it from your photos.</p><div id="ciRes" class="noprint" style="margin-top:12px"></div>
  </aside></div>`;
}
function calLink(t, s, L) {
  const p = to24(s.pickup), e = to24(String(s.time || '').split(' - ')[1]); if (p == null || e == null) return '#';
  const c = m => t.date.replace(/-/g, '') + 'T' + String(Math.floor(m / 60)).padStart(2, '0') + String(m % 60).padStart(2, '0') + '00';
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent('Safari · ' + (L.name || ''))}&dates=${c(p)}/${c(e)}&ctz=Asia%2FColombo&details=${encodeURIComponent('E-ticket: ' + ticketUrl())}`;
}
let cdTimer = 0;
function tickCountdown() {
  clearInterval(cdTimer); if (!$('#cd')) return;
  const run = () => { const ms = cdAt - Date.now(); if (ms <= 0) { const c = $('#cd'); if (c) c.remove(); clearInterval(cdTimer); return }
    const p = n => String(n).padStart(2, '0'); $('#cdD').textContent = p(Math.floor(ms / 864e5)); $('#cdH').textContent = p(Math.floor(ms / 36e5) % 24); $('#cdM').textContent = p(Math.floor(ms / 6e4) % 60); $('#cdS').textContent = p(Math.floor(ms / 1e3) % 60) };
  run(); cdTimer = setInterval(run, 1000);
}

/* Shared jeeps: where is my driver? Shown while the driver is on the way to this guest. */
function pickupBanner(t, started) {
  const pk = t.kind === 'shared' && !started && t.ok ? t.pickup : null;
  if (!pk) return '';
  if (pk.onBoard) return `<div class="pk ok"><b>You are on board</b><div class="small">The safari starts once everyone on the jeep is picked up.</div></div>`;
  if (!pk.next) return '';
  const who = pk.driver ? `${esc(pk.driver.name)}${pk.driver.plate ? ' · ' + esc(pk.driver.plate) : ''}` : 'Your driver';
  return `<div class="pk nx"><b>Your driver is on the way</b><div class="small">You are the next pickup. Please be ready${pk.me && pk.me.hotel ? ' at the entrance of ' + esc(pk.me.hotel) : ''} with this ticket.</div><div class="small" style="margin-top:4px">${who}${pk.pos ? ` · location updated ${esc(pk.pos.at)}` : ''}</div>${pk.pos || pk.me ? '<div id="pkMap" class="pkmap"></div>' : ''}</div>`;
}
function drawPickupMap(t) {
  const el = $('#pkMap'), pk = t.pickup; if (!el || typeof L === 'undefined') { if (el) el.remove(); return }
  const pts = [];
  const map = slMap(el, { center: pk.pos ? [pk.pos.lat, pk.pos.lng] : [pk.me.lat, pk.me.lng], zoom: 13 });
  if (pk.me) { L.circleMarker([pk.me.lat, pk.me.lng], { radius: 9, color: '#c0682a', fillColor: '#c0682a', fillOpacity: 1 }).addTo(map).bindTooltip('You'); pts.push([pk.me.lat, pk.me.lng]) }
  if (pk.pos) { L.marker([pk.pos.lat, pk.pos.lng], { icon: L.divIcon({ className: '', html: `<div style="width:34px;height:34px;border-radius:50%;background:#2f6a8a;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.35);display:grid;place-items:center">${JEEP('#ffffff', 20, 13)}</div>`, iconSize: [34, 34], iconAnchor: [17, 17] }) }).addTo(map).bindTooltip('Your driver'); pts.push([pk.pos.lat, pk.pos.lng]) }
  if (pts.length > 1) map.fitBounds(L.latLngBounds(pts).pad(0.4));
  setTimeout(() => map.invalidateSize(), 200);
}
/* Staff who open a ticket link can start the trip from here. */
function scanResultHTML(r) {
  return `<div class="card" style="border-color:var(--${r.kind === 'ok' ? 'ok' : r.kind === 'warn' ? 'warn' : 'bad'})"><b>${esc(r.title)}</b>${r.msg ? `<p class="small" style="margin:4px 0 0">${esc(r.msg)}</p>` : ''}${r.info && r.kind === 'ok' ? `<p class="small" style="margin:6px 0 0">${esc(r.info.name)} · Collect: <b>${r.info.balance ? fmt(r.info.balance) : 'nothing, fully paid'}</b></p>` : ''}</div>`;
}
load();
autoRefresh(load);
