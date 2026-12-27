// The six sections under the picture, as tabs. Without this file they simply follow each other.
(() => {
  const tabs = [...document.querySelectorAll('.tab')], panels = tabs.map(t => document.getElementById(t.getAttribute('aria-controls')));
  if (!tabs.length) return;
  document.documentElement.classList.add('js');
  const show = (i, focus) => tabs.forEach((t, j) => { const on = i === j; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; panels[j].hidden = !on; if (on && focus) t.focus(); });
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => show(i));
    t.addEventListener('keydown', e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); show((i + d + tabs.length) % tabs.length, true); } });
  });
  const fromHash = () => { const i = panels.findIndex(p => `#${p.id}` === location.hash); if (i >= 0) { show(i); panels[i].scrollIntoView(); } };
  show(0); fromHash(); window.addEventListener('hashchange', fromHash);
})();
