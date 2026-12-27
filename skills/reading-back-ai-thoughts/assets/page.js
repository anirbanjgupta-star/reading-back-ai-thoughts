// The list of builds, and one of them played. Joined to model.js and player.js by replay.mjs.
// All text goes in as text, never as HTML.
(() => {
  const builds = JSON.parse(document.getElementById('builds').textContent);
  const app = document.getElementById('app'), stage = document.getElementById('stage');
  let player = null;
  const mixed = new Set(builds.flatMap(b => b.tools ?? [])).size > 1;   // which AI matters only when there are two

  function list() {
    const ul = el('ul');
    for (const b of builds) {
      const li = el('li'), a = el('a', 'build');
      a.href = `#/${b.id}`;
      a.append(el('b', '', b.name));
      if (b.opening) a.append(el('span', 'about', b.opening.title));
      a.append(el('span', '', `${dateRange(b.from, b.to)}. ${[plural(b.steps, 'step'), plural(b.messages, 'message'), ...(b.agents ? [plural(b.agents, 'agent')] : [])].join(', ')}.${mixed ? ` Built with ${b.tools.join(' and ')}.` : ''}`));
      li.append(a); ul.append(li);
    }
    app.replaceChildren(el('h1', '', 'What happened while the AI was building'), ul);
  }

  function show() {
    player?.destroy(); player = null;
    const b = builds.length === 1 ? builds[0] : builds.find(x => `#/${x.id}` === location.hash);
    stage.hidden = !b; app.hidden = !!b;
    document.title = b ? `${b.name}, read back` : 'Reading back AI thoughts';
    if (!b) return;
    // Placing the stars takes a moment on a big build: say so first, then draw.
    stage.replaceChildren(el('p', 'wait', `Opening ${b.name}`));
    const at = location.hash;
    setTimeout(() => {
      if (location.hash !== at || player) return;
      player = mountPlayer(stage, b, builds.length === 1 ? {} : { onClose: () => { location.hash = ''; } });
    }, 60);
  }
  window.addEventListener('hashchange', show);
  list(); show();
})();
