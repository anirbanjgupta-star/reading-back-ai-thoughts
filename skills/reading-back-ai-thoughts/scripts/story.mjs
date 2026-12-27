// Turns one project's steps into what the constellation draws, and gives it words:
// a story file the person approved, or automatic captions when there is none.
import fs from 'node:fs';
import path from 'node:path';
import { KIND, isObj } from './scan.mjs';
import { under } from './projects.mjs';

export const GAP_S = 180;     // a pause counts as at most this long
export const MAX_AREAS = 7;
export const WHO = { you: 0, claude: 1, agents: 2, problem: 3 };
const byTime = (a, b) => a.ms - b.ms;
const uniq = () => { const seen = new Set(); return id => (seen.has(id) ? false : (seen.add(id), true)); };
// Most frequent first; ties in alphabetical order, so a page never changes between runs.
const count = list => { const m = new Map(); for (const k of list) m.set(k, (m.get(k) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)); };

// A resumed conversation copies earlier lines, so steps, messages and errors count once per id.
export function flatten(parts, root) {
  const steps = [], you = [], errors = [], agents = [], newStep = uniq(), newYou = uniq(), newErr = uniq();
  const rel = p => p.slice(root.length + 1), top = p => rel(p).split('/')[0], known = new Set();
  for (const { main, agents: subs } of parts) for (const s of [main, ...subs]) for (const e of s.steps) for (const x of e.named) if (x.sure && x.root === root) known.add(top(x.p));
  const thread = (scan, w, cut) => {
    let at = null;
    const mine = [];
    for (const e of [...scan.steps].sort(byTime)) {
      // A path in a command counts only inside a part of the project some step really opened.
      const named = e.named.find(x => x.root === root && rel(x.p) && (x.sure || known.has(top(x.p))));
      if (named) at = rel(named.p);
      if (e.ms >= cut || !newStep(e.id)) continue;
      const own = e.file && e.named.find(x => x.root === root && (x.was ?? x.p) === e.file);
      mine.push({ ms: e.ms, k: e.k, w, at, file: own ? rel(own.p) : null });
    }
    // Steps before the first named file belong where the thread first went.
    const first = mine.find(e => e.at !== null)?.at ?? '';
    for (const e of mine) if (e.at === null) e.at = first; else break;
    steps.push(...mine);
    for (const e of scan.errors) if (e.ms < cut && newErr(e.id)) errors.push({ ms: e.ms });
    return mine;
  };
  for (const { main, agents: subs, cut } of [...parts].sort((a, b) => a.main.steps[0].ms - b.main.steps[0].ms)) {
    thread(main, 0, cut);
    for (const y of main.you) if (y.ms < cut && newYou(y.id)) you.push({ ms: y.ms });
    for (const a of subs) { const mine = thread(a, 1, Infinity); if (mine.length) agents.push(mine); }
  }
  steps.sort(byTime); you.sort(byTime); errors.sort(byTime);
  return { steps, you, errors, agents };
}

export const localDay = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const startOf = f => Math.min(f.steps[0].ms, f.you[0]?.ms ?? Infinity);
const endOf = f => Math.max(f.steps.at(-1).ms, f.you.at(-1)?.ms ?? -Infinity);
export const summarise = (f, conversations) => ({ steps: f.steps.length, messages: f.you.length, agents: f.agents.length, conversations, from: localDay(startOf(f)), to: localDay(endOf(f)) });

// ---- clouds: the parts of a project ----
const KINDS = [
  ['Tests', /(^|[._-])(test|spec)s?[._-]/i], ['Pages', /\.(html?|vue|svelte|astro|[jt]sx)$/i], ['Styles', /\.(css|scss|sass|less)$/i],
  ['Notes', /\.(mdx?|txt|rst|pdf|docx?)$/i], ['Data and settings', /\.(json|ya?ml|toml|csv|xml|sql|lock|plist)$/i],
  ['Pictures and sound', /\.(png|jpe?g|gif|svg|webp|ico|mp4|mp3|wav)$/i], ['Code', /\.[a-z0-9]{1,8}$/i],
];
const REST = 'Everything else', SKIP = new Set(['node_modules', 'dist', 'build', '__pycache__', 'venv']);
export const kindOf = p => KINDS.find(k => k[1].test(path.posix.basename(p)))?.[0] ?? REST;

