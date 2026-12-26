mount();
const timeShort = t => { const m = String(t || '').match(/^(\d{1,2}:\d{2}) (AM|PM) - (\d{1,2}:\d{2}) (AM|PM)$/); return m && m[2] === m[4] ? `${m[1]} – ${m[3]} ${m[4]}` : String(t || '').replace(' - ', ' – ') };
const TID = decodeURIComponent(location.pathname.split('/').pop()).toUpperCase();
const payCode = P.get('pay'), doneCode = P.get('done'), soloCode = P.get('solo'), KEY = P.get('k') || '';
const online = CFG.providers && CFG.providers.length > 0;
const MEAL_PRICE = EXTRAS.meals ? EXTRAS.meals.price : 0;
const locOf = id => (CFG.locations || []).find(l => l.id === id) || null;
const sesAt = (loc, ses) => { const l = locOf(loc); return { ...(SESS[ses] || {}), ...((l && l.sessions[ses]) || {}) } };
const invalid = () => frame(`<div class="card bad-link"><h2>This link isn't valid</h2><p class="muted">It may have expired, or the trip is full or cancelled.</p><a class="btn primary" href="/shared${(() => { try { const l = sessionStorage.getItem('park'); return l ? '?loc=' + encodeURIComponent(l) : '' } catch (e) { return '' } })()}">See open dates</a></div>`);
const frame = (inner) => { $('#root').innerHTML = inner; $('#bar') && $('#bar').remove() };
const banner = (title, sub) => `<div class="thead fade"><div class="eb">${esc(sub)}</div><h1>${title}</h1></div>`;

/* Every browser gets a random token: the seats it is choosing are locked to it for 15 minutes. */
const TOKEN = (() => {
  let t = null;
  try { t = localStorage.getItem('yws-seat-token') } catch (e) { }
  if (!t || !/^[A-Za-z0-9_-]{16,64}$/.test(t)) {
    const a = new Uint8Array(18); crypto.getRandomValues(a);
    t = btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    try { localStorage.setItem('yws-seat-token', t) } catch (e) { }
  }
  return t;
})();

