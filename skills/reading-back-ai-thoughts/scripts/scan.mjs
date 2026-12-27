// Reads Claude Code's own recordings (transcripts) in place and keeps step facts only: time, kind of
// step, and which files or folders were named. Never message text, results or reasoning.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream';
import zlib from 'node:zlib';

export const KIND = { you: 0, read: 1, write: 2, run: 3, agent: 4, ask: 5, other: 6, error: 7 };
const TOOL_KIND = {
  Read: 1, Grep: 1, Glob: 1, LS: 1, Edit: 2, Write: 2, MultiEdit: 2, NotebookEdit: 2,
  Bash: 3, PowerShell: 3, Agent: 4, Task: 4, AskUserQuestion: 5,
};
export const isObj = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
export const configDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');

// One spelling for every path: forward slashes, no worktree copy, no trailing slash. '' when unusable.
// Network paths (//server/share) are refused, so a recording can never make this computer call another.
export function tidy(p) {
  if (typeof p !== 'string' || p.length > 1000 || p.includes('\0')) return '';
  const s = p.replace(/\\/g, '/').replace(/\/\.claude\/worktrees\/[^/]+/, '');
  if (s.startsWith('//') || !/^(?:[A-Za-z]:)?\//.test(s)) return '';
  const n = path.posix.normalize(s);
  return n.length > 1 ? n.replace(/\/$/, '') : n;
}

const TOKEN = /(?:^|[\s"'=(])((?:[A-Za-z]:)?[\w.@+\\/-]*[\\/][\w.@+-]+)/g;

// The paths a step names. file: the one it worked on. at: that one first, then folders and, for a
// command, anything shaped like a path (sure: false, because "text/html" is shaped like one too).
export function pathsOf(input, cwd) {
  if (!isObj(input)) return { file: '', at: [] };
  const full = p => (typeof p !== 'string' || !p ? '' : tidy(/^(?:[A-Za-z]:)?[\\/]/.test(p) ? p : `${cwd}/${p}`));
  const file = full(input.file_path ?? input.notebook_path), at = [], seen = new Set();
  const add = (p, sure) => { if (p && !seen.has(p) && at.length < 40) { seen.add(p); at.push({ p, sure }); } };
  add(file, true);
  add(full(input.path), true);
  if (typeof input.command === 'string') for (const m of input.command.slice(0, 4000).matchAll(TOKEN)) add(full(m[1]), false);
  return { file, at };
}

// True for a message a person typed: not a tool result, a system note, a command echo or a summary.
export function isPrompt(l) {
  if (l.type !== 'user' || l.isMeta || l.isCompactSummary || l.isSidechain) return false;
  if (l.origin?.kind && l.origin.kind !== 'human') return false;
  const c = l.message?.content, typed = t => typeof t === 'string' && t.trim() !== '' && !t.startsWith('<') && !t.startsWith('[Request interrupted');
  if (typeof c === 'string') return typed(c);
  if (!Array.isArray(c) || c.some(b => b?.type === 'tool_result')) return false;
  return c.some(b => b?.type === 'text' && typed(b.text));
}

export function createScan() {
  const s = { steps: [], you: [], errors: [], cwd: '', session: '' };
  s.line = (raw, sub) => {
    // Most bytes are tool results: only their error flag matters, so most are never parsed.
    const use = raw.includes('"tool_use"'), user = raw.includes('"type":"user"');
    if (!use && !user) return;
    if (user && !use && raw.includes('"tool_result"') && !raw.includes('"is_error":true')) return;
    let l;
    try { l = JSON.parse(raw); } catch { return; }
    if (!isObj(l) || !isObj(l.message)) return;
    const ms = Date.parse(l.timestamp);
    if (Number.isNaN(ms)) return;
    const cwd = tidy(l.cwd) || s.cwd, c = l.message.content;
    s.cwd ||= cwd;
    if (typeof l.sessionId === 'string') s.session ||= l.sessionId;
    if (l.type === 'assistant' && Array.isArray(c)) {
      for (const b of c) {
        if (b?.type !== 'tool_use' || typeof b.id !== 'string') continue;
        s.steps.push({ ms, id: b.id, k: TOOL_KIND[b.name] ?? KIND.other, cwd, ...pathsOf(b.input, cwd) });
      }
    } else if (l.type === 'user') {
      if (Array.isArray(c)) for (const b of c) if (b?.type === 'tool_result' && b.is_error === true) s.errors.push({ ms, id: b.tool_use_id });
      if (!sub && isPrompt(l)) s.you.push({ ms, id: typeof l.uuid === 'string' ? l.uuid : `${ms}` });
    }
  };
  return s;
}

async function scanFile(file, scan, sub) {
  let rest = Buffer.alloc(0), from = fs.createReadStream(file, { highWaterMark: 1 << 20 });
  if (file.endsWith('.zst')) from = pipeline(from, zlib.createZstdDecompress(), () => {});   // an error also ends the loop below
  for await (const chunk of from) {
    const buf = rest.length ? Buffer.concat([rest, chunk]) : chunk;
    let at = 0, nl;
    while ((nl = buf.indexOf(10, at)) !== -1) { if (nl > at) scan.line(buf.toString('utf8', at, nl), sub); at = nl + 1; }
    rest = Buffer.from(buf.subarray(at));
  }
  if (rest.length) scan.line(rest.toString('utf8'), sub);
  return scan;
}

// Reads [{ p, sub }], six at a time. -> { scans: [{ f, scan }], unread, locked }
export async function scanAll(files, create, onProgress = () => {}) {
  const todo = [...files], scans = [];
  let done = 0, unread = 0, locked = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let f = todo.pop(); f; f = todo.pop()) {
      if (f.p.endsWith('.zst') && !zlib.createZstdDecompress) locked++;
      else try { scans.push({ f, scan: await scanFile(f.p, create(), f.sub) }); } catch { unread++; }
      onProgress(++done, files.length);
    }
  }));
  return { scans, unread, locked };
}

