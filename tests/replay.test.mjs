// Runs the real script on invented recordings, as a stranger's computer would have them.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { tidy, pathsOf, isPrompt } from '../skills/reading-back-ai-thoughts/scripts/scan.mjs';
import { stepOf } from '../skills/reading-back-ai-thoughts/scripts/codex.mjs';
import { createRoots, groupByProject } from '../skills/reading-back-ai-thoughts/scripts/projects.mjs';
import { cleanTitle, storyProblem, autoAreas } from '../skills/reading-back-ai-thoughts/scripts/story.mjs';

const SKILL = fileURLToPath(new URL('../skills/reading-back-ai-thoughts/', import.meta.url)), SCRIPT = path.join(SKILL, 'scripts', 'replay.mjs');
const box = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rbat-'))), home = path.join(box, 'home'), config = path.join(home, '.claude'), out = path.join(box, 'out');
after(() => fs.rmSync(box, { recursive: true, force: true }));
const SECRET = 'PRIVATE-WORDS-7731', T0 = Date.parse('2026-03-02T09:00:00Z');
let n = 0;
const line = (o, min) => JSON.stringify({ uuid: `u${++n}`, timestamp: new Date(T0 + min * 60000).toISOString(), ...o });
const said = (cwd, min, text) => line({ type: 'user', cwd, message: { role: 'user', content: text } }, min);
const did = (cwd, min, name, input) => line({ type: 'assistant', cwd, message: { role: 'assistant', content: [{ type: 'text', text: SECRET }, { type: 'thinking', thinking: SECRET }, { type: 'tool_use', id: `t${++n}`, name, input }] } }, min);
const failed = (cwd, min) => line({ type: 'user', cwd, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `t${n}`, is_error: true, content: SECRET }] } }, min);
const save = (file, lines) => { const p = path.join(config, 'projects', file); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, `${lines.join('\n')}\n`); };
const base = { PATH: process.env.PATH, HOME: home, USERPROFILE: home };   // no CODEX_HOME: an empty home
const run = (...a) => spawnSync(process.execPath, [SCRIPT, ...a, '--out', out], { encoding: 'utf8', env: { ...base, CLAUDE_CONFIG_DIR: config }, cwd: box });
const dataOf = f => JSON.parse(/id="builds">(.*?)<\/script>/s.exec(fs.readFileSync(f, 'utf8'))[1]);

// One folder of loose files, no git, no README; the folder itself no longer exists.
const flat = `${home}/Desktop/my-site`;
save('-flat/s1.jsonl', [said(flat, 0, `Build me a site ${SECRET}`), ...Array.from({ length: 30 }, (_, i) => did(flat, 1 + i, i % 3 ? 'Edit' : 'Read', { file_path: `${flat}/${['index.html', 'style.css', 'app.js', 'secret-client-name.js'][i % 4]}`, old_string: SECRET })), failed(flat, 32), did(flat, 33, 'Bash', { command: `curl -H "x: ${SECRET}" text/html` })]);
// A git repository with folders, an agent, and commit titles.
const shop = `${home}/code/shop`;
fs.mkdirSync(`${shop}/.git/logs`, { recursive: true });
fs.writeFileSync(`${shop}/.git/logs/HEAD`, ['feat: The basket works', 'Payments refuse a bad card', '</script><script>alert(1)</script> title', 'Search finds things'].map((t, i) => `0 1 Jo Doe <jo@example.com> ${Math.floor((T0 + (5 + i * 8) * 60000) / 1000)} +0000\tcommit: ${t}`).join('\n'));
save('-shop/s2.jsonl', [said(shop, 0, 'Build a shop'), ...Array.from({ length: 40 }, (_, i) => did(shop, 1 + i, 'Write', { file_path: `${shop}/src/${['cart', 'pay', 'search'][i % 3]}/f${i}.js` })), said(shop, 45, 'Now commit it'), did(shop, 46, 'Bash', { command: 'git commit -m x' })]);
save('-shop/s2/subagents/agent-a1.jsonl', [said(shop, 10, 'check'), ...Array.from({ length: 5 }, (_, i) => did(shop, 11 + i, 'Read', { file_path: `${shop}/src/pay/f${i}.js` }))]);
save('-shop/broken.jsonl', ['not json', '{"type":"user"', 'null', '[]']);

