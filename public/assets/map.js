/* Sri Lanka maps. Free OpenStreetMap (Leaflet) everywhere; the guest pickup pickers use Google Maps and
   Google place search when a key is set (window.APP_CONFIG.mapsKey) and fall back to OpenStreetMap if Google fails. */
const SL = { bounds: [[5.7, 79.4], [10.0, 82.2]], center: [7.8731, 80.7718] };
const inSriLanka = (lat, lng) => lat >= SL.bounds[0][0] && lat <= SL.bounds[1][0] && lng >= SL.bounds[0][1] && lng <= SL.bounds[1][1];

/** A map that cannot be dragged away from Sri Lanka. */
function slMap(el, { center, zoom = 12 } = {}) {
  const map = L.map(el, { scrollWheelZoom: false, tap: true, minZoom: 7, maxBounds: L.latLngBounds(SL.bounds).pad(0.05), maxBoundsViscosity: 1 });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin', crossOrigin: false, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' }).addTo(map);
  map.setView(center || SL.center, center ? zoom : 8);
  return map;
}

/** Place search limited to Sri Lanka (OpenStreetMap Nominatim). */
async function slSearch(q) {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=lk&limit=6&accept-language=en&q=${encodeURIComponent(q)}`);
  if (!r.ok) throw new Error('Search is not available right now. Tap the map instead.');
  return (await r.json()).map(x => ({ name: x.display_name.replace(/, Sri Lanka$/, ''), short: x.name || x.display_name.split(',')[0], lat: +x.lat, lng: +x.lon }));
}

/** Google place search (Places API New): suggestions in Sri Lanka, closest to `near` first. Spelling mistakes are fine. */
let gToken = null;
async function gSearch(q, near) {
  const G = google.maps.places;
  if (!gToken) gToken = new G.AutocompleteSessionToken();
  const req = { input: q, includedRegionCodes: ['lk'], sessionToken: gToken, language: 'en', region: 'lk' };
  if (near) req.locationBias = { center: { lat: near[0], lng: near[1] }, radius: 50000 };
  const { suggestions } = await G.AutocompleteSuggestion.fetchAutocompleteSuggestions(req);
  return suggestions.filter(x => x.placePrediction).slice(0, 6).map(x => {
    const pp = x.placePrediction, main = pp.mainText ? pp.mainText.toString() : pp.text.toString();
    return { name: pp.text.toString().replace(/, Sri Lanka$/, ''), short: main, pred: pp };
  });
}
/** Coordinates for a chosen Google suggestion (this also closes the billing session). */
async function gResolve(x) {
  const place = x.pred.toPlace();
  await place.fetchFields({ fields: ['location', 'displayName'] });
  gToken = null;
  return { name: x.name, short: (place.displayName && String(place.displayName)) || x.short, lat: place.location.lat(), lng: place.location.lng() };
}

/**
 * Wire a search box: results list under the input, onPick({lat,lng,name,short}) when one is chosen.
 * Pass the picker (from slPicker) so the search uses Google while the map is a Google map.
 */
function slSearchBox(input, list, onPick, picker) {
  let t = null, seq = 0;
  const hide = () => { list.innerHTML = ''; list.style.display = 'none' };
  const google_ = () => picker && picker.engine === 'google';
  input.addEventListener('input', () => {
    clearTimeout(t); const q = input.value.trim();
    if (q.length < 3) return hide();
    t = setTimeout(async () => {
      const my = ++seq;
      let res, byGoogle = google_();
      try { res = byGoogle ? await gSearch(q, picker.near) : await slSearch(q) }
      catch (e) {
        if (!byGoogle) { list.innerHTML = `<div class="tiny" style="padding:10px;color:var(--bad)">${esc(e.message)}</div>`; list.style.display = 'block'; return }
        try { byGoogle = false; res = await slSearch(q) } catch (e2) { list.innerHTML = `<div class="tiny" style="padding:10px;color:var(--bad)">${esc(e2.message)}</div>`; list.style.display = 'block'; return }
      }
      if (my !== seq) return; // a newer search is on its way
      list.innerHTML = res.length ? res.map((x, i) => `<button type="button" data-i="${i}">${esc(x.name)}</button>`).join('') + (byGoogle ? '<div class="tiny muted" style="padding:6px 10px;text-align:right">Results by Google</div>' : '')
        : '<div class="tiny muted" style="padding:10px">No match in Sri Lanka. Try a nearby town, or tap the map to drop a pin.</div>';
      list.style.display = 'block';
      list.querySelectorAll('button').forEach(b => b.onclick = async () => {
        let x = res[+b.dataset.i]; input.value = x.name; hide();
        if (x.pred) { try { x = await gResolve(x) } catch (e) { return toast('Could not open that place. Tap the map to drop a pin instead.') } }
        onPick(x);
      });
    }, byDelay(picker));
  });
  document.addEventListener('click', e => { if (!list.contains(e.target) && e.target !== input) hide() });
}
const byDelay = picker => picker && picker.engine === 'google' ? 300 : 450;

/* ---------- Pickup picker: one small interface over Google Maps or OpenStreetMap ---------- */
let gLoading = null;
const gFailHooks = [];
/** Load the Google Maps script once. Rejects if there is no key or it does not load in time. */
function loadGoogle() {
  const key = window.APP_CONFIG && APP_CONFIG.mapsKey;
  if (!key) return Promise.reject(new Error('No Google key'));
  if (window.google && google.maps && google.maps.places) return Promise.resolve();
  if (!gLoading) gLoading = new Promise((ok, fail) => {
    window.__slGoogleReady = () => ok();
    // Google calls this when the key is wrong, not allowed on this site, or billing is off.
    window.gm_authFailure = () => { gLoading = Promise.reject(new Error('Google key refused')); gLoading.catch(() => {}); gFailHooks.splice(0).forEach(f => f()) };
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&libraries=places&language=en&region=LK&loading=async&callback=__slGoogleReady`;
    s.async = true; s.onerror = () => fail(new Error('Google Maps did not load'));
    document.head.appendChild(s);
    setTimeout(() => fail(new Error('Google Maps took too long')), 8000);
  });
  return gLoading;
}