// Real files only: links are not followed out of the recordings folder.
export async function* walk(dir, name, depth = 0) {
  let list;
  try { list = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of list) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && depth < 6) yield* walk(p, name, depth + 1);
    else if (e.isFile() && name.test(e.name)) yield p;
  }
}

// -> { conversations: [{ main, subs, tool }], files, unread, locked }. onProgress(done, total) while reading.
export async function readConversations(root = path.join(configDir(), 'projects'), onProgress = () => {}) {
  const files = [];
  for await (const p of walk(root, /\.jsonl$/)) {
    const parts = path.relative(root, p).split(path.sep), base = path.basename(p, '.jsonl'), agent = base.startsWith('agent-');
    // <project>/<session>.jsonl, <project>/<session>/subagents/**/agent-*.jsonl, or the older <project>/agent-*.jsonl
    if (parts.length === 2) files.push({ p, sub: agent, session: agent ? '' : base });
    else if (parts.length > 3 && parts[2] === 'subagents' && agent) files.push({ p, sub: true, session: parts[1] });
  }
  const mains = new Map(), subs = new Map(), { scans, unread, locked } = await scanAll(files, createScan, onProgress);
  for (const { f, scan } of scans) {
    if (!f.sub) mains.set(f.session, scan);
    else { const id = f.session || scan.session; (subs.get(id) ?? subs.set(id, []).get(id)).push(scan); }
  }
  // Files finish reading in any order: sorted, so the same recordings always give the same page.
  const first = s => s.steps[0]?.ms ?? Infinity;
  const conversations = [...mains].sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([id, main]) => ({ tool: 'Claude Code', main, subs: (subs.get(id) ?? []).sort((a, b) => (first(a) < first(b) ? -1 : first(a) > first(b) ? 1 : 0)) }));
  return { conversations, files: files.length, unread, locked };
}
