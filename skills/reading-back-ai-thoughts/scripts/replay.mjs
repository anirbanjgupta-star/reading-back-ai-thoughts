#!/usr/bin/env node
// reading-back-ai-thoughts: turns this computer's Claude Code and Codex recordings into one HTML page.
// Needs Node 18 or later and nothing else. Makes no network call and changes no recording.
//   build  [--only a,b] [--show-files] [--open]   make the page (the default)
//   list                                          the projects found
//   facts  <project>                              what a story can be written from
//   check  <story.json>                           is this story file usable?
// Everywhere: --out <folder>, --split <folder> (each folder in it is a project; may be repeated).
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readConversations, configDir, tidy } from './scan.mjs';
import { readCodex, codexDir } from './codex.mjs';
import { createRoots, groupByProject, idsFor, titleOf } from './projects.mjs';
import { autoStory, commitTitles, flatten, localDay, mergeStory, slotOf, storyProblem, summarise, timeline } from './story.mjs';

const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets');
const MIN_STEPS = 15;   // fewer than this is a question, not a build
const stop = m => { console.error(m); process.exit(1); };

export function readArgs(argv) {
  const o = { cmd: 'build', out: path.join(os.homedir(), 'reading-back-ai-thoughts'), split: [], only: null, showFiles: false, open: false, rest: [] };
  const a = [...argv];
  if (a[0] && !a[0].startsWith('-')) o.cmd = a.shift();
  const value = k => { const v = a.shift(); if (!v || v.startsWith('--')) throw new Error(`${k} needs a value.`); return v; };
  while (a.length) {
    const k = a.shift();
    if (k === '--out') o.out = path.resolve(value(k));
    else if (k === '--split') o.split.push(path.resolve(value(k)));
    else if (k === '--only') o.only = value(k).split(',').map(s => s.trim()).filter(Boolean);
    else if (k === '--show-files') o.showFiles = true;
    else if (k === '--open') o.open = true;
    else if (k.startsWith('-')) throw new Error(`Unknown option ${k}.`);
    else o.rest.push(k);
  }
  return o;
}

// Every project with enough steps, newest first.
export async function findProjects({ split = [], onProgress } = {}) {
  const read = [await readConversations(undefined, onProgress), await readCodex(undefined, onProgress)], sum = k => read.reduce((a, r) => a + r[k], 0);
  const conversations = read.flatMap(r => r.conversations);
  const groups = groupByProject(conversations, createRoots({ split })), ids = idsFor([...groups.keys()]), all = [];
  for (const [root, parts] of groups) { const f = flatten(parts, root); if (f.steps.length) all.push({ id: ids.get(root), root, f, tools: [...new Set(parts.map(x => x.tool))].sort(), ...summarise(f, parts.length) }); }
  const projects = all.filter(p => p.steps >= MIN_STEPS).sort((a, b) => (a.to < b.to ? 1 : a.to > b.to ? -1 : b.steps - a.steps));
  return { projects, small: all.length - projects.length, files: sum('files'), unread: sum('unread'), locked: sum('locked') };
}

