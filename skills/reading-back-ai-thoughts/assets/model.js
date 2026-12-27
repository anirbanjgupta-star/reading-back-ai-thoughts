// Replay constellation, the part without drawing: show time, clouds, stars, where Claude is, camera.
// Pure and deterministic (seeded), so the same recording always gives the same picture, and so
// tests can check every frame. Shared by Control Tower and the phone version.
export const FOV = 2.3, TILT = 0.16, FLY = 1.7;
export const readS = words => 2.5 + words / 3;   // seconds to read that many words, unhurried
export const CAPTION_S = 5.5;   // the least time a caption stays on screen
const STARS_MAX = 600;          // stars per cloud; above it, one star stands for several steps

export const TINT = [[.40, .50, 1.], [1., .40, .44], [.22, .66, .90], [.68, .38, 1.], [.30, .86, .58], [1., .68, .26], [.52, .66, .82]];
// Places for the clouds, roomiest first: the busiest part of a build gets the middle.
const WIDE = { slots: [[0, .9, 0], [5.4, 2.7, -2], [-5, -2.5, -1.6], [4.7, -2.7, 1.3], [-7.4, 2.7, 1.2], [9, .2, -.6], [-.4, -3.9, 1.6]], sun: [-10.8, .1, -.5], dist: 16.8, mid: [0, -.6, 0], aspect: 1.72 };
const TALL = { slots: [[0, .5, 0], [2.7, 3.9, -1.2], [-2.6, -2.9, -1], [2.6, -2.8, .8], [-2.7, 3.6, .8], [2.6, -5.9, -.4], [-2.5, -6.1, .8]], sun: [0, 7, -.5], dist: 21, mid: [0, 0, 0], aspect: .5 };

// Index of the first item later than t.
export const cnt = (r, t) => { let a = 0, b = r.length; while (a < b) { const m = (a + b) >> 1; if ((r[m].t ?? r[m]) <= t) a = m + 1; else b = m; } return a; };

// Active seconds -> show seconds. Every caption gets CAPTION_S; what is left is shared by real length.
export function makeWarp(dur, beats) {
  const cuts = [0, ...new Set(beats.map(b => Math.min(dur, Math.max(0, b[0]))).filter(t => t > 0 && t < dur)), dur].sort((a, b) => a - b);
  const n = cuts.length - 1, len = Math.max(120, n * (CAPTION_S + 2)), at = [0];
  for (let i = 0; i < n; i++) at.push(at[i] + CAPTION_S + (len - CAPTION_S * n) * (cuts[i + 1] - cuts[i]) / dur);
  return t => {
    if (t <= 0) return 0;
    if (t >= dur) return at[n];
    let i = 0;
    while (i < n - 1 && t >= cuts[i + 1]) i++;
    return at[i] + (at[i + 1] - at[i]) * (t - cuts[i]) / (cuts[i + 1] - cuts[i]);
  };
}