test('a stranger with no git, no README and a deleted folder still gets every build', () => {
  const r = run('build');
  assert.equal(r.status, 0, r.stderr);
  const b = dataOf(path.join(out, 'replay.html'));
  assert.deepEqual(b.map(x => x.id).sort(), ['my-site', 'shop']);
  const site = b.find(x => x.id === 'my-site');
  assert.equal(site.steps, 31); assert.equal(site.messages, 1); assert.ok(site.beats.length >= 3);
  for (const a of ['Pages', 'Styles', 'Code']) assert.ok(site.areas.includes(a), a);
  const s = b.find(x => x.id === 'shop');
  assert.equal(s.steps, 46); assert.equal(s.messages, 2); assert.equal(s.agents, 1);
  assert.ok(s.areas.includes('src/cart')); assert.ok(s.beats.some(x => x[3] === 'The basket works'));
});

test('the page holds no conversation text, commands, emails or file names, and loads nothing', () => {
  run('build');
  const html = fs.readFileSync(path.join(out, 'replay.html'), 'utf8');
  for (const s of [SECRET, 'jo@example.com', 'secret-client-name', 'Build a shop', 'git commit', home]) assert.ok(!html.includes(s), s);
  assert.ok(!html.includes('<script>alert(1)')); assert.equal(html.match(/<\/script>/g).length, 2);
  assert.match(html, /default-src 'none'/); assert.ok(!/https?:\/\//.test(html)); assert.ok(!/^\s*(import|export) /m.test(html));
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(out, 'replay.html')).mode & 0o077, 0);
});

test('file names appear only when asked, and one project gets its own page', () => {
  assert.equal(run('build', '--only', 'my-site', '--show-files').status, 0);
  const one = dataOf(path.join(out, 'replay-my-site.html'));
  assert.ok(one[0].names.includes('index.html')); assert.equal(one.length, 1);
  assert.equal(dataOf(path.join(out, 'replay.html')).length, 2);
});

test('a story is used when sound, refused with a reason when not', () => {
  const file = path.join(out, 'stories', 'shop.json'), story = { name: 'Corner Shop', approved: true, opening: { title: 'Nobody could buy', lines: ['So we fixed it.'] }, outcome: { title: 'Open', lines: ['{steps} steps'] } };
  const shopNow = () => dataOf(path.join(out, 'replay.html')).find(x => x.id === 'shop');
  fs.writeFileSync(file, JSON.stringify(story));
  assert.equal(run('check', file).status, 0); run('build');
  assert.equal(shopNow().name, 'Corner Shop'); assert.equal(shopNow().auto, false); assert.equal(shopNow().opening.title, 'Nobody could buy'); assert.ok(shopNow().beats.length > 3);
  fs.writeFileSync(file, JSON.stringify({ ...story, beats: [{ at: 'soon', who: 'you', title: 'a', sub: 'b' }] }));
  assert.match(run('check', file).stderr, /caption 1: "at"/);
  assert.match(run('build').stderr, /not used/); assert.equal(shopNow().auto, true);
});

test('facts give a story its times and titles, without names or emails', () => {
  const r = run('facts', 'shop'), f = JSON.parse(r.stdout);
  assert.equal(f.commits.length, 4); assert.equal(f.days.length, 1); assert.ok(!r.stdout.includes('jo@example.com') && !r.stdout.includes(SECRET));
});

test('mistakes are answered in plain words', () => {
  assert.match(run('build', '--only', 'nope').stderr, /No project called "nope"[\s\S]*shop/);
  assert.match(run('fly').stderr, /Unknown command/); assert.match(run('build', '--wings').stderr, /Unknown option/);
  const r = spawnSync(process.execPath, [SCRIPT, 'build', '--out', out], { encoding: 'utf8', env: { ...base, CLAUDE_CONFIG_DIR: path.join(box, 'none') } });
  assert.equal(r.status, 1); assert.match(r.stderr, /No recordings found[\s\S]*Codex/);
});

test('every build can be drawn, wide and upright, and the viewer never loses the light', async () => {
  run('build');
  // model.js is a browser file with no package.json beside it: loaded from a copy named .mjs.
  fs.copyFileSync(path.join(SKILL, 'assets', 'model.js'), path.join(box, 'model.mjs'));
  const { createModel, audit } = await import(new URL(`file://${path.join(box, 'model.mjs')}`));
  for (const b of dataOf(path.join(out, 'replay.html'))) for (const tall of [false, true]) {
    const M = createModel(b, { tall }), a = audit(M, tall ? 390 : 1280, tall ? 844 : 720, 10);
    assert.ok(M.DUR > 0 && M.points.every(Number.isFinite)); assert.equal(a.lost, 0);
  }
});

test('paths: Windows, worktrees, network drives, nonsense', () => {
  assert.equal(tidy('C:\\Users\\jo\\app\\x.js'), 'C:/Users/jo/app/x.js');
  assert.equal(tidy('/a/b/.claude/worktrees/w1/src/x'), '/a/b/src/x');
  for (const p of ['\\\\server\\share\\x', '//server/x', 'x/y', null, '/a\0b']) assert.equal(tidy(p), '');
  assert.deepEqual(pathsOf({ command: 'cat src/a.js' }, '/w').at, [{ p: '/w/src/a.js', sure: false }]);
});