// Folders when the project has them (the biggest is opened up when it holds most of the work),
// kinds of file when everything lies in one folder. Names of files never become names of clouds.
export function autoAreas(steps) {
  const paths = steps.map(e => e.at).filter(Boolean);
  const inside = dir => count(paths.flatMap(p => {
    const r = dir ? (p.startsWith(`${dir}/`) ? p.slice(dir.length + 1) : '') : p, i = r.indexOf('/'), n = r.slice(0, i);
    return i > 0 && !n.startsWith('.') && !SKIP.has(n) ? [(dir ? `${dir}/` : '') + n] : [];
  }));
  let dirs = inside('');
  for (let i = 0; i < 3 && dirs.length && dirs.length < MAX_AREAS - 1; i++) {
    const [big, n] = dirs[0], subs = inside(big).slice(0, MAX_AREAS - dirs.length - 1);
    if (n * 2 < paths.length || subs.length < 2) break;
    const left = n - subs.reduce((a, s) => a + s[1], 0);
    dirs = [...subs, ...dirs.slice(1), ...(left > 0 ? [[big, left]] : [])].sort((a, b) => b[1] - a[1]);
  }
  if (dirs.length < 2) return [...count(paths.map(kindOf)).filter(k => k[0] !== REST).slice(0, MAX_AREAS - 1).map(([k]) => ({ name: k, kind: k })), { name: REST }];
  return [...dirs.slice(0, MAX_AREAS - 1).map(([d]) => ({ name: d, match: [d] })), { name: dirs.length > MAX_AREAS - 1 ? REST : 'Main files' }];
}
// Which cloud a path is in: the closest matching folder; the last cloud takes what no other does.
export function slotOf(areas) {
  return p => {
    let best = areas.length - 1, len = -1;
    areas.forEach((a, i) => {
      if (a.kind && a.kind === kindOf(p)) { best = i; len = 0; }
      for (const m of a.match ?? []) if (under(p, m) && m.length > len) { best = i; len = m.length; }
    });
    return best;
  };
}

// ---- words ----
// Commits as git's own log file has them. Only time and title are kept: a line also holds a name and an email.
export function commitTitles(root) {
  const read = (dir, only) => {
    try {
      const file = path.join(dir, '.git', 'logs', 'HEAD'), st = fs.lstatSync(file);
      if (!st.isFile() || st.size > 20 << 20) return null;
      return fs.readFileSync(file, 'utf8').split('\n').flatMap(l => {
        const [head, note] = l.split('\t'), m = /> (\d{9,11}) [+-]\d{4}$/.exec(head), t = /^commit(?: \([a-z]+\))?: (.+)$/.exec(note ?? '')?.[1];
        return m && t && (!only || t.toLowerCase().startsWith(`${only}:`)) ? [{ ms: Number(m[1]) * 1000, title: t }] : [];
      }).sort(byTime);
    } catch { return null; }
  };
  const own = read(root);
  if (own) return own;
  // A project inside a bigger repository: only the commits titled "<project>: ...".
  for (let d = path.dirname(root); d !== path.dirname(d); d = path.dirname(d)) { const r = read(d, path.basename(root).toLowerCase()); if (r) return r; }
  return [];
}
const DULL = /^(checkpoint|docs?\b|log\b|review|merge|wip|bump|chore|typo|initial commit|record|handoff|handover)|changelog|gitignore|readme|project\.md|review (fixes|round)/i;
export function cleanTitle(t) {
  let s = t.replace(/^[\w./ -]{1,40}(\([^)]*\))?!?:\s+/, '').replace(/\s*\([^)]*\)/g, '').split('; ')[0].replace(/\s+/g, ' ').trim().replace(/[.,;:]+$/, '');
  if (s.length > 84) s = `${s.slice(0, 84).replace(/\s+\S*$/, '')}…`;
  return s && s.charAt(0).toUpperCase() + s.slice(1);
}
const when = ms => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).replace(' at ', ', ');
const iso = ms => new Date(ms).toISOString();
const DOING = { [KIND.read]: 'Reading', [KIND.write]: 'Writing', [KIND.run]: 'Running and checking', [KIND.agent]: 'Handing work to agents', [KIND.ask]: 'Asking questions', [KIND.other]: 'Working' };
const spread = (l, max = 14) => { const n = Math.min(l.length, max); return Array.from({ length: n }, (_, i) => l[n === 1 ? 0 : Math.round(i * (l.length - 1) / (n - 1))]); };

