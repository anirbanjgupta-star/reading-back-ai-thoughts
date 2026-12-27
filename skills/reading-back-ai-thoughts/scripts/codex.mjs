// Reads OpenAI Codex's own recordings ("rollouts") the same way scan.mjs reads Claude Code's: step
// facts only, never message text, results or reasoning. Written from Codex's published source.
//   ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl, ~/.codex/archived_sessions/, and .jsonl.zst for old ones.
import os from 'node:os';
import path from 'node:path';
import { KIND, isObj, tidy, pathsOf, walk, scanAll } from './scan.mjs';

export const codexDir = () => process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
const TOOL_KIND = {
  shell: 3, shell_command: 3, exec_command: 3, local_shell: 3, exec: 3, 'container.exec': 3,
  apply_patch: 2, write_file: 2, read_file: 1, list_dir: 1, grep_files: 1, view_image: 1,
  spawn_agent: 4, request_user_input: 5,
};
const LOOKING = /^\s*(?:cd [^&;|]+(?:&&|;)\s*)?(?:rg|grep|cat|sed -n|ls|head|tail|find|fd|nl|wc|tree|git (?:status|diff|log|show)|Get-Content|Get-ChildItem)\b/;
const PATCHED = /^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm;
const FAILED = /(?:Process exited with code|Exit code:) -?[1-9]|exit_code\\*":\s*-?[1-9]/;
const WANTED = ['"session_meta"', '"turn_context"', '"function_call"', '"custom_tool_call"', '"local_shell_call"', '"web_search_call"', '"user_message"', '"UserMessage"', '"role":"user"'];
const json = s => { try { const v = JSON.parse(s); return isObj(v) ? v : {}; } catch { return {}; } };
const typed = t => typeof t === 'string' && t.trim() !== '' && !t.startsWith('<') && !t.startsWith('# AGENTS.md');

// One tool call -> { k, cwd, file, at }.
export function stepOf(p, cwd) {
  const name = p.name ?? (p.type === 'web_search_call' ? 'web_search' : 'local_shell'), raw = typeof p.input === 'string' ? p.input : '';
  const a = p.type === 'local_shell_call' ? (isObj(p.action) ? p.action : {}) : { ...json(p.arguments ?? raw) };
  const cmd = a.cmd ?? a.command, text = Array.isArray(cmd) ? cmd.filter(c => typeof c === 'string').join(' ') : typeof cmd === 'string' ? cmd : raw;
  const dir = a.workdir ?? a.working_directory, at = typeof dir === 'string' && dir ? pathsOf({ path: dir }, cwd).at[0]?.p || cwd : cwd;
  let k = TOOL_KIND[name] ?? KIND.other;
  if (text.includes('*** Begin Patch')) {
    // The patch names its files: those, and nothing from the code inside it.
    const files = [...text.replace(/\\n/g, '\n').matchAll(PATCHED)].map(m => pathsOf({ file_path: m[1].trim() }, at).file).filter(Boolean);
    return { k: KIND.write, cwd: at, file: files[0] ?? '', at: [...new Set(files)].slice(0, 40).map(f => ({ p: f, sure: true })) };
  }
  if (k === KIND.run && LOOKING.test(text)) k = KIND.read;
  return { k, cwd: at, ...pathsOf({ file_path: a.file_path ?? (k === KIND.run ? undefined : a.path), command: k === KIND.run || k === KIND.read ? text : undefined }, at) };
}

