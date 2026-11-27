/* Blog: posts the office writes in Admin → Blog, shown at /blog/ and /blog/{post}/. */
const { query } = require('../db');
const U = require('../lib/util');

const esc = U.esc;
const slugify = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);

/** Plain-text writing with a few simple marks, turned into safe HTML:
 *  blank line = new paragraph · ## heading · ### smaller heading · - list item · > quote · **bold** · *italic* · [text](link) · ![caption](/media/12) */
function render(text) {
  const inline = t => esc(t)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+|\/[^\s)]*)\)/g, (m, a, h) => `<a href="${h}"${/^https?:/.test(h) ? ' target="_blank" rel="noopener"' : ''}>${a}</a>`);
  const blocks = String(text || '').replace(/\r\n?/g, '\n').split(/\n{2,}/), out = [];
  for (const raw of blocks) {
    const b = raw.trim(); if (!b) continue;
    const img = b.match(/^!\[([^\]]*)\]\((\/(?:media|gallery)\/\d+)\)$/);
    if (img) out.push(`<figure><img src="${esc(img[2])}" alt="${esc(img[1])}" loading="lazy">${img[1] ? `<figcaption>${esc(img[1])}</figcaption>` : ''}</figure>`);
    else if (/^### /.test(b)) out.push(`<h3>${inline(b.slice(4))}</h3>`);
    else if (/^## /.test(b)) out.push(`<h2>${inline(b.slice(3))}</h2>`);
    else if (b.split('\n').every(l => /^- /.test(l))) out.push(`<ul>${b.split('\n').map(l => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`);
    else if (b.split('\n').every(l => /^> ?/.test(l))) out.push(`<blockquote>${inline(b.split('\n').map(l => l.replace(/^> ?/, '')).join(' '))}</blockquote>`);
    else out.push(`<p>${b.split('\n').map(inline).join('<br>')}</p>`);
  }
  return out.join('\n');
}

const row = r => ({ id: r.id, slug: r.slug, title: r.title, excerpt: r.excerpt, category: r.category, cover: r.cover_id ? `/media/${r.cover_id}` : null, publishedAt: r.published_at, updatedAt: r.updated_at, author: r.author });

async function listPublic({ limit = 50, offset = 0 } = {}) {
  return (await query(`SELECT * FROM blog_posts WHERE published AND published_at <= now() ORDER BY published_at DESC, id DESC LIMIT $1 OFFSET $2`, [limit, offset])).rows.map(row);
}
async function getPublic(slug) {
  const r = (await query(`SELECT * FROM blog_posts WHERE slug=$1 AND published AND published_at <= now()`, [String(slug)])).rows[0];
  return r ? { ...row(r), body: r.body, html: render(r.body), seoTitle: r.seo_title, seoDesc: r.seo_desc } : null;
}

/* ---- admin ---- */
const adminList = async () => (await query(`SELECT id, slug, title, category, published, published_at, updated_at, cover_id FROM blog_posts ORDER BY COALESCE(published_at, created_at) DESC, id DESC`)).rows
  .map(r => ({ id: r.id, slug: r.slug, title: r.title, category: r.category, published: r.published, publishedAt: r.published_at, updatedAt: r.updated_at, cover: r.cover_id ? `/media/${r.cover_id}` : null }));
async function adminGet(id) {
  const r = (await query('SELECT * FROM blog_posts WHERE id=$1', [+id])).rows[0]; if (!r) throw U.notFound('Post not found');
  return { id: r.id, slug: r.slug, title: r.title, excerpt: r.excerpt, body: r.body, category: r.category, coverId: r.cover_id, cover: r.cover_id ? `/media/${r.cover_id}` : null, seoTitle: r.seo_title, seoDesc: r.seo_desc, author: r.author, published: r.published, publishedAt: r.published_at };
}
async function save(id, b, actor) {
  const title = String(b.title || '').trim().slice(0, 140); if (title.length < 3) throw U.bad('Give the post a title.');
  let slug = slugify(b.slug || title); if (!slug) throw U.bad('The web address needs letters or numbers.');
  const taken = (await query('SELECT id FROM blog_posts WHERE slug=$1 AND id IS DISTINCT FROM $2', [slug, id ? +id : null])).rowCount; if (taken) throw U.conflict('Another post already uses that web address. Change it a little.');
  if (['blog', 'page'].includes(slug)) throw U.bad('Please choose another web address.');
  const v = [title, slug, String(b.excerpt || '').trim().slice(0, 300), String(b.body || '').slice(0, 60000), String(b.category || '').trim().slice(0, 40), b.coverId ? +b.coverId : null, String(b.seoTitle || '').trim().slice(0, 70), String(b.seoDesc || '').trim().slice(0, 170), String(b.author || actor || '').trim().slice(0, 60), !!b.published];
  if (id) {
    const r = await query(`UPDATE blog_posts SET title=$2, slug=$3, excerpt=$4, body=$5, category=$6, cover_id=$7, seo_title=$8, seo_desc=$9, author=$10,
      published=$11, published_at=CASE WHEN $11 AND published_at IS NULL THEN COALESCE($12::timestamptz, now()) WHEN $11 THEN COALESCE($12::timestamptz, published_at) ELSE published_at END, updated_at=now() WHERE id=$1 RETURNING id`, [+id, ...v, b.publishedAt || null]);
    if (!r.rowCount) throw U.notFound('Post not found'); return +id;
  }
  const r = await query(`INSERT INTO blog_posts(title, slug, excerpt, body, category, cover_id, seo_title, seo_desc, author, published, published_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,CASE WHEN $10 THEN COALESCE($11::timestamptz, now()) END) RETURNING id`, [...v, b.publishedAt || null]);
  return r.rows[0].id;
}
const remove = id => query('DELETE FROM blog_posts WHERE id=$1', [+id]);

async function addImage(file) {
  if (!file) throw U.bad('Choose a picture.');
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) throw U.bad('Use a JPG, PNG or WebP picture.');
  if (file.size > 6 * 1024 * 1024) throw U.bad('Pictures must be under 6 MB.');
  const r = await query(`INSERT INTO site_images(kind, mime, data) VALUES('blog',$1,$2) RETURNING id`, [file.mimetype, file.buffer]);
  return { id: r.rows[0].id, url: `/media/${r.rows[0].id}` };
}
async function image(id) { return (await query(`SELECT mime, data FROM site_images WHERE id=$1 AND kind='blog'`, [+id])).rows[0] || null; }

module.exports = { render, slugify, listPublic, getPublic, adminList, adminGet, save, remove, addImage, image };
