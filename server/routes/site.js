/* Public website pages that are built on the server: one page per park, packages, how it works, about us and the blog. */
const express = require('express');
const U = require('../lib/util');
const settings = require('../lib/settings');
const site = require('../lib/site');
const seo = require('../lib/seo');
const packages = require('../services/packages');
const blog = require('../services/blog');

const r = express.Router();
const html = (res, s) => res.set('Cache-Control', 'no-cache').type('html').send(s);
const ver = req => req.app.locals.build;
const withSlash = (req, res) => { if (req.path.length > 1 && !req.path.endsWith('/')) { res.redirect(301, req.path + '/' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '')); return true; } return false; };

r.get('/:park-shared-safari', U.wrap(async (req, res, next) => {
  const conf = await settings.load(), l = seo.openParks(conf).find(x => x.id === String(req.params.park).toLowerCase());
  if (!l) return next();
  if (withSlash(req, res)) return;
  html(res, site.parkPage(conf, l, await packages.load(), ver(req)));
}));
r.get('/safari-packages', U.wrap(async (req, res) => { if (withSlash(req, res)) return; const conf = await settings.load(); html(res, site.packagesPage(conf, await packages.load(), ver(req))); }));
r.get('/how-shared-safaris-work', U.wrap(async (req, res) => { if (withSlash(req, res)) return; html(res, site.howPage(await settings.load(), ver(req))); }));
r.get('/about-us', U.wrap(async (req, res) => { if (withSlash(req, res)) return; html(res, site.aboutPage(await settings.load(), ver(req))); }));
r.get('/blog', U.wrap(async (req, res) => { if (withSlash(req, res)) return; html(res, site.blogListPage(await settings.load(), await blog.listPublic({ limit: 60 }), ver(req))); }));
r.get('/blog/:slug', U.wrap(async (req, res, next) => {
  const post = await blog.getPublic(req.params.slug); if (!post) return next();
  if (withSlash(req, res)) return;
  const related = (await blog.listPublic({ limit: 4 })).filter(p => p.slug !== post.slug).slice(0, 3);
  html(res, site.blogPostPage(await settings.load(), post, related, ver(req)));
}));
r.get('/media/:id', U.wrap(async (req, res) => {
  const img = await blog.image(req.params.id); if (!img) return res.status(404).end();
  res.set({ 'Content-Type': img.mime, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' }).send(img.data);
}));
r.get('/parks/:id', (req, res) => res.redirect(301, `/${encodeURIComponent(String(req.params.id).toLowerCase())}-shared-safari/`));

module.exports = r;