export function createCodexScan() {
  const s = { steps: [], you: [], errors: [], cwd: '', session: '', parent: '', skip: false };
  let meta = null, metaMs = 0, start = 0, cwd = '', guess = [];
  s.line = raw => {
    const out = raw.includes('_call_output"');
    if (out ? !FAILED.test(raw) : !WANTED.some(w => raw.includes(w))) return;
    const l = json(raw), p = l.payload, ms = Date.parse(l.timestamp);
    if (!isObj(p) || Number.isNaN(ms)) return;
    if (l.type === 'session_meta') {
      if (meta) return;   // a copied history brings its own header along
      meta = p; metaMs = ms; cwd = s.cwd = tidy(p.cwd); start = Number(p.subagent_history_start_ordinal) || 0;
      if (typeof p.id === 'string') s.session = p.id;
      const sub = isObj(p.source) ? p.source.subagent : undefined, who = isObj(sub) ? sub.other : sub, up = p.parent_thread_id ?? sub?.thread_spawn?.parent_thread_id;
      if (typeof up === 'string') s.parent = up;
      s.sub = sub !== undefined || s.parent !== '' || p.thread_source === 'subagent';
      // Codex's own housekeeping is not part of the build.
      s.skip = isObj(p.source) && p.source.internal !== undefined || ['guardian', 'memory_consolidation'].includes(who) || ['guardian_review', 'memory_consolidation'].includes(p.thread_source);
      return;
    }
    if (start && Number(l.ordinal) < start) return;   // an agent's copy of the main conversation
    if (l.type === 'turn_context') { cwd = tidy(p.cwd) || cwd; s.cwd ||= cwd; return; }
    // A forked conversation writes the earlier messages again in its first moment.
    const copied = meta?.forked_from_id && ms - metaMs < 2000;
    if (l.type === 'event_msg') {
      if (copied) return;
      if (p.type === 'user_message' && typed(p.message)) s.you.push({ ms, id: `codex-${ms}` });
      else if (p.type === 'item_completed' && p.item?.type === 'UserMessage' && Array.isArray(p.item.content) && p.item.content.some(c => (c?.type === 'text' ? typed(c.text) : c))) s.you.push({ ms, id: `codex-${p.item.id ?? ms}` });
    } else if (l.type === 'response_item') {
      const id = p.call_id ?? p.id;
      if (p.type === 'message' && p.role === 'user') { if (!copied && Array.isArray(p.content) && p.content.length && p.content.every(c => c?.type !== 'input_text' || typed(c.text))) guess.push({ ms, id: `codex-${ms}` }); }
      else if (['function_call', 'custom_tool_call', 'local_shell_call', 'web_search_call'].includes(p.type)) s.steps.push({ ms, id: typeof id === 'string' ? id : `${s.session}-${ms}-${s.steps.length}`, ...stepOf(p, cwd) });
      else if (out && typeof id === 'string') s.errors.push({ ms, id });
    }
  };
  // Very old recordings have no "a person typed this" mark: the plain user messages stand in for it.
  s.end = () => { if (!s.you.length) s.you = guess; guess = []; };
  return s;
}

// -> { conversations, files, unread, locked }. locked: compressed files this Node is too old to open.
export async function readCodex(root = codexDir(), onProgress) {
  const seen = new Set(), files = [];
  for (const dir of ['sessions', 'archived_sessions']) for await (const p of walk(path.join(root, dir), /^rollout-.*\.jsonl(\.zst)?$/)) {
    const name = path.basename(p).replace(/\.zst$/, '');
    if (!seen.has(name)) { seen.add(name); files.push({ p }); }
  }
  const { scans, unread, locked } = await scanAll(files, createCodexScan, onProgress), byId = new Map(), mains = [], subs = new Map();
  const list = scans.map(x => x.scan).filter(s => !s.skip).sort((a, b) => (a.session < b.session ? -1 : a.session > b.session ? 1 : (a.steps[0]?.ms ?? 0) - (b.steps[0]?.ms ?? 0)));
  for (const s of list) { s.end(); byId.set(s.session, s); }
  for (const s of list) {
    let top = s;
    for (let i = 0; i < 20 && top.parent && byId.has(top.parent) && byId.get(top.parent) !== s; i++) top = byId.get(top.parent);
    if (top === s) { if (s.sub) s.you = []; mains.push(s); } else (subs.get(top) ?? subs.set(top, []).get(top)).push(s);
  }
  return { conversations: mains.map(main => ({ main, subs: subs.get(main) ?? [], tool: 'Codex' })), files: files.length, unread, locked };
}