export function createModel(D, { tall = false } = {}) {
  const plan = tall ? TALL : WIDE, warp = makeWarp(D.dur, D.beats), DUR = warp(D.dur), NA = D.areas.length;
  const E = [];
  for (let i = 0; i < D.ev.length; i += 2) { const c = D.ev[i + 1]; E.push({ t: warp(D.ev[i]), k: Math.floor(c / 100), a: Math.floor(c / 10) % 10 - 1, w: c % 10 }); }
  const beats = D.beats.map(b => ({ t: warp(b[0]), w: b[1], a: b[2], h: b[3], s: b[4] }));
  const files = [];
  for (let i = 0; i < (D.files ?? []).length; i += 3) files.push({ t: warp(D.files[i]), a: D.files[i + 1], n: D.names[D.files[i + 2]] });
  const you = E.filter(e => e.k === 0).map(e => e.t), steps = E.filter(e => e.k > 0 && e.k < 7).map(e => e.t);
  const by = D.areas.map((_, a) => E.filter(e => e.a === a && e.k));
  const agents = D.ag.map(q => ({ t: warp(q[0]), e: warp(q[1]), a: q[2] })), days = D.ch.map(c => ({ t: warp(c[0]), day: c[1] }));

  let sd = 20260911;
  const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647;
  const gs = () => { let u = 0; for (let i = 0; i < 6; i++) u += rnd(); return (u - 3) / 1.2; };

  const most = Math.max(...by.map(e => e.length)), clouds = [], stars = [], P = [], L = [];
  const rank = by.map((e, i) => [e.length, i]).sort((x, y) => y[0] - x[0] || x[1] - y[1]).map(x => x[1]);
  for (let a = 0; a < NA; a++) {
    const all = by[a], n = Math.min(all.length, STARS_MAX), ev = Array.from({ length: n }, (_, i) => all[Math.floor(i * all.length / n)]);
    const c = plan.slots[rank.indexOf(a)], R = (.95 + 1.75 * Math.sqrt(all.length / most)) * (tall ? .85 : 1), knots = [];
    const ax = [1.05 + rnd() * .35, .72 + rnd() * .25, .8 + rnd() * .3];
    for (let i = 0; i < 13 + n / 30; i++) { let v; do v = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1]; while (Math.hypot(...v) > 1); knots.push(v.map((q, j) => q * R * ax[j])); }
    const fil = [];
    knots.forEach((k, i) => { knots.map((q, j) => [Math.hypot(k[0] - q[0], k[1] - q[1], k[2] - q[2]), j]).sort((x, y) => x[0] - y[0]).slice(1, 4).forEach(q => { if (q[1] > i || rnd() < .4) fil.push([k, knots[q[1]], [gs(), gs(), gs()].map(z => z * R * .12)]); }); });
    const pts = [], N = Math.floor(1500 + n * 4.2);
    for (let i = 0; i < N; i++) {
      if (rnd() < .8) { const f = fil[Math.floor(rnd() * fil.length)], u = rnd(), b = 4 * u * (1 - u), s = .035 + .10 * R * Math.pow(rnd(), 2.2); pts.push([0, 1, 2].map(j => f[0][j] * (1 - u) + f[1][j] * u + f[2][j] * b + gs() * s)); }
      else pts.push([0, 1, 2].map(j => gs() * R * .52 * ax[j]));
    }
    // The cloud lights up from its middle outwards, one star per step, in the order the steps happened.
    const ord = pts.map((p, i) => [Math.hypot(...p) + rnd() * R * .45, i]).sort((x, y) => x[0] - y[0]);
    const pick = ev.map((_, i) => ord[Math.floor(i * (N - 1) / n)][1]);
    stars.push(pick.map((q, i) => ({ p: pts[q].map((v, j) => v + c[j]), t: ev[i].t, w: ev[i].w })));
    const isS = new Map(pick.map((q, i) => [q, i]));
    // Everything below compares only points close in x (sorted), in flat arrays: large builds stay quick.
    const byX = pts.map((p, i) => [p[0], i]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
    const X = Float64Array.from(byX, i => pts[i][0]), Y = Float64Array.from(byX, i => pts[i][1]), Z = Float64Array.from(byX, i => pts[i][2]);
    const starAt = Int32Array.from(byX, i => isS.get(i) ?? -1), tl = new Float64Array(N);
    for (let o = 0; o < N; o++) {
      let m = Infinity, k = starAt[o];
      if (k < 0) for (let l = o - 1, h = o + 1; l >= 0 || h < N;) {
        const dl = l >= 0 ? X[o] - X[l] : Infinity, dh = h < N ? X[h] - X[o] : Infinity, near = Math.min(dl, dh);
        if (near * near >= m) break;
        const q = dl <= dh ? l-- : h++;
        if (starAt[q] < 0) continue;
        const d = (X[o] - X[q]) ** 2 + (Y[o] - Y[q]) ** 2 + (Z[o] - Z[q]) ** 2;
        if (d < m) { m = d; k = starAt[q]; }
      }
      tl[byX[o]] = ev[k].t;
    }
    const T3 = TINT[a % TINT.length];
    pts.forEach((p, i) => { const s = isS.has(i), v = .75 + rnd() * .5; P.push(p[0] + c[0], p[1] + c[1], p[2] + c[2], s ? .030 + rnd() * .03 : .012 + rnd() * .012, T3[0] * v, T3[1] * v, T3[2] * v, tl[i], s ? 1 : 0, rnd() * 6.28); });
    // Threads to the four nearest points.
    const mx = R * .17, mx2 = mx * mx;
    for (let o = 0; o < N; o++) {
      const i = byX[o], p = pts[i], bd = [Infinity, Infinity, Infinity, Infinity], bj = [-1, -1, -1, -1];
      const look = q => {
        const dy = Y[o] - Y[q]; if (dy > mx || dy < -mx) return;
        const d = (X[o] - X[q]) ** 2 + dy * dy + (Z[o] - Z[q]) ** 2;
        if (d >= mx2 || d >= bd[3]) return;
        let u = 3; while (u > 0 && bd[u - 1] > d) { bd[u] = bd[u - 1]; bj[u] = bj[u - 1]; u--; }
        bd[u] = d; bj[u] = byX[q];
      };
      for (let q = o - 1; q >= 0 && X[o] - X[q] < mx; q--) look(q);
      for (let q = o + 1; q < N && X[q] - X[o] < mx; q++) look(q);
      for (const j of bj) if (j >= 0 && (j > i || rnd() < .35)) { const t = Math.max(tl[i], tl[j]); for (const r of [p, pts[j]]) L.push(r[0] + c[0], r[1] + c[1], r[2] + c[2], 0, T3[0], T3[1], T3[2], t, 2, 0); }
    }
    clouds.push({ c, R, n: all.length, name: D.areas[a], tint: T3 });
    for (let i = 0; i < 26; i++) { const k = knots[i % knots.length]; P.push(k[0] + c[0] + gs() * .2, k[1] + c[1], k[2] + c[2], R * (.55 + rnd() * .5), T3[0], T3[1], T3[2], ev[Math.min(n - 1, Math.floor(i / 26 * n * .8))].t, 3, rnd() * 6); }
  }
  for (let i = 0; i < 900; i++) P.push((rnd() - .5) * 60, (rnd() - .5) * (tall ? 60 : 34), 8 + rnd() * 26, .012 + rnd() * .02, .55, .65, .85, -1e6, 4, rnd() * 6);

  const M = { D, tall, plan, DUR, E, beats, files, you, steps, by, agents, days, clouds, stars, points: new Float32Array(P), lines: new Float32Array(L) };
  M.stay = places(M);
  return M;
}

