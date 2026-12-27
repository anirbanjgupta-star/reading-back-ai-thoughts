---
name: reading-back-ai-thoughts
description: Turns this computer's Claude Code and Codex recordings into one HTML page that plays each past build as a glowing 3D constellation - every step a star, every part of the project a cloud, with the prompts, agents and errors in the order they happened. Use when the user types /reading-back-ai-thoughts or asks to replay, play back, visualise or show how Claude, Codex or "the AI" built a project, to see what the AI did during a build, or to update the story or captions of such a replay. Do NOT use for summarising or searching past conversations, resuming a session, usage or cost reports, git history charts, or watching a session that is still running.
argument-hint: "[project name]"
allowed-tools: Bash(node "${CLAUDE_SKILL_DIR}/scripts/replay.mjs" *)
---

# Reading back AI thoughts

One script reads the recordings Claude Code and Codex already keep on this computer and writes one HTML page. Codex support is experimental: say so when the page contains Codex builds, and ask the user to report anything that looks wrong. The page opens with a double-click: no server, no install, no network.

Script: `node "${CLAUDE_SKILL_DIR}/scripts/replay.mjs"`. If that variable is not filled in (Codex does not know it), use the full path of the folder this SKILL.md is in. The script reads `~/.claude` and `~/.codex` and writes to `~/reading-back-ai-thoughts`: in a sandbox, ask the user to approve that. It needs Node 18 or later. If `node` is missing, say so, point to https://anirbanjgupta-star.github.io/reading-back-ai-thoughts/install.html#node and stop; installing it is the user's choice.

## 1. Make the page

```
node "${CLAUDE_SKILL_DIR}/scripts/replay.mjs" build --open
```

This plays every project found, with automatic captions, so the user sees something at once. It works with no git, no README and no particular folder layout. Large histories can take a minute or two the first time: say so before you run it, and allow up to 10 minutes.

Tell the user where the page is (`~/reading-back-ai-thoughts/replay.html`), how many projects it holds, and that file names are hidden. If `--open` did nothing, give them the path to open by hand.

If they named a project, match it to an id in the output and go to step 2 for that one. Otherwise ask which project deserves a proper story, suggesting "This folder is" if the script printed it. Automatic captions are a fine place to stop.

**When little or nothing is found:** if the script says older Codex recordings are compressed, they need Node 22.15 or later. Claude Code deletes terminal conversations after 30 days unless `cleanupPeriodDays` in `~/.claude/settings.json` says otherwise. Explain this; older builds cannot be recovered. Offer to raise the number, and change it only on their yes.

**When folders are grouped wrongly:** `--split <folder>` counts each folder inside it as its own project. Use it on every later command too.

## 2. Give one project a story

A story is an opening, captions and an ending. It is what makes a stranger care, so write it for someone who has never heard of the project.

1. Run `facts <project>`. It prints days, parts, step counts and commit titles.
2. Find out why the project exists, using whatever is there:
   - a README or similar in the project folder: read it;
   - commit titles in the facts: they say what was built when;
   - neither, or the reason is still unclear: ask the user two short questions together. *What problem did this solve, and for whom? What came out at the end?*
   - they would rather not answer: keep the automatic captions and stop here.
3. Do not open the recordings themselves. They hold private conversation, and the page promises not to use it.
4. Write the story in the chat and **wait for the user's yes**. It is their work being described, perhaps in public.

How to write it:

- **Opening:** start with the problem a real person has, not with the technology. A short title, then 2 to 4 short lines ending on what was built.
- **Captions:** 6 to 14, spread over the whole build. Each says what happened, in plain words, at a time taken from the facts. Include what went wrong; that is the interesting part.
- **Ending:** what exists now and what it changed. Lines may use `{steps}`, `{messages}`, `{agents}` and `{conversations}` for the real counts, and `**bold**`.
- State only what the facts, the README or the user told you. An invented detail in someone's own story is worse than a dull caption.
- No secrets, client names, personal data or file names unless the user asks for them.

After the yes, save it as `~/reading-back-ai-thoughts/stories/<project id>.json`:

```json
{
  "name": "Recipe Box",
  "approved": true,
  "opening": { "title": "Dinner starts with an argument", "lines": ["Six people, four diets, one kitchen.", "Recipe Box picks a meal everyone can eat."] },
  "beats": [
    { "at": "2026-03-02T18:04:00Z", "who": "you", "area": null, "title": "One sentence starts it", "sub": "Find a dinner that suits all of us" },
    { "at": "2026-03-02T19:20:00Z", "who": "problem", "area": null, "title": "The first answer is wrong", "sub": "It offers peanuts to the one person who cannot have them" }
  ],
  "outcome": { "title": "Dinner, settled", "lines": ["**{steps}** steps and {messages} messages later, the family uses it every evening."] }
}
```

- `who`: `you`, `ai`, `agents` or `problem` (turns the light red).
- `area`: a part named in `facts`, or `null`.
- `approved` is `true` only after their yes; otherwise the page says the captions are drafts.
- Optional `areas`, at most 7: `[{ "name": "Screens", "match": ["src/pages"] }, ..., { "name": "The rest", "match": [] }]`. The last one takes everything unmatched. Use it when folder names mean nothing to an outsider.
- Leave out `beats` to keep the automatic captions.

Then run `check <story file>` and `build --open`.

## 3. Before anyone else sees it

The full page lists every project on this computer. To share, make a page with only the chosen one:

```
node "${CLAUDE_SKILL_DIR}/scripts/replay.mjs" build --only <project> --open
```

Tell the user what the page contains: project and folder names, dates, step counts, captions and commit titles. It never contains conversation text, commands or code. Ask them to watch it through once before sharing. Never upload or send it yourself unless they ask.

`--show-files` adds the names of files being worked on. Use it only when the user asks, and remind them that the names will be visible.
