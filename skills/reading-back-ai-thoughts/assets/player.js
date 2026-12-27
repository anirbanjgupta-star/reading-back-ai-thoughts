// Replay player: draws the constellation (WebGL for stars and threads, a 2D canvas for Claude, the
// agents, beams and labels) and its controls. No framework and no outside files, so the phone
// version uses this same file. All text goes in as text, never as HTML.
import { createModel, createDirector, project, cnt, readS, FOV, TILT } from './model.js';

const VS = `attribute vec4 p;attribute vec4 c;attribute vec2 k;uniform vec3 tg;uniform vec4 r;uniform vec4 v;uniform vec3 tm;uniform float up;varying vec3 col;varying float ty;
void main(){vec3 q=p.xyz-tg;q=vec3(q.x*r.x+q.z*r.y,q.y,-q.x*r.y+q.z*r.x);q=vec3(q.x,q.y*r.z-q.z*r.w,q.y*r.w+q.z*r.z);float z=q.z+v.x;
gl_Position=vec4(q.x*v.y/v.z,q.y*v.y+up*z,0.,z);if(z<.25)gl_Position=vec4(9.,9.,9.,1.);
float age=(tm.x-c.w)/tm.y;float on=smoothstep(0.,.35,age);float fl=on*exp(-max(age,0.)*1.1);float near=smoothstep(.3,2.4,z)*(1.-smoothstep(13.,42.,z)*.75);float tw=.88+.12*sin(tm.z*1.3+k.y);ty=k.x;
vec3 w=mix(c.rgb,vec3(1.),k.x==1.?.22:.04);float b;
if(k.x<.5)b=mix(.24,.72,on)+fl*.4;else if(k.x<1.5)b=mix(.3,1.05,on)+fl*2.4;else if(k.x<2.5)b=mix(.05,.20,on)+fl*.35;else if(k.x<3.5)b=mix(.012,.042,on);else b=.55;
col=w*b*near*tw;float s=p.w*v.y*v.w/z;if(k.x==1.)s*=1.+fl*1.2;if(k.x!=3.&&k.x!=2.){s*=2.6;if(s<1.6){col*=s/1.6;s=1.6;}}gl_PointSize=min(s,k.x==3.?420.:46.);}`;
const FS = `precision mediump float;varying vec3 col;varying float ty;uniform float ln;void main(){float a=1.;if(ln<.5){vec2 d=gl_PointCoord*2.-1.;float r=dot(d,d);if(r>1.)discard;a=ty>2.5&&ty<3.5?(1.-r)*(1.-r):exp(-r*5.)*(1.-r)+smoothstep(.12,.0,r)*.8;}gl_FragColor=vec4(col*a,1.);}`;

