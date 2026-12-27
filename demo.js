// The skill's own player on an invented build, starting again when it ends.
// Shortened to about 45 seconds: 2x speed, and a clock that runs a little faster than the real one.
import { mountPlayer } from './skills/reading-back-ai-thoughts/assets/player.js';
import build from './demo-data.js';

const draw = window.requestAnimationFrame.bind(window);
window.requestAnimationFrame = f => draw(t => f(t * 1.4));

const stage = document.getElementById('stage');
mountPlayer(stage, build);
const press = c => stage.querySelector(c).click(), play = stage.querySelector('.rp-play'), seek = stage.querySelector('input');
press('.rp-speed'); press('.rp-speed');
if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { seek.value = 700; seek.dispatchEvent(new Event('input')); }
else {
  let rest = 0;
  setInterval(() => { rest = play.textContent === 'Play' ? rest + 1 : 0; if (rest > 3) { rest = 0; press('.rp-play'); } }, 1000);
}