test('projects: git, holding folders, --split, moved folders', () => {
  const w = tidy(path.join(box, 'w'));
  fs.mkdirSync(`${w}/mono/.git`, { recursive: true }); fs.mkdirSync(`${w}/ng/.git`, { recursive: true }); fs.writeFileSync(`${w}/ng/package.json`, '{}');
  const at = createRoots({ home: `${w}/jo`, config: `${w}/jo/.claude`, split: [`${w}/many`] });
  assert.equal(at(`${w}/mono/a/b.js`, ''), `${w}/mono`);
  assert.equal(at(`${w}/mono/Projects/one/b.js`, ''), `${w}/mono/Projects/one`); assert.equal(at(`${w}/mono/Projects/notes.md`, ''), `${w}/mono`);
  assert.equal(at(`${w}/ng/projects/lib/b.ts`, ''), `${w}/ng`);
  assert.equal(at(`${w}/jo/Desktop/site/index.html`, `${w}/jo`), `${w}/jo/Desktop/site`); assert.equal(at(`${w}/jo/notes.txt`, `${w}/jo`), '');
  assert.equal(at(`${w}/many/x/a.js`, ''), `${w}/many/x`); assert.equal(at(`${w}/jo/.claude/plans/a.md`, `${w}/jo`), ''); assert.equal(at('/usr/lib/x', `${w}/mono`), '');
  const talk = (p, ms) => ({ main: { steps: [{ ms, id: p, k: 1, cwd: '', file: p, at: [{ p, sure: true }] }], you: [], errors: [], cwd: '' }, subs: [] });
  const g = groupByProject([talk('/old/app/x', 1), talk('/new/app/x', 2)], p => p.slice(0, 8), p => p.startsWith('/new'));
  assert.deepEqual([...g.keys()], ['/new/app']); assert.equal(g.get('/new/app').length, 2);
});

test('small parts', () => {
  assert.equal(cleanTitle('feat(ui): Members tab (photo grid); more'), 'Members tab');
  assert.equal(isPrompt({ type: 'user', message: { content: '<command-name>x' } }), false); assert.equal(isPrompt({ type: 'user', message: { content: 'hi' } }), true);
  assert.equal(storyProblem({ name: 'x' }), ''); assert.match(storyProblem([]), /not a JSON/); assert.equal(autoAreas([{ at: '' }]).length, 1);
});

// ---- Codex: the record shapes are those of its published source (both history layouts) ----
const codex = path.join(box, 'codex'), api = `${home}/code/api`;
const cx = (type, payload, sec, more = {}) => JSON.stringify({ timestamp: new Date(T0 + 86400000 + sec * 1000).toISOString(), ...more, type, payload });
const call = (id, cmd, sec, cwd) => cx('response_item', { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd, ...(cwd ? { workdir: cwd } : {}) }), call_id: id }, sec);
const result = (id, code, sec) => cx('response_item', { type: 'function_call_output', call_id: id, output: `Chunk ID: 1\nProcess exited with code ${code}\nOutput:\n${SECRET}` }, sec);
const patch = (id, sec, ...f) => cx('response_item', { type: 'custom_tool_call', name: 'apply_patch', call_id: id, input: `*** Begin Patch\n${f.map(x => `*** Update File: ${x}\n@@\n-${SECRET}\n+/etc/${SECRET}`).join('\n')}\n*** End Patch` }, sec);
const roll = (id, lines, dir = 'sessions/2026/03/03') => { const d = path.join(codex, dir); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, `rollout-2026-03-03T09-00-00-${id}.jsonl`), lines.join('\n')); return path.join(d, `rollout-2026-03-03T09-00-00-${id}.jsonl`); };
const meta = (id, more = {}, sec = 0) => cx('session_meta', { id, cwd: api, source: 'cli', ...more }, sec);
const runBoth = (...a) => spawnSync(process.execPath, [SCRIPT, ...a, '--out', path.join(box, 'out2')], { encoding: 'utf8', env: { ...base, CLAUDE_CONFIG_DIR: config, CODEX_HOME: codex }, cwd: box });
const main = [meta('m1'), cx('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>x' }] }, 1), cx('event_msg', { type: 'user_message', message: `Build an API ${SECRET}` }, 2),
  ...Array.from({ length: 12 }, (_, i) => patch(`p${i}`, 10 + i, `src/${i % 2 ? 'routes' : 'models'}/f${i}.py`)), call('c1', 'rg -n thing src', 30), result('c1', 0, 31), call('c2', 'pytest tests/test_a.py', 32), result('c2', 1, 33),
  cx('response_item', { type: 'function_call', name: 'spawn_agent', arguments: '{}', call_id: 'c3' }, 34)];

