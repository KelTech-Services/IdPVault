// One navigation tree for all widths. A closed drawer must not take focus.
(() => {
  const byId = id => document.getElementById(id);
  const open = byId('navOpen'), close = byId('navClose'), menu = byId('appMenu');
  const shade = byId('navShade'), main = open.closest('.content');
  const narrow = matchMedia('(max-width:820px)');
  let active = false;
  function show(wantOpen, restoreFocus = true) {
    const wasOpen = active;
    active = narrow.matches && wantOpen;
    menu.classList.toggle('nav-visible', active);
    open.setAttribute('aria-expanded', String(active));
    menu.inert = narrow.matches && !active;
    main.inert = active;
    shade.hidden = !active;
    if (active) close.focus();
    else if (wasOpen && restoreFocus && narrow.matches) open.focus();
  }
  open.addEventListener('click', () => show(true));
  [close,shade].forEach(el => el.addEventListener('click', () => show(false)));
  menu.addEventListener('click', e => {
    if (active && e.target.closest('#mainnav a,#mainnav button,.sb-actions button,#sb_backupnow'))
      show(false);
  }, true);
  menu.addEventListener('keydown', e => {
    if (!active) return;
    if (e.key === 'Escape') { e.preventDefault(); show(false); }
    if (e.key !== 'Tab') return;
    const list = [...menu.querySelectorAll('button,a[href],select,input,[tabindex]')]
      .filter(x => !x.disabled && x.tabIndex >= 0 && x.getClientRects().length);
    const first = list[0], last = list[list.length-1];
    if ((e.shiftKey && e.target===first) || (!e.shiftKey && e.target===last)) {
      e.preventDefault(); (e.shiftKey ? last : first).focus();
    }
  });
  window.addEventListener('hashchange', () => show(false));
  narrow.addEventListener('change', () => show(false, false));
  show(false);
})();