const storyFile = (out, id) => path.join(out, 'stories', `${id}.json`);
function readStory(file) {
  try { const s = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')), problem = storyProblem(s); return problem ? { problem } : { story: s }; }
  catch (e) { return e.code === 'ENOENT' ? {} : { problem: e instanceof SyntaxError ? 'it is not valid JSON' : 'it could not be read' }; }
}

// The whole page as one string: styles, player and data inside, nothing loaded from anywhere.
export function pageOf(builds) {
  const read = f => fs.readFileSync(path.join(ASSETS, f), 'utf8');
  // The player is shared with another app, where the light is always Claude.
  const bare = s => s.replace("'Follow Claude'", "'Follow the AI'").replace(/^import .*$/gm, '').replace(/^export (?=const|function)/gm, '');
  const code = `${bare(read('model.js'))}\n${bare(read('player.js'))}\n${read('page.js')}`, css = `${read('page.css')}\n${read('player.css')}`;
  const hash = s => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
  // "<" is written as \u003c, so no name or caption can end the data block early.
  const data = JSON.stringify(builds).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${hash(code)}; style-src ${hash(css)}; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#02050b">
<title>Reading back AI thoughts</title>
<style>${css}</style>
</head>
<body>
<main id="app"></main>
<div id="stage" hidden></div>
<noscript>This page needs JavaScript.</noscript>
<script type="application/json" id="builds">${data}</script>
<script type="module">${code}</script>
</body>
</html>
`;
}

export function buildOf(p, story, opts) {
  const auto = autoStory(titleOf(p.root), p.f, commitTitles(p.root)), s = mergeStory(auto, story);
  const { id, tools, steps, messages, agents, conversations, from, to } = p;
  return { id, name: s.name, approved: s.approved, auto: s.auto, tools, steps, messages, agents, conversations, from, to, ...timeline(p.f, s, opts) };
}

const row = p => `${p.id}  (${p.steps} steps, ${p.messages} messages, ${p.agents} agents, ${p.from} to ${p.to}, ${p.tools.join(' and ')})`;
const choices = projects => projects.map(p => `  ${p.id}`).join('\n');

function facts(p) {
  const commits = commitTitles(p.root), auto = autoStory(titleOf(p.root), p.f, commits), slot = slotOf(auto.areas), days = new Map();
  for (const e of p.f.steps) {
    const k = localDay(e.ms), d = days.get(k) ?? days.set(k, { day: k, first: new Date(e.ms).toISOString(), last: '', steps: 0, byAgents: 0, failed: 0, areas: {} }).get(k), a = auto.areas[slot(e.at)].name;
    d.steps++; d.byAgents += e.w; d.last = new Date(e.ms).toISOString(); d.areas[a] = (d.areas[a] ?? 0) + 1;
  }
  for (const e of p.f.errors) { const d = days.get(localDay(e.ms)); if (d) d.failed++; }
  const [from, to] = [p.f.steps[0].ms, p.f.steps.at(-1).ms], kept = commits.filter(c => c.ms >= from && c.ms <= to);
  return {
    id: p.id, folder: p.root, folderStillThere: fs.existsSync(p.root), tools: p.tools, steps: p.steps, messages: p.messages, agents: p.agents, conversations: p.conversations, from: p.from, to: p.to,
    areas: auto.areas.map(a => a.name), days: [...days.values()],
    commits: kept.slice(-200).map(c => ({ at: new Date(c.ms).toISOString(), title: c.title })), commitsLeftOut: Math.max(0, kept.length - 200),
  };
}

async function main() {
  let o;
  try { o = readArgs(process.argv.slice(2)); } catch (e) { stop(e.message); }
  if (!['build', 'list', 'facts', 'check'].includes(o.cmd)) stop(`Unknown command "${o.cmd}". Use build, list, facts or check.`);
  if (o.cmd === 'check') {
    if (!o.rest[0]) stop('Name the story file to check.');
    const { story, problem } = readStory(path.resolve(o.rest[0]));
    if (!story) stop(`This story cannot be used: ${problem ?? 'the file does not exist'}.`);
    return console.log(`Story fine: ${story.name}, ${story.beats?.length ?? 'automatic'} captions, ${story.opening ? 'an' : 'no'} opening, ${story.outcome ? 'an' : 'no'} ending, ${story.approved === true ? 'approved' : 'NOT marked approved'}.`);
  }
  let shown = 0;
  const { projects, small, files, unread, locked } = await findProjects({ split: o.split, onProgress: (n, all) => { if (n === 1) shown = 0; if (all > 100 && n / all >= shown + .25) { shown = Math.floor(n / all * 4) / 4; console.error(`Read ${n} of ${all} recordings`); } } });
  const old = locked ? `${locked} older Codex recordings are compressed: reading them needs Node 22.15 or later (this is ${process.versions.node}).` : '';
  if (!files) stop(`No recordings found. Looked for Claude Code in ${path.join(configDir(), 'projects')} and for Codex in ${path.join(codexDir(), 'sessions')}.`);
  if (!projects.length) stop(`Read ${files} recordings, but no project has ${MIN_STEPS} steps or more yet. ${old}`);
  const find = id => projects.find(p => p.id === id) ?? stop(`No project called "${id}". The projects are:\n${choices(projects)}`);
  if (o.cmd === 'facts') {
    if (!o.rest[0]) stop(`Name a project:\n${choices(projects)}`);
    return console.log(JSON.stringify(facts(find(o.rest[0])), null, 1));
  }
  const tail = [small ? `${small} smaller folders left out (under ${MIN_STEPS} steps).` : '', unread ? `${unread} recordings could not be read.` : '', old].filter(Boolean).join(' ');
  const here = tidy(process.cwd()), current = projects.find(p => here === p.root || here.startsWith(`${p.root}/`));
  if (o.cmd === 'list') return console.log([...projects.map(row), tail, current ? `This folder is: ${current.id}` : ''].filter(Boolean).join('\n'));

  const chosen = o.only ? o.only.map(find) : projects, without = [];
  const builds = chosen.map(p => {
    const { story, problem } = readStory(storyFile(o.out, p.id));
    if (problem) console.error(`Story for ${p.id} not used: ${problem}. Automatic captions instead.`);
    if (!story) without.push(p.id);
    return buildOf(p, story, { showFiles: o.showFiles });
  });
  // A page for some projects gets its own name, so it never replaces the page with all of them.
  const file = path.join(o.out, o.only ? `replay-${o.only.join('-').slice(0, 80)}.html` : 'replay.html');
  fs.mkdirSync(path.join(o.out, 'stories'), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, pageOf(builds), { mode: 0o600 });
  console.log([`Page: ${file}`, `${builds.length} project${builds.length === 1 ? '' : 's'}, ${(fs.statSync(file).size / 1048576).toFixed(1)} MB. File names ${o.showFiles ? 'SHOWN' : 'hidden'}.`, ...chosen.map(row), tail, without.length ? `Automatic captions only: ${without.join(', ')}` : '', current ? `This folder is: ${current.id}` : ''].filter(Boolean).join('\n'));
  if (o.open) {
    const [c, a] = process.platform === 'darwin' ? ['open', [file]] : process.platform === 'win32' ? ['explorer.exe', [file]] : ['xdg-open', [file]];
    spawn(c, a, { stdio: 'ignore', detached: true }).on('error', () => console.error('Could not open it; open the page by hand.')).unref();
  }
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