// Where Claude is, second by second, from its own steps (not the agents'). A small part of the build
// weighs more per step, or the biggest one would hold the light all the time.
function places({ E, by, beats, DUR, clouds }) {
  const NA = clouds.length, seg = [];
  for (let t = 0; t < DUR; t += 1.4) {
    const c = new Array(NA).fill(0);
    for (let i = cnt(E, t); i < E.length && E[i].t <= t + 1.4; i++) if (E[i].a >= 0 && E[i].k && !E[i].w) c[E[i].a] += 1 / Math.sqrt(by[E[i].a].length);
    const m = Math.max(...c);
    if (!m) continue;
    const a = c.indexOf(m);
    if (!seg.length || (seg[seg.length - 1].a !== a && t - seg[seg.length - 1].t > 2.6)) seg.push({ t, a });
  }
  if (!seg.length) seg.push({ t: 0, a: 0 });
  const placeAt = t => { const b = beats[cnt(beats, t) - 1]; return b && b.a >= 0 && t - b.t < 3.2 ? b.a : seg[Math.max(0, cnt(seg, t) - 1)].a; };
  const stay = [];
  for (let t = 0; t <= DUR; t += .1) { const a = placeAt(t); if (!stay.length || stay[stay.length - 1].a !== a) stay.push({ a, t }); }
  for (let i = 1; i < stay.length;) {
    const e = stay[i + 1]?.t ?? DUR, x = stay[i];
    if (stay[i - 1].a === x.a || (e - x.t < 2.9 && !beats.some(b => b.a === x.a && Math.abs(b.t - x.t) < .2))) stay.splice(i, 1); else i++;
  }
  stay.forEach((x, i) => { x.e = stay[i + 1]?.t ?? DUR; });
  // Real side trips inside a long stay: the part, other than this one, with most steps in those seconds.
  const V = 3, add = [];
  for (const x of stay) {
    if (x.e - x.t < 13) continue;
    let t = x.t + 7;
    while (t < x.e - 7) {
      let best = null;
      for (let u = t; u < Math.min(t + 5, x.e - 7); u += .2) {
        if (beats.some(b => b.t > u - 2.5 && b.t < u + V)) continue;
        const c = new Array(NA).fill(0);
        for (let i = cnt(E, u); i < E.length && E[i].t < u + V; i++) if (!E[i].w && E[i].k && E[i].a >= 0 && E[i].a !== x.a) c[E[i].a]++;
        const m = Math.max(...c);
        if (m > 0 && (!best || m > best.m)) best = { m, t: u, a: c.indexOf(m) };
      }
      if (best) { add.push({ a: best.a, t: best.t }, { a: x.a, t: best.t + V }); t = best.t + V + 8.5; } else t += 2;
    }
  }
  stay.push(...add);
  stay.sort((p, q) => p.t - q.t);
  if (stay.length > 1 && DUR - stay[stay.length - 1].t < 2.5) stay.pop();
  stay.forEach((x, i) => { x.e = stay[i + 1]?.t ?? DUR; });
  return stay;
}

