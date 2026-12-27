// Works out which project each step belongs to, for any folder layout:
// - a file belongs to the nearest git repository above it;
// - without git, to the folder the AI was started in; when that is only a holding folder
//   (home, Desktop, Documents...), to the folder inside it;
// - a repository that only holds a "Projects" folder, or a folder named with --split, counts each
//   folder in it as a project of its own.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tidy, configDir } from './scan.mjs';
import { codexDir } from './codex.mjs';

const HOLDING = new Set(['desktop', 'documents', 'downloads', 'code', 'dev', 'src', 'projects', 'repos', 'work', 'workspace', 'github', 'developer', 'sites']);
export const under = (p, dir) => p === dir || p.startsWith(dir.endsWith('/') ? dir : `${dir}/`);

export function createRoots({ split = [], home = tidy(os.homedir()), config = [configDir(), codexDir()] } = {}) {
  // The tools' own folders are nobody's project, except the working copies of a project Codex keeps there.
  const own = [config].flat().map(tidy).filter(Boolean), ours = p => own.some(c => under(p, c) && !under(p, `${c}/worktrees`));
  const repos = new Map(), holders = new Map(), splits = split.map(tidy).filter(Boolean);
  const stat = p => { try { return fs.lstatSync(p); } catch { return null; } };
  const holding = d => d === home || d === '/' || /^[A-Za-z]:\/?$/.test(d) || (path.posix.dirname(d) === home && HOLDING.has(path.posix.basename(d).toLowerCase()));

  // The repository a folder is in, or ''. A linked worktree counts as its main repository.
  function repoOf(dir) {
    if (repos.has(dir)) return repos.get(dir);
    const up = path.posix.dirname(dir), st = holding(dir) ? null : stat(`${dir}/.git`);
    let out = '';
    if (st?.isDirectory()) out = dir;
    else if (st?.isFile() && st.size < 4096) {
      try { out = tidy(/^gitdir: (.+)[\\/]\.git[\\/]worktrees[\\/][^\\/]+\s*$/.exec(fs.readFileSync(`${dir}/.git`, 'utf8'))?.[1]); } catch { /* look further up */ }
    }
    if (!out && up !== dir) out = repoOf(up);
    repos.set(dir, out);
    return out;
  }
  // A repository with its own package.json is one project, whatever its folders are called.
  const holdsProjects = root => { if (!holders.has(root)) holders.set(root, !stat(`${root}/package.json`)); return holders.get(root); };
  const child = (p, dir) => { const n = p.slice(dir.length).replace(/^\//, '').split('/')[0]; return n && !n.startsWith('.') ? `${dir.replace(/\/$/, '')}/${n}` : ''; };

  // The project folder of a path, or '' when it is outside every project. isDir: the path is a folder.
  return function rootOf(p, cwd, isDir = false) {
    if (!p || ours(p)) return '';
    for (const s of splits) if (under(p, s)) { const c = child(p, s); return c && (isDir || c !== p) ? c : ''; }
    let root = repoOf(isDir ? p : path.posix.dirname(p)) || (cwd && under(p, cwd) ? repoOf(cwd) || cwd : '');
    if (!root) return '';
    for (let i = 0; i < 3 && holding(root); i++) {
      root = child(p, root);
      if (!root || (!isDir && root === p)) return '';
    }
    if (holding(root)) return '';
    const m = /^\/[Pp]rojects\/([^/.][^/]*)(?=\/|$)/.exec(p.slice(root.length));
    return m && holdsProjects(root) && (isDir || p.length > root.length + m[0].length) ? root + m[0] : root;
  };
}

// A project whose folder is gone, while one with the same name exists: the folder was moved.
// -> Map(old root -> new root), nested projects included.
export function movedRoots(roots, exists = p => fs.existsSync(p)) {
  const here = roots.filter(exists), out = new Map();
  for (const r of roots) {
    if (here.includes(r)) continue;
    const same = here.filter(h => path.posix.basename(h).toLowerCase() === path.posix.basename(r).toLowerCase());
    if (same.length === 1) out.set(r, same[0]);
  }
  return out;
}

// Puts every conversation with the project most of its steps name. -> Map(root -> [{ main, agents, cut, tool }])
export function groupByProject(conversations, rootOf, exists) {
  const out = new Map(), roots = new Set();
  for (const { main, subs } of conversations) for (const s of [main, ...subs]) for (const e of s.steps) {
    e.named = e.at.map(({ p, sure }) => ({ root: rootOf(p, e.cwd), p, sure })).filter(x => x.root);
    for (const x of e.named) roots.add(x.root);
  }
  for (const { main } of conversations) { main.home = rootOf(main.cwd, main.cwd, true); if (main.home) roots.add(main.home); }
  const moved = movedRoots([...roots], exists), now = r => moved.get(r) ?? r;
  const place = scan => {
    const c = new Map();
    for (const e of scan.steps) {
      for (const x of e.named) if (moved.has(x.root)) { x.was = x.p; x.p = now(x.root) + x.p.slice(x.root.length); x.root = now(x.root); }
      e.roots = [...new Set(e.named.map(x => x.root))];
      for (const r of e.roots) c.set(r, (c.get(r) ?? 0) + 1);
    }
    return c;
  };
  for (const { main, subs, tool } of conversations) {
    const total = place(main), each = subs.map(s => [s, place(s)]);
    for (const [, c] of each) for (const [r, n] of c) total.set(r, (total.get(r) ?? 0) + n);
    const ranked = [...total].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    // Work on one project also touches the notes and scripts around it: the project wins over its holder.
    const inner = ranked.slice(1).find(([r, n]) => under(r, ranked[0][0]) && n * 4 >= ranked[0][1]);
    const root = (inner ?? ranked[0])?.[0] || now(main.home);
    if (!root || !main.steps.length) continue;
    const agents = each.filter(([s, c]) => s.steps.length && (c.has(root) || !c.size)).map(x => x[0]);
    // Later turns that moved on to another project are other work: cut at the message that starts them.
    const all = [main, ...agents].flatMap(s => s.steps), other = e => e.roots.some(r => !under(root, r));
    let last = -Infinity, next = Infinity;
    for (const e of all) if (e.roots.includes(root) && e.ms > last) last = e.ms;
    for (const e of all) if (e.ms > last && other(e) && e.ms < next) next = e.ms;
    const cut = next === Infinity ? Infinity : main.you.map(y => y.ms).filter(ms => ms > last && ms <= next).sort((a, b) => a - b)[0] ?? next;
    (out.get(root) ?? out.set(root, []).get(root)).push({ main, agents: agents.filter(a => a.steps[0].ms < cut), cut, tool });
  }
  return out;
}

const CAPS = new Set(['ai', 'api', 'ui', 'ar', 'vr', 'ios', 'cli']);
export const titleOf = root => path.posix.basename(root).split(/[-_\s]+/).filter(Boolean).map(w => (CAPS.has(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
export const slugOf = root => path.posix.basename(root).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'project';

// Folder -> short id, unique and the same on every run (a repeated name takes its parent's name too).
export function idsFor(roots) {
  const out = new Map(), used = new Set(), slugs = roots.map(slugOf), twice = new Set(slugs.filter((s, i) => slugs.indexOf(s) !== i));
  for (const r of [...roots].sort()) {
    const base = twice.has(slugOf(r)) ? `${slugOf(path.posix.dirname(r))}-${slugOf(r)}` : slugOf(r);
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id); out.set(r, id);
  }
  return out;
}
