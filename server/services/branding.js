/* Logo, favicon and home-page background picture. The pictures live in the database (site_images);
   Settings → Branding says which ones are in use and whether the home banner is animated or a still picture. */
const { query } = require('../db');
const settings = require('../lib/settings');
const U = require('../lib/util');

const KINDS = { logo: { key: 'logoId', max: 2 * 1024 * 1024, svg: true }, favicon: { key: 'faviconId', max: 1024 * 1024, svg: false }, hero: { key: 'heroImageId', max: 6 * 1024 * 1024, svg: false } };
const MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);

/** What guest pages need to know: picture links (with a version so a new upload shows at once) and the banner mode. */
function forClient(conf) {
  const b = conf.branding || {}, url = (path, id) => (id ? `${path}?v=${id}` : null);
  return { logo: url('/brand/logo', b.logoId), favicon: url('/brand/favicon.png', b.faviconId || b.logoId), heroMode: b.heroMode === 'image' && b.heroImageId ? 'image' : 'animation', heroImage: url('/brand/hero', b.heroImageId), heroOverlay: b.heroOverlay != null ? +b.heroOverlay : 0.4 };
}

async function adminView() {
  const conf = await settings.load(), b = conf.branding || {};
  return { ...forClient(conf), settings: { heroMode: b.heroMode === 'image' ? 'image' : 'animation', heroOverlay: b.heroOverlay != null ? +b.heroOverlay : 0.4 }, has: { logo: !!b.logoId, favicon: !!b.faviconId, hero: !!b.heroImageId } };
}

async function upload(kind, file) {
  const k = KINDS[kind]; if (!k) throw U.notFound('Unknown picture');
  if (!file) throw U.bad('Choose a picture.');
  const mime = file.mimetype;
  if (!(MIME.has(mime) || (k.svg && mime === 'image/svg+xml'))) throw U.bad(k.svg ? 'Use a PNG, JPG, WebP or SVG picture.' : 'Use a PNG, JPG or WebP picture.');
  if (file.size > k.max) throw U.bad(`That picture is too large (the limit is ${Math.round(k.max / 1048576)} MB).`);
  const id = (await query(`INSERT INTO site_images(kind, mime, data) VALUES($1,$2,$3) RETURNING id`, [kind, mime, file.buffer])).rows[0].id;
  const cur = (await settings.load()).branding || {};
  await settings.set('branding', { ...cur, [k.key]: id });
  await query(`DELETE FROM site_images WHERE kind=$1 AND id<>$2`, [kind, id]);   // keep only the current one
  return id;
}

async function removeKind(kind) {
  const k = KINDS[kind]; if (!k) throw U.notFound('Unknown picture');
  const cur = (await settings.load()).branding || {};
  await settings.set('branding', { ...cur, [k.key]: null, ...(kind === 'hero' ? { heroMode: 'animation' } : {}) });
  await query(`DELETE FROM site_images WHERE kind=$1`, [kind]);
}

async function saveOptions(b) {
  const cur = (await settings.load()).branding || {};
  const mode = b.heroMode === 'image' ? 'image' : 'animation';
  if (mode === 'image' && !cur.heroImageId) throw U.bad('Upload a background picture first.');
  const overlay = Math.min(0.85, Math.max(0, Number.isFinite(+b.heroOverlay) ? +b.heroOverlay : 0.4));
  await settings.set('branding', { ...cur, heroMode: mode, heroOverlay: overlay });
}

/** The picture to send for /brand/logo etc, or null (the route then falls back to the built-in icon). */
async function image(kind) {
  const b = (await settings.load()).branding || {};
  const id = kind === 'favicon' ? (b.faviconId || b.logoId) : kind === 'logo' ? b.logoId : b.heroImageId;
  if (!id) return null;
  return (await query('SELECT mime, data FROM site_images WHERE id=$1', [id])).rows[0] || null;
}

module.exports = { forClient, adminView, upload, removeKind, saveOptions, image, KINDS };