export function autoStory(name, f, commits, areas = autoAreas(f.steps)) {
  const { steps } = f, slot = slotOf(areas), from = startOf(f), to = endOf(f), isNew = uniq();
  const all = commits.filter(c => c.ms >= from && c.ms <= to).map(c => ({ ms: c.ms, title: cleanTitle(c.title) })).filter(c => c.title && isNew(c.title));
  const good = all.filter(c => !DULL.test(c.title)), pool = good.length >= 4 ? good : all;
  let beats;
  if (pool.length >= 3) beats = spread(pool).map(c => ({ at: iso(c.ms), who: 'claude', area: null, title: c.title, sub: when(c.ms) }));
  else {
    // No commits to quote: one caption for each day, or each stretch of a short build, saying what went on.
    const days = new Map();
    for (const e of steps) { const d = localDay(e.ms); (days.get(d) ?? days.set(d, []).get(d)).push(e); }
    let groups = [...days.values()];
    if (groups.length < 4) { const n = Math.min(6, Math.max(1, Math.floor(steps.length / 8))); groups = Array.from({ length: n }, (_, i) => steps.slice(Math.floor(i * steps.length / n), Math.floor((i + 1) * steps.length / n))); }
    beats = spread(groups).map(g => {
      const area = areas[count(g.map(e => slot(e.at)))[0][0]].name, k = count(g.map(e => e.k))[0][0];
      return { at: iso(g[0].ms), who: k === KIND.agent ? 'agents' : 'claude', area, title: `${DOING[k]}: ${area}`, sub: `${when(g[0].ms)}, ${g.length} step${g.length === 1 ? '' : 's'}` };
    });
  }
  return { name, approved: false, auto: true, areas, opening: null, outcome: null, beats: [{ at: iso(from), who: 'you', area: null, title: 'The build starts', sub: when(from) }, ...beats] };
}

// Checks a story file. -> '' when it is fine, else the problem in plain words.
export function storyProblem(s) {
  const str = v => typeof v === 'string' && v.trim().length > 0 && v.length <= 300;
  if (!isObj(s)) return 'it is not a JSON object';
  if (!str(s.name)) return '"name" is missing';
  if (s.areas != null && (!Array.isArray(s.areas) || !s.areas.length || s.areas.length > MAX_AREAS || !s.areas.every(a => isObj(a) && str(a.name) && Array.isArray(a.match) && a.match.every(str)))) return `"areas" must be 1 to ${MAX_AREAS} items, each with a "name" and a "match" list of folders or files`;
  for (const k of ['opening', 'outcome']) {
    const p = s[k];
    if (p != null && (!isObj(p) || !str(p.title) || !Array.isArray(p.lines) || !p.lines.length || p.lines.length > 8 || !p.lines.every(str) || (p.note != null && !str(p.note)))) return `"${k}" needs a "title" and 1 to 8 "lines", each up to 300 characters`;
  }
  if (s.beats != null) {
    if (!Array.isArray(s.beats) || !s.beats.length || s.beats.length > 40) return '"beats" must be a list of 1 to 40 captions';
    for (const [i, b] of s.beats.entries()) {
      const n = `caption ${i + 1}`;
      if (!isObj(b) || typeof b.at !== 'string' || Number.isNaN(Date.parse(b.at))) return `${n}: "at" must be a date and time`;
      if (!Object.hasOwn(WHO, b.who)) return `${n}: "who" must be you, claude, agents or problem`;
      if (!str(b.title) || !str(b.sub)) return `${n}: "title" and "sub" are both needed, up to 300 characters`;
      if (b.area != null && s.areas && !s.areas.some(a => a.name === b.area)) return `${n}: "${b.area}" is not one of the areas`;
    }
  }
  return '';
}
// A story may leave out clouds or captions: the automatic ones fill the gap.
export function mergeStory(auto, s) {
  if (!s) return auto;
  return { name: s.name, approved: s.approved === true, auto: !s.beats && !s.opening && !s.outcome, areas: s.areas ?? auto.areas, beats: s.beats ?? auto.beats, opening: s.opening ?? null, outcome: s.outcome ?? null };
}

