adminShell({ active: 'packages.html', title: 'Packages', actions: `<button class="btn sm primary" id="addPk">+ <span class="hide-sm">Add a </span>package</button>` });
let PKD = null, pk = [], px = {}, saved = '';
const key = (p, l, s) => `${p}|${l}|${s}`;
const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const snap = () => JSON.stringify([pk.map(p => [p.id, p.name, p.tagline, p.badge, p.items, p.active, p.base]), Object.entries(px).filter(([, v]) => v).sort()]);
const dirty = () => snap() !== saved;
function status() { const d = dirty(); $('#st').className = 'st' + (d ? ' dirty' : ''); $('#st').textContent = d ? 'Unsaved changes' : 'All saved'; $('#save').disabled = !d; $('#undo').disabled = !d }
const idOf = (p, i) => p.id || 'package-' + i;

function draw() {
  const sessionIds = []; PKD.parks.forEach(l => l.sessions.forEach(s => { if (!sessionIds.find(x => x.id === s.id)) sessionIds.push({ id: s.id, name: s.short || s.name }) }));
  $('#pane').innerHTML = `<div class="pkcards">${pk.map((p, i) => `<div class="card pkc ${p.active ? '' : 'off'}" data-i="${i}">
    <div class="top"><b style="font-size:16px">${esc(p.name || 'New package')}</b><span class="tags">${p.base ? '<span class="tag info" title="Where no price is typed, the park\'s normal seat price is used">Normal seat price</span>' : ''}</span></div>
    <div class="g2f"><div class="field"><label>Name</label><input class="inp" data-f="name" value="${esc(p.name)}" maxlength="40"></div><div class="field"><label>Badge (optional)</label><input class="inp" data-f="badge" value="${esc(p.badge)}" maxlength="30" placeholder="Most popular"></div></div>
    <div class="field"><label>Short line</label><input class="inp" data-f="tagline" value="${esc(p.tagline)}" maxlength="120"></div>
    <div class="field"><label>What is included (one per line)</label><textarea class="inp" data-f="items" placeholder="One item per line">${esc((p.items || []).join('\n'))}</textarea></div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><label class="small" style="display:flex;align-items:center;gap:8px"><input type="checkbox" data-f="active" ${p.active ? 'checked' : ''}> Show on the website</label>${p.base ? '' : `<button class="btn sm danger" data-del="${i}">Delete</button>`}</div></div>`).join('')}</div>
  <h3 style="margin:22px 0 4px">Prices per seat (LKR)</h3><p class="small muted" style="margin:0 0 6px">One table per package. Rows are sessions, columns are parks.</p>
  ${pk.map((p, i) => `<div class="mx"><h4>${esc(p.name || 'New package')} ${p.base ? '<span class="tiny muted">(empty box = the park\'s normal seat price)</span>' : '<span class="tiny muted">(empty box = not offered)</span>'}</h4><div class="mxw"><table class="mxt"><thead><tr><th>Session</th>${PKD.parks.map(l => `<th>${esc(l.name.replace(/ National Park$/, ''))}${l.active ? '' : ' (off)'}</th>`).join('')}</tr></thead><tbody>${sessionIds.map(s => `<tr><td><b>${esc(s.name)}</b></td>${PKD.parks.map(l => { const ses = l.sessions.find(x => x.id === s.id); const id = idOf(p, i); return ses ? `<td><input class="inp" type="number" inputmode="numeric" min="0" step="500" data-px="${esc(key(id, l.id, s.id))}" value="${px[key(id, l.id, s.id)] || ''}" placeholder="${p.base ? ses.seat : ''}"></td>` : '<td><span class="na">not open</span></td>' }).join('')}</tr>`).join('')}</tbody></table></div></div>`).join('')}`;
  $$('.pkc [data-f]').forEach(el => { const i = +el.closest('.pkc').dataset.i, f = el.dataset.f; el.oninput = el.onchange = () => {
    if (f === 'items') pk[i].items = el.value.split('\n'); else if (f === 'active') pk[i].active = el.checked; else pk[i][f] = el.value;
    status() } });
  $$('[data-px]').forEach(el => el.oninput = () => { const v = el.value.trim(); if (v) px[el.dataset.px] = v; else delete px[el.dataset.px]; status() });
  $$('[data-del]').forEach(b => b.onclick = () => { const p = pk[+b.dataset.del]; if (!confirm(`Delete the ${p.name || 'new'} package and its prices?`)) return; pk.splice(+b.dataset.del, 1); draw(); status() });
  status();
}
async function load() {
  PKD = await GET('/api/admin/packages');
  pk = PKD.packages.map(p => ({ ...p, items: [...p.items], fixedId: true })); px = {}; PKD.prices.forEach(r => { px[key(r.package, r.loc, r.ses)] = String(r.price) });
  saved = snap(); draw();
}
$('#addPk').onclick = () => { pk.push({ id: 'new-' + Date.now(), tmp: true, name: '', tagline: '', badge: '', items: [], base: false, active: true }); draw(); status(); const c = $$('.pkc'); const last = c[c.length - 1]; if (last) { last.scrollIntoView({ behavior: 'smooth', block: 'center' }); last.querySelector('[data-f=name]').focus() } };
$('#undo').onclick = () => load();
$('#save').onclick = e => busy(e.target, async () => {
  const names = pk.map(p => p.name.trim()); if (names.some(n => !n)) { toast('Give every package a name.'); return }
  const used = new Set(pk.filter(p => !p.tmp).map(p => p.id)), idMap = {};
  pk.forEach((p, i) => { if (p.tmp) { let id = slug(p.name) || 'package', n = 2; while (used.has(id)) id = slug(p.name) + '-' + n++; used.add(id); idMap[idOf(p, i)] = id } else idMap[idOf(p, i)] = p.id });
  const packages = pk.map((p, i) => ({ id: idMap[idOf(p, i)], name: p.name.trim(), tagline: p.tagline, badge: p.badge, items: p.items.map(x => x.trim()).filter(Boolean), base: p.base, active: p.active }));
  const prices = Object.entries(px).filter(([, v]) => +v > 0).map(([k, v]) => { const [package_, loc, ses] = k.split('|'); return { package: idMap[package_] || package_, loc, ses, price: +v } });
  await PUT('/api/admin/packages', { packages, prices }); toast('Packages saved · live on the website'); await load();
});
addEventListener('beforeunload', e => { if (PKD && dirty()) { e.preventDefault(); e.returnValue = '' } });
load().catch(toastErr);