// Moves Claude's light and the camera. The camera is wide before the light leaves and while it travels.
export function createDirector(M, { calm = false } = {}) {
  const { stay, stars, by, clouds, beats, you, DUR, plan } = M;
  const S = { me: [...clouds[stay[0].a].c], cam: { t: [...plan.mid], d: plan.dist * 1.13, y: 0, up: 0 }, fly: null, fu: 1, cur: -1, a: stay[0].a, wide: true };
  S.jump = () => { S.cur = -1; S.fly = null; };
  // dt: seconds of show since the last frame. clock: running seconds, for the slow drift.
  // intro: the opening text is up; the map stands beside it, as it does at the end.
  // low: the share of the height the caption takes; an upright map stays above it.
  S.step = (T, dt, { on, whole, asp, clock, intro = false, low = 0 }) => {
    const si = Math.max(0, cnt(stay, T) - 1), sy = stay[si], a = sy.a, st = stars[a];
    const k = Math.ceil(cnt(by[a], T) * st.length / by[a].length), aim = st[Math.min(st.length - 1, Math.max(0, k - 1))].p, av = [0, 0, 0];
    let m = 0;
    for (let i = Math.max(0, k - 14); i < Math.max(1, k); i++) { for (let j = 0; j < 3; j++) av[j] += st[i].p[j]; m++; }
    const tgt = [0, 1, 2].map(j => (av[j] / m) * .7 + aim[j] * .3), { me, cam } = S;
    if (si !== S.cur) {
      S.fly = S.cur >= 0 && on && si === S.cur + 1 ? { f: [...me], t: T, a: stay[S.cur].a } : null;
      if (!S.fly) for (let j = 0; j < 3; j++) me[j] = tgt[j];
      S.cur = si;
    }
    S.fu = S.fly ? (T - S.fly.t) / FLY : 1;
    if (S.fu < 1) {
      const u = S.fu * S.fu * (3 - 2 * S.fu), l = Math.hypot(tgt[0] - S.fly.f[0], tgt[1] - S.fly.f[1]);
      for (let j = 0; j < 3; j++) me[j] = S.fly.f[j] + (tgt[j] - S.fly.f[j]) * u;
      me[1] += Math.sin(Math.PI * u) * Math.min(1.7, l * .2);
    } else { const e = 1 - Math.exp(-dt * 1.7); for (let j = 0; j < 3; j++) me[j] += (tgt[j] - me[j]) * e; }
    const b = beats[cnt(beats, T) - 1] ?? beats[0], since = T - b.t, end = intro || (T >= DUR && !!M.D.outcome), yi = cnt(you, T), side = end && asp > 1.2;
    const msg = (yi && T - you[yi - 1] < 3) || (yi < you.length && you[yi] - T < 1.8);
    S.wide = whole || end || T < 2.2 || (b.w === 0 && since < 4.5) || msg || T - sy.t < FLY + 1 || sy.e - T < 2.3 || sy.e - sy.t < 8;
    const cc = clouds[a], cd = S.wide ? (side ? 25.5 : plan.dist) * Math.max(1 / (1 - low), plan.aspect / asp) : Math.max(M.tall ? 13 : 9.2, FOV * cc.R * 1.55 * Math.max(1, 1.25 / asp));
    const ct = S.wide ? (side ? [-4.9, -.6, 0] : plan.mid) : [cc.c[0], cc.c[1] - .5, cc.c[2]], ce = intro && !S.placed ? 1 : 1 - Math.exp(-dt * (S.wide ? 2.3 : .85));
    S.placed = true; // the opening text finds the map already in place
    for (let j = 0; j < 3; j++) cam.t[j] += (ct[j] - cam.t[j]) * ce;
    cam.d += (cd - cam.d) * ce;
    cam.up += (low - cam.up) * ce;
    cam.y += ((calm ? 0 : Math.sin(clock * .07) * .13) - cam.y) * ce;
    Object.assign(S, { a, b, since, end, side });
    return S;
  };
  return S;
}