test('Codex: a build plays with its steps, messages, errors and agent, and leaks nothing', () => {
  roll('m1', main);
  roll('a1', [meta('a1', { source: { subagent: { thread_spawn: { parent_thread_id: 'm1', depth: 1 } } }, subagent_history_start_ordinal: 3 }, 35), cx('response_item', { type: 'function_call', name: 'shell', arguments: '{"command":["bash","-lc","old"]}', call_id: 'zz' }, 35, { ordinal: 2 }), cx('event_msg', { type: 'user_message', message: 'task' }, 36, { ordinal: 3 }), call('d1', 'cat src/models/f0.py', 37), patch('d2', 38, 'src/models/f0.py')]);
  roll('g1', [meta('g1', { source: { subagent: { other: 'guardian' } } }), call('e1', 'ls', 50)]);
  roll('f1', [meta('f1', { forked_from_id: 'm1' }, 100), cx('event_msg', { type: 'user_message', message: 'Build an API' }, 100), patch('p0', 100, 'src/models/f0.py'), cx('event_msg', { type: 'item_completed', item: { type: 'UserMessage', id: 'i1', content: [{ type: 'text', text: 'Now docs' }] } }, 160), patch('h1', 170, `${api}/docs/a.md`)], 'archived_sessions');
  const r = runBoth('build'); assert.equal(r.status, 0, r.stderr);
  const html = fs.readFileSync(path.join(box, 'out2', 'replay.html'), 'utf8'), b = dataOf(path.join(box, 'out2', 'replay.html')), a = b.find(x => x.id === 'api');
  assert.deepEqual([a.steps, a.messages, a.agents, a.conversations, a.tools], [18, 2, 1, 2, ['Codex']]);
  assert.equal(a.ev.filter((v, i) => i % 2 && Math.floor(v / 100) === 7).length, 1);
  assert.ok(a.areas.includes('src/models') && a.areas.includes('src/routes')); assert.ok(a.dur < 400);
  assert.deepEqual(b.find(x => x.id === 'shop').tools, ['Claude Code']);
  for (const s of [SECRET, home, 'pytest']) assert.ok(!html.includes(s), s);
  assert.ok(html.includes("'Follow the AI'") && !html.includes("'Follow Claude'"));
});

test('Codex: compressed recordings are read, or named when Node is too old', { skip: !zlib.zstdCompressSync }, () => {
  const p = path.join(codex, 'sessions/2026/03/03/rollout-2026-03-03T09-00-00-m1.jsonl');
  fs.writeFileSync(`${p}.zst`, zlib.zstdCompressSync(fs.readFileSync(p))); fs.rmSync(p);
  assert.match(runBoth('list').stdout, /api  \(18 steps, 2 messages, 1 agents.*Codex\)/);
  fs.writeFileSync(`${p}.zst`, 'broken'); const r = runBoth('list'); assert.equal(r.status, 0); assert.match(r.stdout, /1 recordings could not be read/);
});

test('Codex: the shapes a step can take', () => {
  const f = (name, args) => stepOf({ type: 'function_call', name, arguments: JSON.stringify(args) }, '/w');
  assert.deepEqual([f('shell', { command: ['bash', '-lc', 'npm test'] }).k, f('shell_command', { command: 'cd a && ls' }).k, f('spawn_agent', {}).k, f('update_plan', {}).k], [3, 1, 4, 6]);
  assert.equal(f('exec_command', { cmd: 'cat x/y.js', workdir: 'sub' }).at[0].p, '/w/sub/x/y.js');
  assert.equal(f('exec_command', { cmd: "apply_patch <<'E'\n*** Begin Patch\n*** Add File: n/a.js\n+see /etc/passwd\n*** End Patch\nE" }).at.length, 1);
  assert.equal(stepOf({ type: 'custom_tool_call', name: 'exec', input: 'await tools.apply_patch("*** Begin Patch\\n*** Add File: n/a.js\\n+x")' }, '/w').file, '/w/n/a.js');
  assert.equal(stepOf({ type: 'local_shell_call', action: { command: ['rg', 'x'] } }, '/w').k, 1);
  for (const p of [{ type: 'function_call', arguments: '[1' }, { type: 'custom_tool_call', input: 5 }, { type: 'web_search_call' }]) assert.equal(typeof stepOf(p, '').k, 'number');
});