/* ----- The moment of booking: a celebration screen that tells guests exactly what happens next ----- */
const pad2 = n => String(n).padStart(2, '0');
const gcalLink = (o, s, park) => { const c = t => o.date.replace(/-/g, '') + 'T' + (t || '00:00').replace(':', '') + '00';
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent('Safari · ' + (s.name || 'Shared jeep') + (park ? ' · ' + park : ''))}&dates=${c(s.pickupRaw || s.start)}/${c(s.end)}&ctz=Asia%2FColombo&details=${encodeURIComponent(`Booking ${o.code}. Seat ${o.seats.join(', ')}. Pickup ${s.pickup || ''}. Your e-ticket: ${location.origin}/t/${o.code}?k=${o.k}`)}` };
/* If too few guests join, a guest can still go by paying for the empty seats the jeep needs. */
function soloNote(need, extra, cancelAt, cur) {
  if (!need || need < 1) return '';
  const by = cancelAt ? new Date(cancelAt).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Colombo' }) : '';
  const f = n => cur ? fmtCur(n, cur) : fmt(n);
  return `<div class="solo"><b>Not enough guests join? You can still go.</b><p>If we cannot find ${need === 1 ? 'one more guest' : need + ' more guests'}${by ? ' by <b>' + by + '</b>' : ''}, you can still take the safari. Pay <b>${f(extra)}</b> extra (${need} empty seat${need > 1 ? 's' : ''}) and it goes ahead anyway. We will contact you before then. Otherwise you get a full refund.</p></div>`;
}
function celebrate(o) {
  // o: { state: 'paid'|'reserved'|'unpaid', name, code, k, seats, date, ses, loc, ticketReady, email, minSeats, payWindowH }
  const s = sesAt(o.loc, o.ses), park = (locOf(o.loc) || {}).name || '', first = String(o.name || '').split(' ')[0];
  const start = new Date(`${o.date}T${s.pickupRaw || s.start || '06:00'}:00+05:30`);
  const dl = o.deadline ? new Date(o.deadline).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : `${o.payWindowH} hours from now`;
  const title = o.state === 'payup' ? `Your jeep is going ahead${first ? ', ' + esc(first) : ''}!` : o.state === 'paid' ? `You're going on safari${first ? ', ' + esc(first) : ''}!` : o.state === 'reserved' ? `Your seat is reserved${first ? ', ' + esc(first) : ''}` : 'Payment not finished';
  const sub = o.state === 'payup' ? `Enough travellers have booked, so this safari is on. To keep your seat${o.seats.length > 1 ? 's' : ''}, please pay <b>${fmt(o.amount)}</b> by <b>${dl}</b>. We have also emailed you a payment link.` : o.state === 'paid' ? (o.ticketReady ? 'Your jeep has enough travellers, so the safari is on. Your QR e-ticket is in your inbox.' : `Payment received. Your QR e-ticket is emailed as soon as the jeep reaches ${o.minSeats} paid seats.`)
    : o.state === 'reserved' ? `Nothing to pay yet. When ${o.minSeats} seats are reserved we email you a payment link, and you have ${o.payWindowH} hours to pay.` : 'No money was taken. Your seats are still held for a short time, so you can try again.';
  const next = o.state === 'payup' ? [['Now', 'Pay to confirm your seat', `Pay ${fmt(o.amount)} securely by card before ${dl}, or the seat is released.`], ['After you pay', 'E-ticket emailed', 'Your QR ticket arrives as soon as your payment is confirmed.'], ['Day before', 'Pickup reminder', `We email the pickup time (${esc(s.pickup || '')}) and your driver's details.`]] : o.state === 'paid' ? [['Now', o.ticketReady ? 'E-ticket emailed' : `E-ticket when ${o.minSeats} seats are paid`, 'Keep it on your phone. It works offline in the park.'], ['Day before', 'Pickup reminder', `We email you the pickup time (${esc(s.pickup || '')}) and your driver's details.`], ['Safari day', 'Watch your driver arrive', 'Your ticket shows when the jeep is on the way to you.']]
    : o.state === 'reserved' ? [['Soon', 'Jeep fills up', `When ${o.minSeats} seats are reserved, everyone gets a payment link.`], [`Within ${o.payWindowH}h`, 'Pay to keep your seat', 'Pay securely by card from the email link.'], ['Then', 'E-ticket emailed', 'Your QR ticket arrives once the jeep is confirmed.']] : [];
  const share = `${location.origin}/s/${TID}`, msg = `I booked a seat on a shared jeep safari${park ? ' at ' + park : ''} on ${nice(o.date)}. Join me on the same jeep: ${share}`;
  frame(`<div class="cel fade ${o.state}">
    <div class="cel-art" aria-hidden="true"><div class="cel-sun"></div><div class="cel-hill h1"></div><div class="cel-hill h2"></div><div class="cel-jeep">${JEEP('#2f3a1c', 86, 54)}</div><div class="cel-badge">${o.state === 'unpaid' ? '!' : '✓'}</div></div>
    <div class="cel-body"><h1>${title}</h1><p class="muted">${sub}</p>
    <div class="stub"><div class="stub-l"><span class="eb">${esc(park || 'Shared safari')}</span><b>${esc(s.name || '')}</b><span>${nice(o.date)}</span>
      <div class="stub-row"><div>Pickup<b>${esc(s.pickup || '-')}</b></div><div>Seat${o.seats.length > 1 ? 's' : ''}<b>${o.seats.join(', ')}</b></div><div class="wide">Safari time<b>${esc(timeShort(s.time || ''))}</b></div></div></div>
      <div class="stub-r"><span>Booking code</span><b class="mono">${esc(o.code)}</b></div></div>
    ${o.state !== 'unpaid' && o.solo ? soloNote(o.solo.need, o.solo.extra, o.solo.cancelAt, o.solo.cur) : ''}
    ${o.state !== 'unpaid' && start > new Date() ? `<div class="count" id="count" aria-live="off"></div>` : ''}
    <div class="acts">${o.state === 'unpaid' ? `<a class="btn primary big" href="/s/${esc(TID)}?pay=${encodeURIComponent(o.code)}&k=${encodeURIComponent(o.k)}">Try paying again</a>`
      : `${o.state === 'paid' && o.ticketReady ? `<a class="btn primary big" href="/t/${encodeURIComponent(o.code)}?k=${encodeURIComponent(o.k)}">Open my e-ticket</a>` : (o.state === 'reserved' || o.state === 'payup') ? `<a class="btn primary big" href="/s/${esc(TID)}?pay=${encodeURIComponent(o.code)}&k=${encodeURIComponent(o.k)}">${o.state === 'payup' ? `Pay ${fmt(o.amount)} now` : 'Pay now to lock it in'}</a>` : ''}
      <a class="btn big" target="_blank" rel="noopener" href="${gcalLink(o, s, park)}">Add to calendar</a>`}</div>
    ${next.length ? `<h3 class="nx-h">What happens next</h3><ol class="nxt">${next.map(([w, b, p]) => `<li><span class="w">${w}</span><div><b>${b}</b><p>${p}</p></div></li>`).join('')}</ol>` : ''}
    ${o.state !== 'unpaid' ? `<div class="invite"><div><b>Travelling with friends?</b><p>Invite them to this same jeep. It also helps the jeep fill up faster.</p></div><div class="acts"><a class="btn ok" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(msg)}">Share on WhatsApp</a><button class="btn" id="shareBtn">Share link</button></div></div>` : ''}
    ${o.email ? `<p class="tiny muted" style="text-align:center;margin-top:14px">A confirmation is on its way to <b>${esc(o.email)}</b>.</p>` : ''}</div></div>`);
  const sb = $('#shareBtn'); if (sb) sb.onclick = async () => { try { if (navigator.share) await navigator.share({ title: 'Join my safari jeep', text: msg, url: share }); else { await navigator.clipboard.writeText(share); toast('Link copied') } } catch (e) { } };
  const cd = $('#count');
  if (cd) { const tick = () => { const ms = start - Date.now(); if (ms <= 0) { cd.remove(); return } const d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60, x = Math.floor(ms / 1e3) % 60;
    cd.innerHTML = `<span class="lbl">Your pickup is in</span>${[[d, 'days'], [h, 'hours'], [m, 'min'], [x, 'sec']].map(([v, l]) => `<div><b>${pad2(v)}</b><span>${l}</span></div>`).join('')}` }; tick(); setInterval(tick, 1000) }
  if (o.state !== 'unpaid') confetti();
}
/* Falling leaves and petals in safari colours (skipped for reduced motion). */
function confetti() {
  if (reduceMotion()) return;
  const c = document.createElement('canvas'); c.className = 'confetti'; document.body.appendChild(c);
  const x = c.getContext('2d'), W = c.width = innerWidth * devicePixelRatio, H = c.height = innerHeight * devicePixelRatio, cols = ['#c0682a', '#e9a54f', '#5b6b3a', '#3f5a2e', '#f2d27a', '#a64b2a'];
  const ps = Array.from({ length: 140 }, () => ({ x: W / 2 + (Math.random() - .5) * W * .3, y: H * .35, vx: (Math.random() - .5) * 14 * devicePixelRatio, vy: (-Math.random() * 14 - 6) * devicePixelRatio, r: (4 + Math.random() * 6) * devicePixelRatio, a: Math.random() * 6, va: (Math.random() - .5) * .3, c: cols[Math.floor(Math.random() * cols.length)], leaf: Math.random() < .5 }));
  let t = 0; (function f() { x.clearRect(0, 0, W, H); t++;
    ps.forEach(p => { p.vy += .35 * devicePixelRatio; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.a += p.va; x.save(); x.translate(p.x, p.y); x.rotate(p.a); x.fillStyle = p.c; x.globalAlpha = Math.max(0, 1 - t / 220);
      if (p.leaf) { x.beginPath(); x.ellipse(0, 0, p.r, p.r * .45, 0, 0, 7); x.fill() } else x.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); x.restore() });
    if (t < 220) requestAnimationFrame(f); else c.remove() })();
}

/* ----- Coming back from the payment page, or opening the "pay now" link from the email ----- */
async function purchase() {
  try { return await GET(`/api/shared/${encodeURIComponent(TID)}/purchase?code=${encodeURIComponent(payCode || doneCode)}&k=${encodeURIComponent(KEY)}`) }
  catch (e) { return { error: e.message } }
}
async function showDone(tries = 0) {
  const p = await purchase();
  if (p.cur) fmt = n => fmtCur(n, p.cur);
  if (p.error || p.gone) return frame(`<div class="card bad-link"><h2>We couldn't find that booking</h2><p class="muted">${esc(p.error || 'Those seats are no longer held.')}</p><a class="btn primary" href="/s/${esc(TID)}">Back to the trip</a></div>`);
  if (!p.paid && tries < 20) { frame(`<div class="card bad-link"><div class="spin" aria-hidden="true"></div><h1>Confirming your payment…</h1><p class="muted">This usually takes a few seconds.</p></div>`); return setTimeout(() => showDone(tries + 1), 2500) }
  celebrate({ state: p.paid ? 'paid' : 'unpaid', name: p.name, code: p.code, k: p.k, seats: p.seats, date: p.date, ses: p.ses, loc: p.loc, ticketReady: p.ticketReady, solo: p.paid ? p.solo : null, minSeats: p.minSeats || CFG.minSeats, payWindowH: p.payWindowH || CFG.payWindowH });
}
async function showPayLink() {
  const p = await purchase();
  if (p.cur) fmt = n => fmtCur(n, p.cur);
  if (p.error || p.gone) return frame(`<div class="card bad-link"><h2>These seats are no longer held</h2><p class="muted">${esc(p.error || 'The payment time ran out and the seats were released.')} If seats are still free you can pick them again.</p><a class="btn primary" href="/s/${esc(TID)}">Choose seats</a></div>`);
  if (p.paid) return showDone();
  const s = SESS[p.ses];
  let provider = (CFG.providers[0] || {}).id;
  frame(`${banner('Pay for your seat', 'Shared jeep · ' + TID)}
  <div class="card fade d1" style="margin-top:14px"><div class="facts" style="margin-top:0"><div>Safari<b>${esc(s ? s.short : '')} · ${shortDate(p.date)}</b></div><div>Seats<b>${p.seats.join(', ')}</b></div><div>Amount<b>${fmt(p.amount)}</b></div><div>Code<b class="mono">${esc(p.code)}</b></div></div>
  <p class="muted" style="margin:14px 0 10px">Hi ${esc(p.name.split(' ')[0])}! ${p.deadline ? 'Please pay before ' + new Date(p.deadline).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' so we can keep your seat.' : ''}</p>
  ${online ? `${CFG.providers.length > 1 ? `<div class="grid" style="gap:8px;margin-bottom:10px">${CFG.providers.map(x => `<button type="button" class="opt ${x.id === provider ? 'on' : ''}" data-p="${x.id}" style="padding:12px 44px 12px 14px"><span class="radio"></span><b>${esc(x.label)}</b></button>`).join('')}</div>` : ''}<button class="btn primary block" id="payNow">Pay ${fmt(p.amount)}</button><p class="tiny muted" style="margin:10px 0 0">You'll pay on a secure page. Your card details never touch our website.</p>` : '<div class="note">Online payment is not switched on. Please contact us to pay.</div>'}</div>`);
  $$('[data-p]').forEach(b => b.onclick = () => { provider = b.dataset.p; $$('[data-p]').forEach(x => x.classList.toggle('on', x === b)) });
  const pn = $('#payNow'); if (pn) pn.onclick = () => busy(pn, async () => { const j = await POST(`/api/shared/${encodeURIComponent(TID)}/pay`, { code: payCode, k: KEY, provider }); location.href = j.checkoutUrl });
}

/* ----- "Go alone": the jeep is short of guests, so this guest pays for the empty seats and goes anyway ----- */
async function showSolo() {
  let q;
  try { q = await GET(`/api/shared/${encodeURIComponent(TID)}/solo?code=${encodeURIComponent(soloCode)}&k=${encodeURIComponent(KEY)}`) }
  catch (e) { return frame(`<div class="card bad-link"><h2>We couldn't find that booking</h2><p class="muted">${esc(e.message)}</p><a class="btn primary" href="/s/${esc(TID)}">Back to the trip</a></div>`) }
  if (q.cur) fmt = n => fmtCur(n, q.cur);
  const s = sesAt(q.loc, q.ses), first = String(q.name || '').split(' ')[0];
  const by = q.cancelAt ? new Date(q.cancelAt).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Colombo' }) : '';
  const ph = String(CFG.phone || ''), call = ph ? `<a class="btn" href="tel:${esc(ph.replace(/[^\d+]/g, ''))}">Call us</a><a class="btn" target="_blank" rel="noopener" href="https://wa.me/${esc(ph.replace(/\D/g, ''))}?text=${encodeURIComponent(`Hi, I would like to go alone on shared safari ${TID} (booking ${q.code}).`)}">WhatsApp us</a>` : '';
  if (!q.possible) {
    const msg = ['CONFIRMED', 'FULL', 'STARTED', 'COMPLETED'].includes(q.status) ? 'Good news: this jeep now has enough guests, so your safari is going ahead. Nothing more to pay.' : q.status === 'CANCELLED' ? 'This trip was cancelled and any payment is being refunded in full.' : !q.need ? 'Paying for your own seat is enough for this jeep to go ahead.' : 'Other guests are holding seats on this jeep right now. Please contact us and we will sort it out.';
    return frame(`<div class="card bad-link"><h2>${q.status === 'CANCELLED' ? 'Trip cancelled' : 'Nothing extra to pay'}</h2><p class="muted">${msg}</p><div class="acts" style="justify-content:center;margin-top:12px"><a class="btn primary" href="/s/${esc(TID)}?done=${encodeURIComponent(q.code)}&k=${encodeURIComponent(q.k)}">See my booking</a></div></div>`);
  }
  let provider = (CFG.providers[0] || {}).id;
  frame(`${banner('You can still go', 'Shared jeep · ' + TID)}
  <div class="card fade d1" style="margin-top:14px">
    <p style="margin-top:0">Hi ${esc(first)}, we are still looking for guests for the ${esc((s.name || 'safari').toLowerCase())} on <b>${nice(q.date)}</b>. The jeep needs ${q.minSeats} paid seats to run.</p>
    <p class="muted">If nobody else joins${by ? ' by <b>' + by + '</b>' : ''}, pay for the empty seat${q.need > 1 ? 's' : ''} and the safari goes ahead with you. Or do nothing, and you get a full refund.</p>
    <div class="facts">${q.own ? `<div>Your seat${q.ownSeats.length > 1 ? 's' : ''} (${q.ownSeats.join(', ')})<b>${fmt(q.own)}</b></div>` : ''}<div>${q.need} empty seat${q.need > 1 ? 's' : ''} × ${fmt(q.price)}<b>${fmt(q.extra)}</b></div><div>To pay now<b>${fmt(q.total)}</b></div><div>Booking code<b class="mono">${esc(q.code)}</b></div></div>
    ${online ? `${CFG.providers.length > 1 ? `<div class="grid" style="gap:8px;margin:12px 0 10px">${CFG.providers.map(x => `<button type="button" class="opt ${x.id === provider ? 'on' : ''}" data-p="${x.id}" style="padding:12px 44px 12px 14px"><span class="radio"></span><b>${esc(x.label)}</b></button>`).join('')}</div>` : ''}<button class="btn primary block" id="soloPay" style="margin-top:12px">Pay ${fmt(q.total)} and go</button><p class="tiny muted" style="margin:10px 0 0">You'll pay on a secure page. If another guest books before you pay, the price goes down.</p>`
      : '<div class="note" style="margin-top:12px">Online payment is not switched on. Please contact us and pay in cash or by bank transfer.</div>'}
    ${call ? `<div class="acts" style="margin-top:12px">${call}</div>` : ''}</div>`);
  $$('[data-p]').forEach(b => b.onclick = () => { provider = b.dataset.p; $$('[data-p]').forEach(x => x.classList.toggle('on', x === b)) });
  const sp = $('#soloPay'); if (sp) sp.onclick = () => busy(sp, async () => { const j = await POST(`/api/shared/${encodeURIComponent(TID)}/solo-pay`, { code: soloCode, k: KEY, provider }); location.href = j.checkoutUrl });
}

/* ----- Booking a seat: 1 seats, 2 details + pickup + extras, 3 payment ----- */
async function pickSeats() {
  let trip;
  try { trip = await GET(`/api/shared/${encodeURIComponent(TID)}?token=${encodeURIComponent(TOKEN)}`) } catch (e) { return invalid() }
  try { sessionStorage.setItem('park', trip.loc) } catch (e) { }
  if (trip.full && trip.nextId) { location.replace('/s/' + trip.nextId); return }
  if (trip.cur) fmt = n => fmtCur(n, trip.cur); // a trip keeps the currency it was priced in
  if (!online && !trip.allowLater) return frame(`<div class="card bad-link"><h2>Booking opens soon</h2><p class="muted">Online payment is not switched on yet. Please contact us to book a seat.</p></div>`);
  const s = sesAt(trip.loc, trip.ses), park = locOf(trip.loc) || { name: trip.locName, radiusKm: CFG.radiusKm, lat: CFG.baseLat, lng: CFG.baseLng, office: CFG.office };
  let step = 0, taken = new Set(trip.taken), locked = new Set(trip.locked);
  const mine = new Map(trip.mine.map(m => [m.n, new Date(m.until).getTime()])); // seat -> lock ends
  const maxSeats = trip.seatsMax, minSeats = trip.minSeats;
  const f = { name: '', cc: '+94', phone: '', email: '', pmode: 'hotel', hotel: '', lat: null, lng: null, km: null, meal: {}, bino: false, guide: false, pay: online ? 'card' : 'later', terms: false, provider: (CFG.providers[0] || {}).id };
  const seatsSorted = () => [...mine.keys()].sort((a, b) => a - b);
  const mealCount = () => seatsSorted().filter(n => (f.meal[n] || MEAL_NONE) !== MEAL_NONE).length;
  const binoP = () => f.bino && EXTRAS.bino ? EXTRAS.bino.price : 0, guideP = () => f.guide && EXTRAS.guide ? EXTRAS.guide.price : 0;
  const total = () => mine.size * trip.price + mealCount() * MEAL_PRICE + (mine.size ? binoP() + guideP() : 0);

  const ico = d => `<svg class="fi" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IC = { time: ico('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'), pin: ico('<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'), tag: ico('<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.2"/>'), seat: ico('<path d="M7 4h7a2 2 0 0 1 2 2v7H7z"/><path d="M5 13h14v4a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/>') };
  const parkShort = () => String(park.name || '').replace(/ National Park$/, '');
  function head(slim = true) {
    const ss = seatsSorted();
    return `${slim ? `<div class="slim fade"><div><b>${esc(parkShort())} · ${esc(s.short || s.name)}</b><span>${shortDate(trip.date)} · pickup ${esc(s.pickup)}</span></div>${ss.length ? `<span class="slim-seat">Seat${ss.length > 1 ? 's' : ''} ${ss.join(', ')}</span>` : ''}</div>` : ''}
    <div class="road" aria-label="Step ${step + 1} of 4"><div class="road-line"><i style="width:${(step + .5) / 4 * 100}%"></i><span class="road-jeep" style="left:${(step + .5) / 4 * 100}%">${JEEP('#fff6e6', 30, 19)}</span></div>
    <div class="road-steps">${['Seats', 'Details', 'Payment', 'E-ticket'].map((l, i) => `<span class="${i < step ? 'done' : i === step ? 'on' : ''}">${i < step ? '✓ ' : ''}${l}</span>`).join('')}</div></div>`;
  }
  /* Step 1: the trip as a boarding pass, with the jeep (front at the top) and its seats below the tear line. */
  function pass() {
    const need = minSeats - trip.paid, free = maxSeats - taken.size, ss = seatsSorted(), t0 = String(s.time || '').split(' - ')[0];
    return `<section class="pass fade" aria-label="Your safari">
      <div class="pass-top">
        <div class="pass-r1"><span class="pass-k">Shared jeep ${trip.jeepNo || 1}</span><a class="chg" href="/shared?loc=${encodeURIComponent(trip.loc)}&ses=${encodeURIComponent(trip.ses)}&date=${trip.date}">Change date</a></div>
        <div class="pass-g">
          <div class="pg-park"><span class="pass-k">Park</span><b class="pass-park">${esc(parkShort())}</b></div>
          <div><span class="pass-k">Date</span><b>${shortDate(trip.date)}</b></div>
          <div><span class="pass-k">${esc(s.short || 'Safari')}</span><b>${esc(t0)}</b></div>
          <div><span class="pass-k">Pickup</span><b>${esc(s.pickup)}</b></div>
        </div>
        <div class="pass-st ${need <= 0 ? 'on' : ''}">${need <= 0 ? 'Safari is on ✓' : `Runs at ${minSeats} paid seats · ${need} to go`}<span>${free} of ${maxSeats} seats left</span></div>
      </div>
      <div class="tear" aria-hidden="true"></div>
      <div class="pass-b">
        <div class="pass-seats"><div class="pass-k" style="text-align:center;margin-bottom:10px">Tap a seat · held ${trip.holdMin} min</div>${seatMap()}</div>
        <div class="pass-side"><span class="pass-k">Your seat${ss.length === 1 ? '' : 's'}</span><b class="pass-sel">${ss.length ? ss.join(', ') : '–'}</b>
          <span class="pass-k" style="margin-top:12px">${ss.length || 0} × ${fmt(trip.price)}</span><b class="pass-tot">${fmt(total())}</b>${timerHTML()}</div>
      </div>
    </section>
    <details class="howto"><summary>How shared jeeps work · full refund if it doesn't run</summary><ol class="small how">${online ? '<li>Pick seats and pay now' + (trip.allowLater ? ', or reserve for free' : '') + '.</li>' : '<li>Pick seats and reserve them for free.</li>'}<li>When ${minSeats} seats are reserved, anyone who hasn't paid gets a payment link (${trip.payWindowH} hours to pay).</li><li>Once ${minSeats} seats are paid, the safari is on and your QR e-ticket is emailed.</li><li>Not enough people? Full refund.</li></ol></details>`;
  }
  function summary() {
    const ss = seatsSorted();
    return `<div class="card sum side"><h3>Your booking</h3>
      <div class="r"><span>${esc(park.name)}</span><b>${esc(s.short)} · ${shortDate(trip.date)}</b></div>
      <div class="r"><span>Seat${ss.length === 1 ? '' : 's'}</span><b>${ss.length ? ss.join(', ') : '-'}</b></div>
      ${ss.length ? `<div class="r"><span>${ss.length} × ${fmt(trip.price)}</span><b>${fmt(ss.length * trip.price)}</b></div>` : ''}
      ${mealCount() ? `<div class="r"><span>Meal pack × ${mealCount()}</span><b>${fmt(mealCount() * MEAL_PRICE)}</b></div>` : ''}
      ${ss.length && binoP() ? `<div class="r"><span>Binoculars</span><b>${fmt(binoP())}</b></div>` : ''}
      ${ss.length && guideP() ? `<div class="r"><span>Naturalist guide</span><b>${fmt(guideP())}</b></div>` : ''}
      <div class="tot"><span>Total</span><b>${fmt(total())}</b></div>${timerHTML()}</div>`;
  }
  const left = () => mine.size ? Math.min(...mine.values()) - Date.now() : 0;
  function timerHTML() {
    if (!mine.size) return '';
    const ms = left();
    if (ms <= 0) return `<div class="timer out" id="tm">Your seat lock ran out. <button class="lnk" id="rehold" style="font-weight:700">Keep my seats</button></div>`;
    const m = Math.floor(ms / 60000), sec = Math.floor(ms / 1000) % 60;
    return `<div class="timer ${ms < 180000 ? 'low' : ''}" id="tm">Seats held for you for <b>${m}:${String(sec).padStart(2, '0')}</b></div>`;
  }
  setInterval(() => { const t = $('#tm'); if (!t) return; const was = t.classList.contains('out'); t.outerHTML = timerHTML(); if (!was || left() > 0) wireTimer() }, 1000);
  function wireTimer() { const r = $('#rehold'); if (r) r.onclick = () => busy(r, async () => { for (const n of seatsSorted()) await hold(n, true); render() }) }

  async function hold(n, on) {
    try {
      const r = await POST(`/api/shared/${encodeURIComponent(TID)}/hold`, { seat: n, token: TOKEN, on });
      taken = new Set(r.taken); locked = new Set(r.locked);
      const m = new Map(r.mine.map(x => [x.n, new Date(x.until).getTime()]));
      mine.clear(); m.forEach((v, k) => mine.set(k, v));
      return true;
    } catch (e) {
      if (e.data && e.data.taken) { taken = new Set(e.data.taken); locked = new Set(e.data.locked || []); }
      mine.delete(n); toastErr(e); return false;
    }
  }

  function seatMap() {
    let h = '';
    for (let n = 1; n <= maxSeats; n++) {
      const st = mine.has(n) ? 'mine' : taken.has(n) ? 'taken' : locked.has(n) ? 'lock' : 'free';
      const txt = { mine: 'Your seat', taken: 'Booked', lock: 'On hold', free: 'Free' }[st];
      h += `<button type="button" class="seat ${st}" data-n="${n}" ${['taken', 'lock'].includes(st) ? 'disabled' : ''} aria-pressed="${st === 'mine'}" aria-label="Seat ${n}, ${txt}"><b>${n}</b><small>${txt}</small></button>`;
    }
    return `<div class="jeep2" role="group" aria-label="Seat map. The front of the jeep is at the top.">
      <div class="j-front" aria-hidden="true"><span class="j-arrow">▲ FRONT</span><div class="j-hood"><i></i><i></i><i></i></div><div class="j-wind"></div>
        <div class="j-cab"><span class="j-trk">Tracker</span><span class="j-drv"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M12 14.5V21M9.6 11.2 3.4 9.6M14.4 11.2l6.2-1.6"/></svg>Driver</span></div></div>
      <div class="j-seats">${h}</div><div class="j-tail" aria-hidden="true">BACK</div></div>
      <div class="legend"><span><i></i>Free</span><span><i class="m"></i>Yours</span><span><i class="t"></i>Booked</span></div>`;
  }

  function render(msg) {
    $('#ba').textContent = fmt(total()); $('#bl').textContent = mine.size ? `${mine.size} seat${mine.size > 1 ? 's' : ''}` : 'Pick seats'; $('#bk').style.visibility = step ? 'visible' : 'hidden';
    let h = step === 0 ? '' : head(false);
    if (msg) h += `<div class="note bad" style="margin-bottom:12px">${esc(msg)}</div>`;
    if (step === 0) {
      h += pass();
      $('#nx').textContent = mine.size ? 'Continue' : 'Pick a seat'; $('#nx').disabled = !mine.size;
    }
    if (step === 1) h += chatStep();
    if (step === 2) {
      // These seats (with the ones already booked) are enough for the jeep to run, so there is nothing to wait for: payment is needed now.
      const count = taken.size + mine.size, goesAhead = online && count >= minSeats;
      if (goesAhead || !trip.allowLater) f.pay = online ? 'card' : 'later';
      const due = f.pay === 'card' ? total() : 0;
      h += payStep(goesAhead, count, due);
      $('#nx').textContent = due ? `Pay ${fmt(due)}` : count >= minSeats ? 'Confirm my seat' + (mine.size > 1 ? 's' : '') : 'Reserve my seat';
    }
    $('#root').innerHTML = h; wireTimer();
    if (step === 0) $$('.seat:not(:disabled)').forEach(b => b.onclick = async () => {
      const n = +b.dataset.n, on = !mine.has(n);
      b.classList.add('busy');
      if (on) mine.set(n, Date.now() + trip.holdMin * 60000); else mine.delete(n);
      const ok = await hold(n, on);
      if (ok && navigator.vibrate) navigator.vibrate(15);
      if (ok && on) toast(`Seat ${n} is yours for ${trip.holdMin} minutes`);
      render();
    });
    if (step === 1) wireChat();
    if (step === 2) {
      $$('[data-v]').forEach(o => o.onclick = () => { f.pay = o.dataset.v; render() });
      $$('.opt[data-p]').forEach(o => o.onclick = () => { f.provider = o.dataset.p; render() });
      const chk = () => { f.terms = $('#ft').checked; $('#nx').disabled = !f.terms; const pb = $('#payIn'); if (pb) pb.disabled = !f.terms }; $('#ft').onchange = chk; chk();
      const pb = $('#payIn'); if (pb) pb.onclick = () => $('#nx').click();
    }
  }

  /* ---------- Step 2 "Your details": a short chat, with the e-ticket filling in as the guest answers ---------- */
  const hasExtras = !!(EXTRAS.meals || EXTRAS.bino || EXTRAS.guide);
  const first = () => String(f.name || '').trim().split(' ')[0];
  const mealAll = () => { const v = seatsSorted().map(n => f.meal[n] || MEAL_NONE); return v.every(x => x === v[0]) ? v[0] : 'mixed' };
  const extrasText = () => [mealCount() ? `Meal pack × ${mealCount()}` : '', f.bino && EXTRAS.bino ? EXTRAS.bino.name : '', f.guide && EXTRAS.guide ? EXTRAS.guide.name : ''].filter(Boolean).join(' · ');
  const pickupOk = () => f.pmode === 'office' ? f.pmodeSet : (String(f.hotel).length > 1 && f.km != null && f.km <= park.radiusKm);
  const QS = () => [
    { k: 'name', ask: `Seat${mine.size > 1 ? 's' : ''} ${seatsSorted().join(', ')} ${mine.size > 1 ? 'are' : 'is'} yours! What's your full name?`, ans: () => f.name, ok: () => String(f.name).trim().length > 1 },
    { k: 'phone', ask: `Thanks ${esc(first())}! What's your mobile (WhatsApp) number? Your driver sends pickup updates here.`, ans: () => `${f.cc} ${f.phone}`, ok: () => String(f.phone).length >= 7 },
    { k: 'email', ask: 'And your email? Your e-ticket goes there.', ans: () => f.email, ok: () => /^\S+@\S+\.\S+$/.test(f.email) },
    { k: 'pickup', ask: `Where should we pick you up? Hotel pickup is free within ${park.radiusKm} km.`, ans: () => f.pmode === 'office' ? `I'll meet you at the office` : `${f.hotel} · ${f.km} km`, ok: pickupOk },
    ...(hasExtras ? [{ k: 'extras', ask: 'Would you like any extras?', ans: () => extrasText() || 'No extras, thanks', ok: () => !!f.extrasDone }] : []),
  ];
  const firstOpen = () => { const q = QS(); const i = q.findIndex(x => !x.ok()); return i < 0 ? q.length : i };
  const BOT = '<i class="ch-av" aria-hidden="true"><img src="/icons/logo.png?v=2" alt=""></i>';
  function ticket() {
    const ss = seatsSorted(), t0 = String(s.time || '').split(' - ')[0];
    const from = f.pmode === 'office' && f.pmodeSet ? 'Our office' : f.hotel && f.km != null ? f.hotel : '';
    const v = (x, ph) => x ? esc(x) : `<span class="tk-ph">${ph}</span>`;
    return `<aside class="tk pass" id="tk" aria-label="Your e-ticket preview" aria-live="polite">
      <div class="tk-top"><span class="pass-k">Passenger</span><b class="tk-name">${v(f.name, 'Your name')}</b>
        <div class="tk-g"><div><span class="pass-k">Park</span><b>${esc(parkShort())}</b></div><div><span class="pass-k">Date</span><b>${shortDate(trip.date)}</b></div>
        <div><span class="pass-k">${esc(s.short || 'Safari')}</span><b>${esc(t0)}</b></div><div><span class="pass-k">Seat${ss.length > 1 ? 's' : ''}</span><b>${ss.join(', ')}</b></div></div></div>
      <div class="tear" aria-hidden="true"></div>
      <div class="tk-bot"><div class="tk-qr" aria-hidden="true"></div><div class="tk-more"><span class="pass-k">Pickup ${esc(s.pickup)} from</span><b>${v(from, 'Not chosen yet')}</b>
        ${extrasText() ? `<span class="pass-k" style="margin-top:6px">Extras</span><b>${esc(extrasText())}</b>` : ''}
        <span class="pass-k" style="margin-top:6px">Total</span><b class="tk-tot">${fmt(total())}</b></div></div></aside>`;
  }
  function inputFor(q) {
    if (q.k === 'name') return `<form class="ch-in" data-k="name"><input class="inp" id="fn" autocomplete="name" placeholder="Full name" value="${esc(f.name)}" aria-label="Full name"><button class="ch-send" aria-label="Send">↑</button></form>`;
    if (q.k === 'phone') return `<form class="ch-in" data-k="phone"><select class="inp ch-cc" id="fc" aria-label="Country code">${['+94', '+44', '+49', '+33', '+91', '+1', '+61', '+81', '+39', '+31', '+86', '+7', '+46', '+41'].map(c => `<option ${c === f.cc ? 'selected' : ''}>${c}</option>`).join('')}</select><input class="inp" id="fp" inputmode="tel" autocomplete="tel-national" placeholder="Mobile number" value="${esc(f.phone)}" aria-label="Mobile number"><button class="ch-send" aria-label="Send">↑</button></form>`;
    if (q.k === 'email') return `<form class="ch-in" data-k="email"><input class="inp" id="fe" type="email" autocomplete="email" placeholder="you@example.com" value="${esc(f.email)}" aria-label="Email"><button class="ch-send" aria-label="Send">↑</button></form>`;
    if (q.k === 'pickup') {
      if (f.pmode !== 'hotel' || !f.hotelOpen) return `<div class="ch-opts"><button type="button" class="ch-o" data-pm="hotel">From my hotel</button><button type="button" class="ch-o" data-pm="office">Meet at your office</button></div>`;
      return `<div class="ch-hotel"><input class="inp" id="fh" value="${esc(f.hotel)}" placeholder="Hotel name" aria-label="Hotel name">
        <div class="msearch"><input class="inp" id="ps" placeholder="Search your hotel or town" autocomplete="off" aria-label="Search your hotel or town"><div class="mres" id="pr"></div></div>
        <div class="lmap" id="pmap"></div><button type="button" class="btn ghost sm" id="ploc" style="margin-top:8px">Use my location</button><p class="tiny muted" id="pinfo" style="margin:6px 0 0">${f.km != null ? esc(pinText()) : 'Search, or tap the map to drop a pin on your hotel.'}</p>
        <div class="ch-row"><button type="button" class="lnk" data-pm="office">Meet at the office instead</button><button type="button" class="btn primary sm" id="hotelOk">Use this hotel</button></div></div>`;
    }
    if (q.k === 'extras') return `<div class="ch-ex">
      ${EXTRAS.meals ? `<label class="ch-meal"><span>Meal pack <small>+${fmt(MEAL_PRICE)} a seat</small></span><select class="inp" id="fm" aria-label="Meal pack">${[MEAL_NONE, ...MEAL_OPTS].map(o => `<option ${o === mealAll() ? 'selected' : ''}>${o}</option>`).join('')}${mealAll() === 'mixed' ? '<option selected>mixed</option>' : ''}</select></label>` : ''}
      <div class="ch-opts">${EXTRAS.bino ? `<button type="button" class="ch-o ${f.bino ? 'on' : ''}" id="xb" aria-pressed="${f.bino}">${esc(EXTRAS.bino.name)} <small>+${fmt(EXTRAS.bino.price)}</small></button>` : ''}${EXTRAS.guide ? `<button type="button" class="ch-o ${f.guide ? 'on' : ''}" id="xg" aria-pressed="${f.guide}">${esc(EXTRAS.guide.name)} <small>+${fmt(EXTRAS.guide.price)}</small></button>` : ''}</div>
      <button type="button" class="btn primary sm" id="exDone">${extrasText() ? 'Done' : 'No extras, thanks'}</button></div>`;
    return '';
  }
  function chatStep() {
    const q = QS(), cur = Math.min(f.q != null ? f.q : firstOpen(), q.length);
    let c = '';
    q.forEach((x, i) => {
      if (i > cur) return;
      c += `<div class="ch-l">${BOT}<div class="ch-b us">${x.ask}</div></div>`;
      if (i < cur) c += `<div class="ch-r"><div class="ch-b me">${esc(x.ans())}</div><button type="button" class="ch-edit" data-edit="${i}">Edit</button></div>`;
    });
    if (cur >= q.length) c += `<div class="ch-l">${BOT}<div class="ch-b us"><b>All set${first() ? ', ' + esc(first()) : ''}!</b> Check your ticket, then continue to payment.</div></div>`;
    return `<div class="chatwrap"><section class="chat card" aria-label="Your details"><div class="ch-msgs" id="chMsgs" role="log" aria-live="polite">${c}</div>${cur < q.length ? `<div class="ch-input">${inputFor(q[cur])}</div>` : ''}</section>${ticket()}</div>`;
  }
  const refreshTicket = () => { const t = $('#tk'); if (t) t.outerHTML = ticket(); $('#ba').textContent = fmt(total()) };
  const chatBox = () => matchMedia('(min-width:821px)').matches;
  const toBottom = () => { const m = $('#chMsgs'); if (m) m.scrollTop = m.scrollHeight };
  const advance = () => { f.q = null; render(); const i = $('.ch-input input, .ch-input select'); if (i && !matchMedia('(max-width:700px)').matches) i.focus({ preventScroll: true }); if (chatBox()) { toBottom(); return } const last = $('.ch-input') || $$('.ch-l').pop(); if (last) last.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) };
  function wireChat() {
    toBottom();
    const q = QS(), done = firstOpen() >= q.length && f.q == null;
    $('#nx').textContent = 'Continue'; $('#nx').disabled = !done;
    $$('.ch-edit').forEach(b => b.onclick = () => { f.q = +b.dataset.edit; if (QS()[f.q].k === 'pickup') f.hotelOpen = f.pmode === 'hotel'; if (QS()[f.q].k === 'extras') f.extrasDone = false; render() });
    const form = $('.ch-in');
    if (form) {
      const live = () => { readForm(); refreshTicket() };
      ['fn', 'fp', 'fe'].forEach(i => { const el = $('#' + i); if (el) el.oninput = live });
      const fc = $('#fc'); if (fc) fc.onchange = () => { f.cc = fc.value };
      form.onsubmit = e => {
        e.preventDefault(); readForm(); if (fc) f.cc = fc.value;
        const x = QS().find(y => y.k === form.dataset.k);
        if (!x.ok()) { toast(form.dataset.k === 'email' ? 'Please check the email address.' : form.dataset.k === 'phone' ? 'Please enter your mobile number.' : 'Please enter your full name.'); return }
        advance();
      };
    }
    $$('[data-pm]').forEach(o => o.onclick = () => {
      readForm(); f.pmode = o.dataset.pm;
      if (f.pmode === 'office') { f.pmodeSet = true; f.hotelOpen = false; advance() } else { f.pmodeSet = false; f.hotelOpen = true; render(); const hb = $('.ch-hotel'); if (hb && !chatBox()) hb.scrollIntoView({ block: 'center', behavior: 'smooth' }) }
    });
    if ($('#pmap')) {
      const hk = () => { readForm(); const ok = $('#hotelOk'); if (ok) ok.disabled = !pickupOk(); refreshTicket() };
      $('#fh').oninput = hk; pickupMap(hk); hk();
      $('#hotelOk').onclick = () => { readForm(); if (pickupOk()) { f.hotelOpen = false; advance() } };
    }
    const fm = $('#fm'); if (fm) fm.onchange = () => { if (fm.value !== 'mixed') seatsSorted().forEach(n => f.meal[n] = fm.value); refreshTicket(); const d = $('#exDone'); if (d) d.textContent = extrasText() ? 'Done' : 'No extras, thanks' };
    const tog = (id, key) => { const b = $(id); if (b) b.onclick = () => { f[key] = !f[key]; b.classList.toggle('on', f[key]); b.setAttribute('aria-pressed', f[key]); refreshTicket(); $('#exDone').textContent = extrasText() ? 'Done' : 'No extras, thanks' } };
    tog('#xb', 'bino'); tog('#xg', 'guide');
    const ed = $('#exDone'); if (ed) ed.onclick = () => { f.extrasDone = true; advance() };
  }

  /* ---------- Step 3 "Payment": the ticket again, with the jeep meter showing how close the safari is to running ---------- */
  function payStep(goesAhead, count, due) {
    // isOn: with these seats the jeep has enough guests to run (whether or not card payment is switched on)
    const ss = seatsSorted(), need = Math.max(0, minSeats - count), wasOn = taken.size >= minSeats, isOn = count >= minSeats;
    const others = [...taken].sort((a, b) => a - b);
    let boxes = '', k = 0;
    const box = (cls, txt, lbl) => { k++; return `<span class="pm-s ${cls}" style="--n:${k}" title="${lbl}">${txt}</span>${k === minSeats && k < maxSeats ? `<span class="pm-goal" aria-hidden="true"><i>${minSeats}</i></span>` : ''}` };
    others.forEach(n => boxes += box('o', n, 'Booked by another guest'));
    ss.forEach(n => boxes += box('y', n, 'Your seat'));
    for (let i = count; i < maxSeats; i++) boxes += box('e', '', 'Free seat');
    const its = ss.length > 1 ? 'them' : 'it', seatW = ss.length > 1 ? 'seats' : 'seat';
    const head = isOn ? (wasOn ? 'Your safari is on!' : 'You made it happen!') : online ? 'Almost there!' : 'Reserve your seat';
    const sub = isOn
      ? (online ? (wasOn ? `This jeep is already going. Pay now to lock your ${seatW} in.` : `Your ${ss.length > 1 ? ss.length + ' seats' : 'seat'} (orange) complete${ss.length > 1 ? '' : 's'} the jeep. Pay now to lock ${its} in.`)
        : `This jeep is going ahead. Confirm your ${seatW} now and we will contact you to pay ${fmt(total())} before the safari.`)
      : trip.allowLater && online ? `Lock your seat now, or reserve it free and pay when ${need === 1 ? '1 more guest joins' : need + ' more join'}.` : `We need ${need} more guest${need === 1 ? '' : 's'} for this jeep to run. Reserve now and pay when it is confirmed.`;
    const extras = [mealCount() ? `Meal × ${mealCount()}` : '', f.bino && EXTRAS.bino ? EXTRAS.bino.name : '', f.guide && EXTRAS.guide ? EXTRAS.guide.name : ''].filter(Boolean).join(' · ');
    const t0 = String(s.time || '').split(' - ')[0];
    const provs = f.pay === 'card' && CFG.providers.length > 1 ? `<div class="pm-prov">${CFG.providers.map(x => `<button type="button" class="opt ${x.id === f.provider ? 'on' : ''}" data-p="${x.id}"><span class="radio"></span><b>${esc(x.label)}</b></button>`).join('')}</div>` : '';
    return `<section class="pass pm fade" aria-label="Payment">
      <div class="pass-top"><div class="pass-g pm-g">
        <div class="pg-park"><span class="pass-k">Passenger</span><b class="pass-park">${esc(f.name || '')}</b></div>
        <div><span class="pass-k">${esc(parkShort())}</span><b>${shortDate(trip.date)}</b></div>
        <div><span class="pass-k">${esc(s.short || 'Safari')} · pickup</span><b>${esc(s.pickup)}</b></div>
        <div><span class="pass-k">Seat${ss.length > 1 ? 's' : ''}</span><b>${ss.join(', ')}</b></div></div></div>
      <div class="tear" aria-hidden="true"></div>
      <div class="pm-b">
        <div class="pm-meter" role="img" aria-label="${count} of ${minSeats} guests needed${isOn ? ', safari is on' : ''}">${boxes}</div>
        <div class="pm-chip ${isOn ? 'on' : ''}">${isOn ? `Safari is on ✓ · ${count} booked (needs ${minSeats})` : `${count} of ${minSeats} booked · ${need} more needed`}</div>
        <h2 class="pm-h">${head}</h2><p class="pm-p">${sub}</p>
        ${!isOn && online && trip.allowLater ? `<div class="pm-opts">
          <button type="button" class="pm-o ${f.pay === 'card' ? 'on' : ''}" data-v="card"><span class="rd"></span><span><b>Pay now · ${fmt(total())}</b><small>Seat locked in. Full refund if it doesn't run.</small></span></button>
          <button type="button" class="pm-o ${f.pay === 'later' ? 'on' : ''}" data-v="later"><span class="rd"></span><span><b>Reserve now, pay later</b><small>Free. We email a pay link when ${minSeats} seats are reserved (${trip.payWindowH} h to pay).</small></span></button></div>` : ''}
        ${provs}
        <div class="pm-tot"><span>${ss.length} seat${ss.length > 1 ? 's' : ''}${extras ? ' · ' + esc(extras) : ''}</span><b>${fmt(total())}</b>${f.pay === 'card' ? '' : `<small class="pm-later">${isOn ? 'to pay before the safari' : 'to pay when the jeep is confirmed'}</small>`}</div>
        <label class="pm-chk"><input type="checkbox" id="ft" ${f.terms ? 'checked' : ''}><span>I agree to the terms and cancellation policy <details class="pm-pol"><summary>Read</summary>${esc(policyText())}</details></span></label>
        <button type="button" class="pm-btn" id="payIn">${due ? `Pay ${fmt(due)} now →` : isOn ? `Confirm my ${seatW} →` : 'Reserve my seat free →'}</button>
        <div class="pm-trust">${f.pay === 'card' ? `Secure card page by ${esc((CFG.providers.find(x => x.id === f.provider) || {}).label || 'our payment partner')}` : 'Nothing to pay right now'} · full refund if the jeep doesn't run</div>
      </div></section>
      ${!isOn && need > 0 ? `<details class="howto"><summary>Not enough guests? You can still go</summary>${soloNote(need, need * trip.price, trip.cancelAt)}</details>` : ''}`;
  }
  function refreshSum() { const sm = $('.sum'); if (sm) { sm.outerHTML = summary(); wireTimer() } $('#ba').textContent = fmt(total()) }
  function readForm() { ['fn', 'fp', 'fe', 'fh'].forEach(i => { const el = $('#' + i); if (!el) return; ({ fn: v => f.name = v, fp: v => f.phone = v.replace(/\D/g, ''), fe: v => f.email = v, fh: v => f.hotel = v })[i](el.value.trim()) }) }
  const pinText = () => f.km <= park.radiusKm ? `✓ ${f.km} km from our base: free pickup.` : `That pin is ${f.km} km away. Free pickup is within ${park.radiusKm} km, so please choose "Meet at our office".`;

  function pickupMap(chk) {
    const base = [park.lat, park.lng];
    // Google Maps when a key is set, otherwise OpenStreetMap: slPicker hides the difference.
    const map = slPicker($('#pmap'), { center: f.lat != null ? [f.lat, f.lng] : base, zoom: 12 })
      .ring(base, park.radiusKm, { color: '#5b6b3a', fill: 0.07 }).base(base, 'Our base', { stroke: '#c0682a', fill: '#c0682a' });
    const put = (lat, lng, name) => {
      if (!inSriLanka(lat, lng)) return toast('Please drop the pin in Sri Lanka.');
      f.lat = lat; f.lng = lng; f.km = Math.round(haversine(base[0], base[1], lat, lng) * 10) / 10;
      map.pin(lat, lng);
      const fh = $('#fh'); if (name && fh && !fh.value) fh.value = name;
      $('#pinfo').innerHTML = esc(pinText()); $('#pinfo').style.color = f.km <= park.radiusKm ? 'var(--ok)' : 'var(--bad)';
      chk();
    };
    map.onTap((lat, lng) => put(lat, lng));
    if (f.lat != null) map.pin(f.lat, f.lng).view(f.lat, f.lng, 14); else map.fit(0.2);
    slSearchBox($('#ps'), $('#pr'), x => { put(x.lat, x.lng, x.short); map.view(x.lat, x.lng, 15) }, map);
    const loc = $('#ploc');
    if (loc) loc.onclick = () => {
      if (!navigator.geolocation) return toast('Your browser cannot share its location. Tap the map instead.');
      loc.disabled = true;
      navigator.geolocation.getCurrentPosition(p => { loc.disabled = false; const { latitude: la, longitude: lo } = p.coords; if (!inSriLanka(la, lo)) return toast('Your location is outside Sri Lanka. Search for your hotel instead.'); put(la, lo); map.view(la, lo, 15) },
        () => { loc.disabled = false; toast('Could not get your location. Tap the map instead.') }, { enableHighAccuracy: true, timeout: 10000 });
    };
  }

  autoRefresh(async () => {
    if (step !== 0) return;
    const t = await GET(`/api/shared/${encodeURIComponent(TID)}?token=${encodeURIComponent(TOKEN)}`);
    const sig = x => [...x].sort().join(',');
    if (sig(t.taken) === sig(taken) && sig(t.locked) === sig(locked) && t.paid === trip.paid) return;
    taken = new Set(t.taken); locked = new Set(t.locked); trip.paid = t.paid;
    [...mine.keys()].forEach(n => { if (taken.has(n) || locked.has(n)) mine.delete(n) });
    render();
  });
  $('#nx').onclick = async () => {
    if (step === 1) readForm();
    if (step < 2) { step++; render(); scrollTo(0, 0); return }
    const b = $('#nx'); if (b.disabled) return; b.disabled = true;
    try {
      const meals = {}; mine.forEach((_, n) => { if ((f.meal[n] || MEAL_NONE) !== MEAL_NONE) meals[n] = f.meal[n] });
      const hotel = f.pmode === 'hotel';
      const r = await POST(`/api/shared/${encodeURIComponent(TID)}/seats`, { seats: seatsSorted(), token: TOKEN, name: f.name, cc: f.cc, phone: f.phone, email: f.email, hotel: hotel ? f.hotel : '', lat: hotel ? f.lat : null, lng: hotel ? f.lng : null, meals, bino: f.bino, guide: f.guide, pay: f.pay, provider: f.pay === 'card' ? f.provider : undefined });
      if (r.checkoutUrl) { location.href = r.checkoutUrl; return }
      celebrate({ state: r.seatStatus === 'PAYMENT_PENDING' ? 'payup' : 'reserved', amount: r.total, deadline: r.deadline, name: f.name, code: r.code, k: r.k, seats: r.seats, date: trip.date, ses: trip.ses, loc: trip.loc, email: f.email, solo: r.solo, minSeats, payWindowH: trip.payWindowH });
    } catch (e) {
      b.disabled = false;
      if (e.status === 409 && e.data && e.data.taken) { taken = new Set(e.data.taken); locked = new Set(e.data.locked || []); [...mine.keys()].forEach(n => { if (taken.has(n) || locked.has(n)) mine.delete(n) }); step = 0 }
      render(e.message); scrollTo(0, 0);
    }
  };
  $('#bk').onclick = () => { if (step === 1) readForm(); if (step > 0) { step--; render(); scrollTo(0, 0) } };
  render();
}
doneCode ? showDone() : soloCode ? showSolo() : payCode ? showPayLink() : pickSeats();