// A point in the picture, for a view of W by H; null behind the camera.
export function project(cam, W, H, p) {
  let x = p[0] - cam.t[0], y = p[1] - cam.t[1], z = p[2] - cam.t[2];
  const cy = Math.cos(cam.y), sy = Math.sin(cam.y), cp = Math.cos(TILT), sp = Math.sin(TILT);
  [x, z] = [x * cy + z * sy, -x * sy + z * cy];
  [y, z] = [y * cp - z * sp, y * sp + z * cp];
  z += cam.d;
  return z < .3 ? null : { x: W / 2 + x * FOV / z * H / 2, y: H / 2 * (1 - (cam.up ?? 0)) - y * FOV / z * H / 2, z, s: FOV / z * H / 2 };
}

// Plays the whole thing without drawing and counts the frames that would lose the viewer.
// low: the caption's share of the height; the light and the clouds it travels between must be above it.
export function audit(M, W, H, fps = 30, low = 0) {
  const S = createDirector(M), out = { frames: 0, jumps: 0, lost: 0, zoomed: 0, closest: Infinity };
  let last = -1;
  const inside = p => { const q = project(S.cam, W, H, p); return q && q.x >= 0 && q.x <= W && q.y >= 0 && q.y <= H * (1 - low); };
  for (let T = 0, n = 0; T <= M.DUR; T += 1 / fps, n++) {
    S.step(T, 1 / fps, { on: true, whole: false, asp: W / H, clock: n / fps, low });
    out.frames++;
    if (!S.wide) out.zoomed++;
    if (S.cur !== last) { if (last >= 0) out.jumps++; last = S.cur; }
    const flying = S.fly && S.fu < 1;
    if (flying) out.closest = Math.min(out.closest, S.cam.d);
    if (!inside(S.me) || (flying && !(inside(M.clouds[S.fly.a].c) && inside(M.clouds[S.a].c)))) out.lost++;
  }
  return out;
}