function osmEngine(el, st, P) {
  const map = slMap(el, { center: st.center, zoom: st.zoom });
  let ring = null, base = null, pin = null;
  map.on('click', e => P._tap(e.latlng.lat, e.latlng.lng));
  return {
    ring() { if (ring) ring.remove(); const r = st.ring; ring = L.circle(r.at, { radius: r.km * 1000, color: r.color, weight: 2, fillColor: r.color, fillOpacity: r.fill }).addTo(map) },
    base() { if (base) base.remove(); const b = st.base; base = L.circleMarker(b.at, { radius: 7, color: b.stroke, weight: 2, fillColor: b.fill, fillOpacity: 1 }).addTo(map).bindTooltip(b.label, b.always ? { permanent: true, direction: 'top', offset: [0, -6] } : {}) },
    pin() {
      const [lat, lng] = st.pin;
      if (!pin) { pin = L.marker([lat, lng], { draggable: true }).addTo(map); pin.on('dragend', () => { const q = pin.getLatLng(); P._tap(q.lat, q.lng) }) } else pin.setLatLng([lat, lng]);
    },
    view(lat, lng, z) { map.setView([lat, lng], z) },
    fit(pad) { if (ring) map.fitBounds(ring.getBounds().pad(pad)) },
    zoom: () => map.getZoom(),
    resize: () => map.invalidateSize(),
    destroy: () => map.remove(),
  };
}