// The timeline the constellation draws. showFiles: also carry the names of the files worked on.
export function timeline(f, story, { showFiles = false } = {}) {
  const { steps, you, errors, agents } = f, slot = slotOf(story.areas), used = new Set(steps.map(e => slot(e.at)));
  const areas = story.areas.filter((_, i) => used.has(i)), pos = story.areas.map(a => areas.indexOf(a)), areaOf = p => pos[slot(p)];
  const ev = [...steps.map(e => [e.ms, e.k, areaOf(e.at), e.w]), ...you.map(e => [e.ms, KIND.you, -1, 0]), ...errors.map(e => [e.ms, KIND.error, -1, 0])].sort((a, b) => a[0] - b[0]);
  // Active time: a long pause counts as GAP_S.
  const times = [], acts = [];
  let act = 0;
  for (const [ms] of ev) {
    if (times.length) act += Math.min((ms - times.at(-1)) / 1000, GAP_S);
    if (times.at(-1) !== ms) { times.push(ms); acts.push(act); }
  }
  const activeAt = ms => {
    let a = 0, b = times.length;
    while (a < b) { const m = (a + b) >> 1; if (times[m] <= ms) a = m + 1; else b = m; }
    return a === 0 ? 0 : a === times.length ? act : acts[a - 1] + Math.min((ms - times[a - 1]) / 1000, GAP_S);
  };
  const r = x => Math.round(x * 10) / 10, names = [], nameAt = new Map(), files = [];
  if (showFiles) for (const e of steps) {
    if (!e.file) continue;
    const n = path.posix.basename(e.file);
    if (!nameAt.has(n)) { nameAt.set(n, names.length); names.push(n); }
    files.push(r(activeAt(e.ms)), areaOf(e.file), nameAt.get(n));
  }
  const ch = [];
  for (const [ms] of ev) { const d = localDay(ms); if (ch.at(-1)?.[1] !== d) ch.push([r(activeAt(ms)), d]); }
  const page = p => (p ? { title: p.title, lines: p.lines, ...(p.note ? { note: p.note } : {}) } : null);
  return {
    dur: Math.max(1, r(act)), areas: areas.map(a => a.name),
    ev: ev.flatMap(([ms, k, a, w]) => [r(activeAt(ms)), k * 100 + (a + 1) * 10 + w]),
    ag: agents.map(list => [r(activeAt(list[0].ms)), r(activeAt(list.at(-1).ms)), count(list.map(e => areaOf(e.at)))[0][0]]).sort((a, b) => a[0] - b[0]),
    beats: [...story.beats].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).map(b => [r(activeAt(Date.parse(b.at))), WHO[b.who], b.area == null ? -1 : areas.findIndex(a => a.name === b.area), b.title, b.sub]),
    ch, names, files, opening: page(story.opening), outcome: page(story.outcome),
  };
}
