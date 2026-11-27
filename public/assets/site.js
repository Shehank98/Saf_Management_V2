/* Menu for the public pages: mobile menu button and the Parks drop-down. */
(function () {
  const menu = document.getElementById('sxMenu'), links = document.getElementById('sxLinks'), dd = document.getElementById('sxDd');
  if (menu && links) menu.addEventListener('click', () => { const o = links.classList.toggle('open'); menu.setAttribute('aria-expanded', o) });
  if (dd) {
    const box = dd.parentNode, set = o => { box.classList.toggle('open', o); dd.setAttribute('aria-expanded', o) };
    dd.addEventListener('click', e => { e.stopPropagation(); set(!box.classList.contains('open')) });
    document.addEventListener('click', e => { if (!box.contains(e.target)) set(false) });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') set(false) });
    if (matchMedia('(hover:hover) and (min-width:901px)').matches) { box.addEventListener('mouseenter', () => set(true)); box.addEventListener('mouseleave', () => set(false)) }
  }
})();