function googleEngine(el, st, P) {
  const g = google.maps, at = a => ({ lat: a[0], lng: a[1] });
  const map = new g.Map(el, {
    center: at(st.center || SL.center), zoom: st.center ? st.zoom : 8, minZoom: 7,
    gestureHandling: 'cooperative', clickableIcons: false, mapTypeControl: false, streetViewControl: false, fullscreenControl: false,
    restriction: { latLngBounds: { south: SL.bounds[0][0] - 0.3, west: SL.bounds[0][1] - 0.3, north: SL.bounds[1][0] + 0.3, east: SL.bounds[1][1] + 0.3 }, strictBounds: false },
  });
  map.addListener('click', e => P._tap(e.latLng.lat(), e.latLng.lng()));
  let ring = null, base = null, pin = null;
  return {
    ring() { if (ring) ring.setMap(null); const r = st.ring; ring = new g.Circle({ map, center: at(r.at), radius: r.km * 1000, strokeColor: r.color, strokeWeight: 2, fillColor: r.color, fillOpacity: r.fill, clickable: false }) },
    base() { if (base) base.setMap(null); const b = st.base; base = new g.Marker({ map, position: at(b.at), title: b.label, clickable: false, zIndex: 1, icon: { path: g.SymbolPath.CIRCLE, scale: 7, fillColor: b.fill, fillOpacity: 1, strokeColor: b.stroke, strokeWeight: 2 } }) },
    pin() {
      const pos = at(st.pin);
      if (!pin) { pin = new g.Marker({ map, position: pos, draggable: true, zIndex: 2 }); pin.addListener('dragend', e => P._tap(e.latLng.lat(), e.latLng.lng())) } else pin.setPosition(pos);
    },
    view(lat, lng, z) { map.setCenter({ lat, lng }); map.setZoom(z) },
    fit() { if (ring) map.fitBounds(ring.getBounds(), 16) },
    zoom: () => map.getZoom() || 12,
    resize() {},  // Google resizes by itself
    destroy() { g.event.clearInstanceListeners(map); el.innerHTML = '' },
  };
}

/**
 * The map where a guest marks their pickup point. Same calls whichever map runs underneath:
 *   const m = slPicker(el, { center, zoom });  m.ring([lat,lng], km, {color, fill});  m.base([lat,lng], 'Our base', {...});
 *   m.onTap((lat,lng) => ...)  (map tap or pin drag);  m.pin(lat,lng);  m.view(lat,lng,zoom);  m.fit(pad);  m.zoom();  m.resize()
 * Uses Google when a key is set; if Google is refused or does not load, it quietly switches to OpenStreetMap.
 */
function slPicker(el, { center, zoom = 12 } = {}) {
  el = typeof el === 'string' ? document.getElementById(el) : el;
  const st = { center, zoom, ring: null, base: null, pin: null, view: null, fit: null };
  let eng = null, tap = () => {};
  const P = {
    engine: 'none', near: center || null,
    _tap: (lat, lng) => tap(lat, lng),
    onTap(f) { tap = f; return P },
    ring(at, km, o = {}) { st.ring = { at, km, color: o.color || '#5b6b3a', fill: o.fill != null ? o.fill : 0.07 }; P.near = at; eng && eng.ring(); return P },
    base(at, label, o = {}) { st.base = { at, label, stroke: o.stroke || '#c0682a', fill: o.fill || '#c0682a', always: !!o.always }; eng && eng.base(); return P },
    pin(lat, lng) { st.pin = [lat, lng]; eng && eng.pin(); return P },
    view(lat, lng, z) { st.view = [lat, lng, z]; st.fit = null; eng && eng.view(lat, lng, z); return P },
    fit(pad = 0.2) { st.fit = pad; st.view = null; eng && eng.fit(pad); return P },
    zoom: () => eng ? eng.zoom() : (st.view ? st.view[2] : st.zoom),
    resize() { eng && eng.resize(); return P },
  };
  const start = make => {
    if (eng) { try { eng.destroy() } catch (e) { /* already gone */ } }
    el.innerHTML = '';
    eng = make(el, st, P);
    if (st.ring) eng.ring(); if (st.base) eng.base(); if (st.pin) eng.pin();
    if (st.view) eng.view(...st.view); else if (st.fit != null) eng.fit(st.fit);
    setTimeout(() => eng && eng.resize(), 150);
  };
  const free = () => { if (typeof L === 'undefined') { el.innerHTML = '<p class="small muted" style="padding:12px">Map unavailable. Type your hotel name instead.</p>'; P.engine = 'none'; return } P.engine = 'osm'; start(osmEngine) };
  if (window.APP_CONFIG && APP_CONFIG.mapsKey) {
    el.innerHTML = '<p class="small muted" style="padding:12px">Loading map...</p>';
    gFailHooks.push(() => { if (P.engine === 'google') free() });
    loadGoogle().then(() => { P.engine = 'google'; start(googleEngine) }).catch(free);
  } else free();
  return P;
}
/** Straight-line distance in km (the server checks it again). */
function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371, r = x => x * Math.PI / 180, dLat = r(lat2 - lat1), dLng = r(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
