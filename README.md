# Reading back AI thoughts

Your AI built an app. You saw the prompt and you saw the result. This shows you what happened in between.

**Web page and install guide:** https://anirbanjgupta-star.github.io/reading-back-ai-thoughts/

[![A replay: clouds of stars lighting up as the build goes on](preview.jpg)](https://anirbanjgupta-star.github.io/reading-back-ai-thoughts/)

It is a skill for Claude Code. It reads the recordings Claude Code already keeps on your computer and makes one HTML page, where each past build plays back as a constellation. Every step is a star. Every part of the project is a cloud. You can watch Claude move between them, call in agents, hit errors and recover.

## 1. Install Node

The skill needs [Node](https://nodejs.org/en/download) 18 or later. Check with `node --version`. If you do not have it:

| Computer | How |
|---|---|
| Mac | On [nodejs.org/en/download](https://nodejs.org/en/download), click **macOS Installer (.pkg)** and open it. Or `brew install node` |
| Windows | On the same page, click **Windows Installer (.msi)** and open it. Or `winget install OpenJS.NodeJS.LTS` |
| Linux | On the same page, choose **Linux** and follow the commands |

Then reopen your terminal and Claude Code. The [install guide](https://anirbanjgupta-star.github.io/reading-back-ai-thoughts/install.html) has every step.

## 2. Add the skill

In a terminal:

```
claude plugin marketplace add anirbanjgupta-star/reading-back-ai-thoughts
claude plugin install reading-back-ai-thoughts@reading-back-ai-thoughts
```

Or [download the zip](https://github.com/anirbanjgupta-star/reading-back-ai-thoughts/releases/latest/download/reading-back-ai-thoughts.zip), unzip it, and move the `reading-back-ai-thoughts` folder into `~/.claude/skills/`.

## 3. Use it

Start a new Claude Code session and ask:

> Show me how Claude built my projects

Or type `/reading-back-ai-thoughts` (added by hand) or `/reading-back-ai-thoughts:reading-back-ai-thoughts` (added with the commands).

The page opens with a list of your builds. Pick one and it plays. Claude then offers to write a proper story for the build you care about: the problem, the turning points and the outcome. You approve the words before they go in.

You do not need git, a README or a tidy folder. If they exist, the captions are better. If not, Claude asks you two questions, or uses automatic captions.

| Key | What it does |
|---|---|
| Space | Play or pause |
| Left, right | Previous or next caption |
| Escape | Back to the list |

## Your privacy

- Everything happens on your computer. The script and the page make no network calls.
- The page holds project and folder names, dates, step counts, captions and commit titles.
- It never holds your conversations, commands or code. File names are hidden unless you ask for them.
- The full page lists **all** your projects. To share one, ask for a page with only that project, and watch it through first.
- If you ask for a story, Claude reads the project's README and commit titles, as in any normal session.

## Good to know

- Claude Code deletes terminal conversations after 30 days by default, so older builds may be missing. Raise `cleanupPeriodDays` in `~/.claude/settings.json` to keep them longer.
- Tested on a Mac. It is written for Windows and Linux too, but nobody has confirmed that yet.
- It shows what the AI did, step by step. It does not read or show the AI's private reasoning.
- The recordings are Claude Code's own internal format, which can change. If a new version breaks this, please open an issue.
- The page needs a browser with WebGL, which every current browser has.

## Licence

[MIT](LICENSE): anyone can download it, use it, change it and share it. An independent project, not made or endorsed by Anthropic.

## If you like this

**Star this repository.** It takes one click and helps other people find it.

**Then check out [NotchTalk](https://anirbanjgupta-star.github.io/notchtalk/)**, my other free tool: a teleprompter that lives in your MacBook notch and follows your voice, so you look at the camera while you read.