function createSky(canvas) {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
  if (!gl) return null;
  const pr = gl.createProgram(), U = {};
  for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(pr, h); }
  ['p', 'c', 'k'].forEach((n, i) => gl.bindAttribLocation(pr, i, n));
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
  gl.useProgram(pr);
  for (const n of ['tg', 'r', 'v', 'tm', 'ln', 'up']) U[n] = gl.getUniformLocation(pr, n);
  const buf = d => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); return b; };
  let bp, bl, np = 0, nl = 0;
  [0, 1, 2].forEach(i => gl.enableVertexAttribArray(i));
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  const bind = b => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 40, 0); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 40, 16); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 40, 32); };
  return {
    load(M) { if (bp) { gl.deleteBuffer(bp); gl.deleteBuffer(bl); } bp = buf(M.points); bl = buf(M.lines); np = M.points.length / 10; nl = M.lines.length / 10; },
    draw(cam, W, H, T, clock) {
      gl.viewport(0, 0, W, H); gl.clearColor(.008, .018, .040, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform3f(U.tg, ...cam.t); gl.uniform4f(U.r, Math.cos(cam.y), Math.sin(cam.y), Math.cos(TILT), Math.sin(TILT)); gl.uniform4f(U.v, cam.d, FOV, W / H, H / 2); gl.uniform3f(U.tm, T, 1, clock); gl.uniform1f(U.up, cam.up);
      gl.uniform1f(U.ln, 1); bind(bl); gl.drawArrays(gl.LINES, 0, nl);
      gl.uniform1f(U.ln, 0); bind(bp); gl.drawArrays(gl.POINTS, 0, np);
    },
    free() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}

const font = (s, w = 400) => `${w} ${s}px ui-monospace,"SF Mono",Menlo,monospace`;

function createOverlay(canvas, M) {
  const g = canvas.getContext('2d'), { stars, clouds, by, beats, you, agents, files } = M;
  let trail = [];
  const glow = (x, y, r, c, a) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(${c},${a})`); q.addColorStop(.35, `rgba(${c},${a * .3})`); q.addColorStop(1, `rgba(${c},0)`); g.fillStyle = q; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  // A light with threads to the nearest stars. calm agents and Claude share it.
  function creature(pj, p3, a, reach, num, col, al, tm, sz) {
    const o = pj(p3);
    if (!o) return null;
    const near = [];
    for (const s of stars[a]) { const d = Math.hypot(s.p[0] - p3[0], s.p[1] - p3[1], s.p[2] - p3[2]); if (d < reach * 1.9) near.push([d, s.p]); }
    near.sort((x, y) => x[0] - y[0]); near.length = Math.min(near.length, num);
    g.lineCap = 'round';
    near.forEach(([d, s], i) => {
      const e = pj(s);
      if (!e) return;
      const dx = e.x - o.x, dy = e.y - o.y, l = Math.hypot(dx, dy) || 1, w = Math.sin(tm * 1.8 + i * 2.4) * l * .16 + ((i % 2) * 2 - 1) * l * .10, f = al * (1 - d / (reach * 2.1));
      g.strokeStyle = `rgba(${col},${.62 * f})`; g.lineWidth = Math.max(.7, sz * .05); g.beginPath(); g.moveTo(o.x, o.y);
      g.bezierCurveTo(o.x + dx * .35 - dy / l * w, o.y + dy * .35 + dx / l * w, o.x + dx * .7 + dy / l * w * .7, o.y + dy * .7 - dx / l * w * .7, e.x, e.y); g.stroke();
      g.fillStyle = `rgba(235,252,255,${.9 * f})`; g.beginPath(); g.arc(e.x, e.y, 1.5, 0, 7); g.fill();
    });
    return o;
  }
  function draw(S, T, W, H, dp, tm, on, low) {
    const { me, cam, a, b, since, end, side, fly, fu, wide } = S, pj = p => project(cam, W, H, p), small = W < 760;
    g.setTransform(dp, 0, 0, dp, 0, 0); g.clearRect(0, 0, W, H); g.globalCompositeOperation = 'lighter';
    const tip = trail[trail.length - 1];
    if (on && (!tip || Math.hypot(me[0] - tip[0], me[1] - tip[1], me[2] - tip[2]) > .09)) { trail.push([...me]); if (trail.length > 260) trail.shift(); }
    g.lineCap = 'butt';
    for (let i = 1; i < trail.length; i++) { const p = pj(trail[i - 1]), q = pj(trail[i]); if (!p || !q) continue; const f = i / trail.length; g.strokeStyle = `rgba(250,196,115,${f * f * .95})`; g.lineWidth = .7 + f * 2; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke(); }
    const s = side ? null : pj(M.plan.sun), o0 = pj(me);
    if (s) {
      const y = cnt(you, T), q = y ? T - you[y - 1] : 9, h = Math.exp(-Math.max(0, q) * .7);
      glow(s.x, s.y, s.s * (.75 + h * .7), '240,183,101', .5 + h * .4); glow(s.x, s.y, s.s * .16, '255,240,215', 1);
      if (o0 && q < 3.2) {
        const u = Math.min(1, q / 1.3), fa = Math.min(1, (3.2 - q) / 1.4), cx = (s.x + o0.x) / 2, cy = (s.y + o0.y) / 2 - Math.abs(o0.x - s.x) * .22;
        g.strokeStyle = `rgba(255,206,130,${.75 * fa})`; g.lineWidth = 1.4; g.beginPath();
        let x = s.x, yy = s.y; g.moveTo(x, yy);
        for (let v = .03; v <= u; v += .03) { x = (1 - v) * (1 - v) * s.x + 2 * v * (1 - v) * cx + v * v * o0.x; yy = (1 - v) * (1 - v) * s.y + 2 * v * (1 - v) * cy + v * v * o0.y; g.lineTo(x, yy); }
        g.stroke(); glow(x, yy, 26, '255,214,150', fa);
      }
    }
    agents.forEach((q, i) => {
      const t1 = Math.max(q.e, q.t + 1.5);
      if (q.a < 0 || T < q.t || T > t1 + 1) return;
      const al = Math.min(1, (T - q.t) * 2, t1 + 1 - T), c = clouds[q.a], w = i * 2.4, u = Math.min(1, T - q.t);
      const pp = [0, 1, 2].map(j => { const v = c.c[j] + [Math.cos(w + tm * .25), Math.sin(w * 1.7 + tm * .2) * .7, Math.sin(w + tm * .2)][j] * c.R * .55; return me[j] + (v - me[j]) * u * u * (3 - 2 * u); });
      const o = creature(pj, pp, q.a, .42, 13, '150,240,190', al, tm + i, 10);
      if (!o) return;
      if (o0) { g.strokeStyle = `rgba(150,240,190,${.22 * al})`; g.lineWidth = 1; g.beginPath(); g.moveTo(o0.x, o0.y); g.lineTo(o.x, o.y); g.stroke(); }
      glow(o.x, o.y, o.s * .2, '150,240,190', .8 * al); glow(o.x, o.y, o.s * .05 + 2, '240,255,246', al);
    });
    if (fly && fu < 1.9) { const q = pj(clouds[a].c), v = Math.max(0, fu - .75) / 1.15; if (q && v > 0) { g.strokeStyle = `rgba(${clouds[a].tint.map(z => Math.round(120 + z * 135))},${(1 - v) * .7})`; g.lineWidth = 1.5; g.beginPath(); g.arc(o0 ? o0.x : q.x, o0 ? o0.y : q.y, 14 + v * q.s * clouds[a].R * .9, 0, 7); g.stroke(); } }
    const bad = b.w === 3 && since >= 0 && since < 4.5 ? Math.min(1, since * 2, 4.5 - since) : 0, hue = bad > .3 ? '255,120,105' : '110,225,235';
    creature(pj, me, a, .72, 46, hue, 1, tm, o0 ? o0.s * .2 : 20);
    if (o0) {
      const r = Math.max(o0.s * .17, small ? 9 : 13);
      glow(o0.x, o0.y, r * 4.2, hue, .42); g.save(); g.translate(o0.x, o0.y); g.rotate(tm * .12);
      for (let i = 0; i < 7; i++) { g.strokeStyle = `rgba(${hue},${.5 - i * .04})`; g.lineWidth = 1; g.beginPath(); g.ellipse(0, 0, r * (.98 - i * .02), r * (.16 + i * .13), i * .45, 0, 7); g.stroke(); }
      g.restore(); glow(o0.x, o0.y, r * 1.1, '255,196,120', .95); glow(o0.x, o0.y, r * .35, '255,250,240', 1);
      if (bad) { const rr = (since % 1.5) / 1.5; g.strokeStyle = `rgba(255,120,105,${(1 - rr) * bad * .7})`; g.lineWidth = 1.3; g.beginPath(); g.arc(o0.x, o0.y, r + rr * o0.s * 1.3, 0, 7); g.stroke(); }
    }
    g.globalCompositeOperation = 'source-over'; g.textBaseline = 'middle';
    const box = [], hit = r => box.some(q => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]);
    if (o0) { const r = o0.s * .3; box.push([o0.x - r, o0.y - r, o0.x + r, o0.y + r]); }
    const lowY = end ? H : H - low;
    if (end && !side) return; // the text covers the map on an upright phone: no names behind it
    clouds.forEach((c, i) => {
      const q = pj([c.c[0], c.c[1] + c.R * .98, c.c[2]]);
      if (!q) return;
      q.y = Math.max(q.y, 70); // a cloud near the top keeps its name
      const kk = cnt(by[i], T), big = small ? 13 : Math.max(14, Math.min(20, q.s * .2)), sub = `${kk.toLocaleString('en')}/${c.n.toLocaleString('en')} steps`;
      g.font = font(big, 500);
      const w = Math.max(g.measureText(c.name).width, sub.length * 7.3), x = q.x - w / 2, r = [x - 6, q.y - 14, x + w + 6, q.y + 32];
      if (x < 4 || r[2] > W - 4 || r[1] < 50 || r[3] > lowY || (side && x < 480) || hit(r)) return;
      box.push(r);
      const z = kk ? 1 : .6;
      g.shadowColor = '#02050b'; g.shadowBlur = 12; g.textAlign = 'left'; g.fillStyle = `rgba(${c.tint.map(v => Math.round(140 + v * 115))},${z})`; g.fillText(c.name, x, q.y);
      g.font = font(12); g.fillStyle = `rgba(170,188,200,${z})`; g.fillText(sub, x, q.y + 20); g.shadowBlur = 0;
    });
    if (s && s.x > 10 && s.x < W - 10) { g.font = font(small ? 13 : 16, 500); g.fillStyle = '#ffd79a'; g.textAlign = 'center'; g.fillText('you', s.x, s.y + s.s * .55 + 8); }
    if (wide) return;
    // Names of the files being worked on, only while the camera is close.
    const st = stars[a];
    let shown = 0;
    for (let i = cnt(files, T) - 1, l = 0; i >= 0 && l < 26 && shown < 6; i--, l++) {
      const f = files[i], age = T - f.t;
      if (age > 4) break;
      if (f.a !== a) continue;
      const q = pj(st[Math.max(0, Math.ceil(cnt(by[a], f.t) * st.length / by[a].length) - 1)].p);
      if (!q) continue;
      g.font = font(12.5);
      const w = g.measureText(f.n).width + 12, r = [q.x + 7, q.y - 10, q.x + 7 + w, q.y + 10];
      if (r[0] < 8 || r[2] > W - 8 || r[1] < 56 || r[3] > lowY || hit([r[0] - 3, r[1] - 3, r[2] + 3, r[3] + 3])) continue;
      box.push(r); shown++;
      const al = Math.min(1, (4 - age) / 1.5);
      g.fillStyle = `rgba(4,9,16,${.72 * al})`; g.fillRect(r[0], r[1], w, 20); g.strokeStyle = `rgba(240,183,101,${.6 * al})`; g.lineWidth = 1; g.strokeRect(r[0] + .5, r[1] + .5, w - 1, 19);
      g.fillStyle = `rgba(250,214,160,${al})`; g.textAlign = 'left'; g.fillText(f.n, r[0] + 6, q.y + .5);
    }
  }
  return { draw, clear: () => { trail = []; } };
}

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const button = (cls, text, on) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', on); return b; };
const SPEEDS = [1, 1.5, 2, .5];
const num = n => n.toLocaleString('en');
const plural = (n, w) => `${num(n)} ${w}${n === 1 ? '' : 's'}`;
export function dateRange(from, to) {
  const f = (d, y) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(y ? { year: 'numeric' } : {}) });
  return from === to ? f(from, true) : `${f(from, from.slice(0, 4) !== to.slice(0, 4))} to ${f(to, true)}`;
}
// "**777** steps" -> text with bold parts, as nodes. {steps}, {messages}, {agents}, {conversations} are the live counts.
export function richLine(line, D) {
  const p = el('p');
  line.replace(/\{(steps|messages|agents|conversations)\}/g, (_, k) => num(D[k])).split('**').forEach((t, i) => { if (t) p.append(i % 2 ? el('b', '', t) : t); });
  return p;
}

// Fills root with the player. onClose: shows a Back button. Returns { destroy }.
export function mountPlayer(root, D, { onClose } = {}) {
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  root.replaceChildren();
  root.classList.add('rp');
  const sky = el('canvas', 'rp-sky'), ov = el('canvas', 'rp-over');
  ov.setAttribute('role', 'img');
  ov.setAttribute('aria-label', `A constellation of the ${D.areas.length} parts of ${D.name}, lighting up as the build replays`);
  const top = el('div', 'rp-top'), title = el('span', 'rp-title', D.name);
  title.append(el('span', 'rp-when', `, ${dateRange(D.from, D.to)}`));
  if (onClose) top.append(button('rp-back', 'Back to the list', onClose));
  top.append(title);
  if (!D.approved) top.append(el('span', 'rp-draft', D.auto ? 'Automatic captions' : 'Captions are drafts'));
  const cap = el('div', 'rp-cap'), h = el('h2'), sub = el('p');
  cap.append(h, sub);
  const play = button('rp-play', 'Play', () => { if (T >= M.DUR) again(); else run(!on); });
  const line = el('div', 'rp-line'), rail = el('div', 'rp-rail'), fill = el('div', 'rp-fill'), seek = el('input');
  Object.assign(seek, { type: 'range', min: 0, max: 1000, value: 0 });
  seek.setAttribute('aria-label', 'Position in the build');
  line.append(rail, fill, seek);
  const count = el('span', 'rp-count'), speed = button('rp-speed', '1x', () => { sp = (sp + 1) % SPEEDS.length; speed.textContent = `${SPEEDS[sp]}x`; });
  speed.setAttribute('aria-label', 'Speed');
  const view = button('rp-view', 'Whole map', () => { whole = !whole; view.textContent = whole ? 'Follow Claude' : 'Whole map'; });
  const ctl = el('div', 'rp-ctl');
  ctl.append(play, line, count, speed, view);
  if (root.requestFullscreen) ctl.append(button('rp-stage', 'Full screen', () => { if (document.fullscreenElement) document.exitFullscreen(); else root.requestFullscreen().catch(() => {}); }));
  const low = el('div', 'rp-low');
  low.append(cap, ctl);
  // The opening (the problem) stands before the first step, the ending after the last one.
  const page = (cls, s, b) => { const e = el('div', `rp-page ${cls}`); e.append(el('h2', '', s.title), ...s.lines.map(l => richLine(l, D))); if (s.note) { const n = richLine(s.note, D); n.className = 'rp-note'; e.append(n); } e.append(b); return e; };
  const fin = D.outcome ? page('rp-end', D.outcome, button('rp-again', 'Play again', () => again())) : null;
  const open = D.opening ? page('rp-open', D.opening, button('rp-again', 'Start the replay', () => { intro = 0; run(true); })) : null;
  const introS = open ? readS([D.opening.title, ...D.opening.lines].join(' ').split(/\s+/).length) : 0;
  root.append(sky, ov, ...[open, fin].filter(Boolean), top, low); // the bars stay above the text, so Back always works

  let W = root.clientWidth || 1, H = root.clientHeight || 1, dp = 1;
  const gfx = createSky(sky);
  let M, S, over, room = 0;
  // The clouds have an upright and a wide arrangement; turning the phone swaps them.
  const arrange = () => { M = createModel(D, { tall: W / H < .8 }); S = createDirector(M, { calm }); over = createOverlay(ov, M); gfx?.load(M); room = 0; };
  arrange();
  let intro = introS, T = 0, on = false, whole = false, sp = 0, last = 0, clock = 0, idle = 0, shown = -1, raf = 0, timer = 0, dead = false;
  for (const d of M.days) { const i = el('i'); i.style.left = `${d.t / M.DUR * 100}%`; i.title = dateRange(d.day, d.day); rail.append(i); }

  function run(v) { on = v; play.textContent = v ? 'Pause' : 'Play'; }
  function again() { go(0); intro = introS; run(true); }
  function go(t) { intro = 0; T = Math.max(0, Math.min(M.DUR, t)); S.jump(); over.clear(); shown = -1; }
  seek.addEventListener('input', () => { go(seek.value / 1000 * M.DUR); run(false); });
  // Fingers and mouse use the whole line (an iPhone only lets a slider's small handle be dragged).
  const drag = e => { if (e.type === 'pointerdown') line.setPointerCapture?.(e.pointerId); else if (!line.hasPointerCapture?.(e.pointerId)) return; const r = line.getBoundingClientRect(); run(false); go((e.clientX - r.left) / r.width * M.DUR); };
  line.addEventListener('pointerdown', drag); line.addEventListener('pointermove', drag);
  const wake = () => { idle = 0; root.classList.remove('rp-idle'); };
  const onKey = e => {
    wake();
    if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); play.click(); }
    if (e.key === 'Escape' && onClose && !document.fullscreenElement) onClose();
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault(); run(false);
    if (intro > 0) { if (d > 0) go(0); return; }
    const i = cnt(M.beats, T) - 1 + d;
    if (M.beats[i]) go(M.beats[i].t + .05); else if (d > 0) go(M.DUR);
  };
  const size = () => {
    W = root.clientWidth || 1; H = root.clientHeight || 1; dp = Math.min(window.devicePixelRatio || 1, 1.5);
    for (const c of [sky, ov]) { c.width = Math.round(W * dp); c.height = Math.round(H * dp); }
    if (M.tall !== (W / H < .8)) { arrange(); shown = -1; } else room = 0;
  };
  window.addEventListener('resize', size); window.addEventListener('keydown', onKey);
  root.addEventListener('pointermove', wake); root.addEventListener('pointerdown', wake);

  function frame(now) {
    if (dead) return;
    const dt = Math.min(now - last, 50) / 1000, v = SPEEDS[sp];
    last = now; clock += dt;
    if (on && intro > 0) { intro -= dt * v; if (intro <= 0) S.jump(); }
    else if (on) { T = Math.min(M.DUR, T + dt * v); if (T >= M.DUR) run(false); idle += dt; if (idle > 3) root.classList.add('rp-idle'); } else wake();
    if (M.tall) room = Math.max(room, Math.min(.45, (low.offsetHeight + 30) / H));
    S.step(T, dt * (on ? v : 1), { on: on && !(intro > 0), whole, asp: W / H, clock, intro: intro > 0, low: room });
    const tm = calm ? 0 : clock, end = T >= M.DUR && !!fin;
    gfx?.draw(S.cam, sky.width, sky.height, T, tm);
    over.draw(S, T, W, H, dp, tm, on, low.offsetHeight + 20);
    const i = Math.max(0, cnt(M.beats, T) - 1);
    if (i !== shown) {
      const first = shown === -1; shown = i; clearTimeout(timer);
      const put = () => { h.textContent = M.beats[i].h; sub.textContent = M.beats[i].s; cap.classList.remove('rp-out'); };
      if (on && !first) { cap.classList.add('rp-out'); timer = setTimeout(put, 300); } else put();
    }
    root.classList.toggle('rp-done', end); root.classList.toggle('rp-intro', intro > 0);
    fill.style.width = `${T / M.DUR * 100}%`;
    if (document.activeElement !== seek || on) seek.value = T / M.DUR * 1000;
    count.textContent = `${plural(cnt(M.steps, T), 'step')}, ${D.agents ? `${plural(cnt(M.agents, T), 'agent')}, ` : ''}${plural(cnt(M.you, T), 'message')}`;
    raf = requestAnimationFrame(frame);
  }
  size();
  if (!gfx) { h.textContent = 'This replay needs WebGL, which is switched off in this browser.'; shown = 0; }
  run(!calm && !!gfx);
  raf = requestAnimationFrame(t => { last = t; frame(t); });
  return {
    destroy() {
      dead = true; cancelAnimationFrame(raf); clearTimeout(timer);
      window.removeEventListener('resize', size); window.removeEventListener('keydown', onKey);
      root.removeEventListener('pointermove', wake); root.removeEventListener('pointerdown', wake);
      gfx?.free(); root.replaceChildren(); root.classList.remove('rp', 'rp-idle', 'rp-done', 'rp-intro');
    },
  };
}
