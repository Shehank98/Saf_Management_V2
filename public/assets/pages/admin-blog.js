adminShell({ active: 'blog.html', title: 'Blog', actions: `<button class="btn sm primary" id="newPost">+ <span class="hide-sm">New </span>post</button>` });
let editing = null, dirty = false, tmr = 0;
const dt = d => d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const slugify = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
async function upload(file) { const fd = new FormData(); fd.append('file', file); const r = await fetch('/api/admin/blog-image', { method: 'POST', body: fd, credentials: 'same-origin' }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Upload failed'); return j }

/* ---------- list ---------- */
async function list() {
  editing = null; dirty = false; $('#newPost').hidden = false;
  let d; try { d = await GET('/api/admin/blog') } catch (e) { return toastErr(e) }
  $('#pane').innerHTML = `<div class="note" style="margin-bottom:14px">Posts are shown at <b>/blog/</b> and on the home page (the 3 newest). Each post gets its own address and Google page. Drafts are only visible here.</div>
  <div class="panel"><div class="tblw"><table class="t"><thead><tr><th></th><th>Post</th><th>Category</th><th>Status</th><th>Date</th><th></th></tr></thead><tbody>${d.posts.map(p => `<tr><td>${p.cover ? `<img class="pcover" src="${p.cover}" alt="">` : '<span class="pcover"></span>'}</td><td><b>${esc(p.title)}</b><div class="tiny muted">/blog/${esc(p.slug)}/</div></td><td>${esc(p.category) || '–'}</td><td>${p.published ? '<span class="tag ok">Published</span>' : '<span class="tag">Draft</span>'}</td><td>${dt(p.publishedAt || p.updatedAt)}</td><td style="white-space:nowrap"><button class="btn sm" data-e="${p.id}">Edit</button> ${p.published ? `<a class="btn sm" href="/blog/${esc(p.slug)}/" target="_blank" rel="noopener">View ↗</a>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">No posts yet. Write your first one: wildlife guides, best times to visit, what to bring.</td></tr>'}</tbody></table></div></div>`;
  $$('[data-e]').forEach(b => b.onclick = () => edit(+b.dataset.e));
}

/* ---------- editor ---------- */
const EMPTY = { id: null, title: '', slug: '', excerpt: '', body: '', category: '', coverId: null, cover: null, seoTitle: '', seoDesc: '', author: '', published: false, publishedAt: null };
async function edit(id) {
  try { editing = id ? await GET('/api/admin/blog/' + id) : { ...EMPTY } } catch (e) { return toastErr(e) }
  $('#newPost').hidden = true; dirty = false; drawEditor();
}
function drawEditor() {
  const p = editing, isNew = !p.id, autoSlug = isNew || !p.slug;
  $('#pane').innerHTML = `<div class="edbar"><button class="btn" id="back">← All posts</button><b style="font-size:17px">${isNew ? 'New post' : 'Edit post'}</b><span class="sp"></span><button class="btn pvsw" id="pvsw">👁 Preview</button>${isNew ? '' : '<button class="btn danger" id="del">Delete</button>'}<button class="btn" id="draft">Save as draft</button><button class="btn primary" id="pub">${p.published ? 'Save & keep published' : 'Publish'}</button></div>
  <div class="ed" id="ed"><div class="formcol">
    <div class="field"><label for="title">Title</label><input class="inp" id="title" maxlength="140" value="${esc(p.title)}" placeholder="Best time to see leopards in Yala"></div>
    <div class="g2f"><div class="field"><label for="slug">Web address</label><input class="inp" id="slug" maxlength="80" value="${esc(p.slug)}" placeholder="auto from the title"><div class="help">/blog/<b id="slugv">${esc(p.slug || '…')}</b>/</div></div>
    <div class="field"><label for="cat">Category</label><input class="inp" id="cat" maxlength="40" value="${esc(p.category)}" placeholder="Wildlife guide"></div></div>
    <div class="field"><label>Cover picture</label><div class="cvbox">${p.cover ? `<img id="cvimg" src="${p.cover}" alt="">` : '<span class="small muted" id="cvimg">No picture yet</span>'}<label class="btn sm primary" style="cursor:pointer">${p.cover ? 'Change' : 'Upload'}<input type="file" id="cvfile" accept="image/jpeg,image/png,image/webp" hidden></label>${p.cover ? '<button class="btn sm" id="cvrm" type="button">Remove</button>' : ''}</div><div class="help">A wide photo works best (JPG, PNG or WebP, up to 6 MB).</div></div>
    <div class="field"><label for="excerpt">Short summary (shown on cards, up to 300 letters)</label><textarea class="inp" id="excerpt" rows="2" maxlength="300">${esc(p.excerpt)}</textarea></div>
    <div class="field"><label for="body">Article</label>
      <div class="tools"><button type="button" class="btn" data-t="h2">Heading</button><button type="button" class="btn" data-t="h3">Sub-heading</button><button type="button" class="btn" data-t="b"><b>B</b></button><button type="button" class="btn" data-t="i"><i>I</i></button><button type="button" class="btn" data-t="ul">• List</button><button type="button" class="btn" data-t="q">Quote</button><button type="button" class="btn" data-t="a">Link</button><label class="btn" style="cursor:pointer">🖼 Picture<input type="file" id="imgfile" accept="image/jpeg,image/png,image/webp" hidden></label></div>
      <textarea class="inp" id="body" placeholder="Write here. Leave a blank line between paragraphs.">${esc(p.body)}</textarea>
      <div class="help">Blank line = new paragraph · <code>## Heading</code> · <code>- item</code> for a list · <code>**bold**</code> · <code>[link text](https://…)</code></div></div>
    <div class="sec-t">For Google (optional)</div>
    <div class="field"><label for="seot">Google title (up to 70 letters)</label><input class="inp" id="seot" maxlength="70" value="${esc(p.seoTitle)}" placeholder="Uses the post title if empty"></div>
    <div class="field"><label for="seod">Google description (up to 170 letters)</label><input class="inp" id="seod" maxlength="170" value="${esc(p.seoDesc)}" placeholder="Uses the summary if empty"></div>
    <div class="g2f"><div class="field"><label for="author">Written by</label><input class="inp" id="author" maxlength="60" value="${esc(p.author)}" placeholder="Our safari team"></div>
    <div class="field"><label for="pdate">Publish date</label><input class="inp" id="pdate" type="date" value="${p.publishedAt ? new Date(p.publishedAt).toISOString().slice(0, 10) : ''}"><div class="help">Empty = today. A future date publishes it then.</div></div></div>
  </div><div class="pvcol"><div class="pvbox"><div class="tiny muted" style="margin-bottom:6px">LIVE PREVIEW</div><h1 id="pvt"></h1><div class="tiny muted" id="pvm"></div><img class="cv" id="pvc" alt="" hidden><div class="prose" id="pvb"></div></div></div></div>`;
  const get = () => ({ title: $('#title').value, slug: $('#slug').value, category: $('#cat').value, excerpt: $('#excerpt').value, body: $('#body').value, seoTitle: $('#seot').value, seoDesc: $('#seod').value, author: $('#author').value, publishedAt: $('#pdate').value || null, coverId: editing.coverId });
  const preview = () => { const v = get(); $('#pvt').textContent = v.title || 'Your title'; $('#pvm').textContent = [v.category, v.author].filter(Boolean).join(' · '); const c = $('#pvc'); c.hidden = !editing.cover; if (editing.cover) c.src = editing.cover; clearTimeout(tmr); tmr = setTimeout(async () => { try { $('#pvb').innerHTML = (await POST('/api/admin/blog-preview', { body: v.body })).html } catch (e) { } }, 250) };
  $$('#ed input:not([type=file]),#ed textarea').forEach(i => i.addEventListener('input', () => { dirty = true; if (i.id === 'title' && autoSlug && !$('#slug').dataset.touched) { $('#slug').value = slugify($('#title').value) } if (i.id === 'slug') $('#slug').dataset.touched = 1; $('#slugv').textContent = slugify($('#slug').value) || '…'; preview() }));
  const save = async (publish, btn) => {
    const v = get(); v.published = publish; const call = editing.id ? PUT('/api/admin/blog/' + editing.id, v) : POST('/api/admin/blog', v);
    btn.disabled = true;
    try { const r = await call; toast(publish ? 'Saved · the post is live' : 'Saved as draft'); dirty = false; editing = await GET('/api/admin/blog/' + ((r && r.id) || editing.id)); drawEditor() } catch (e) { toastErr(e); btn.disabled = false }
  };
  $('#pub').onclick = e => save(true, e.target); $('#draft').onclick = e => save(false, e.target);
  $('#back').onclick = () => { if (dirty && !confirm('Leave without saving your changes?')) return; list() };
  const del = $('#del'); if (del) del.onclick = async e => { if (!confirm('Delete this post for good?')) return; if (await act(() => DEL('/api/admin/blog/' + editing.id), 'Post deleted', e.target)) list() };
  $('#pvsw').onclick = () => { const o = $('#ed').classList.toggle('pv'); $('#pvsw').textContent = o ? '✏️ Edit' : '👁 Preview'; preview() };
  $('#cvfile').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const r = await upload(f); editing = { ...editing, ...get(), coverId: r.id, cover: r.url }; dirty = true; drawEditor() } catch (x) { toastErr(x) } };
  const rm = $('#cvrm'); if (rm) rm.onclick = () => { editing = { ...editing, ...get(), coverId: null, cover: null }; dirty = true; drawEditor() };
  const ta = $('#body');
  const wrap = (a, b = a, ph = 'text') => { const s = ta.selectionStart, e = ta.selectionEnd, sel = ta.value.slice(s, e) || ph; ta.setRangeText(a + sel + b, s, e, 'select'); ta.focus(); dirty = true; preview() };
  const line = pre => { const s = ta.selectionStart, from = ta.value.lastIndexOf('\n', s - 1) + 1; ta.setRangeText(pre, from, from, 'end'); ta.focus(); dirty = true; preview() };
  $$('.tools [data-t]').forEach(b => b.onclick = () => ({ h2: () => line('\n\n## '), h3: () => line('\n\n### '), b: () => wrap('**'), i: () => wrap('*'), ul: () => line('\n\n- '), q: () => line('\n\n> '), a: () => wrap('[', '](https://)', 'link text') })[b.dataset.t]());
  $('#imgfile').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const r = await upload(f); const cap = prompt('Picture caption (optional):') || ''; const s = ta.selectionStart; ta.setRangeText(`\n\n![${cap.replace(/[\]\n]/g, ' ')}](${r.url})\n\n`, s, s, 'end'); dirty = true; preview() } catch (x) { toastErr(x) } e.target.value = '' };
  preview();
}
$('#newPost').onclick = () => edit(null);
addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = '' } });
list();
