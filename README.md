# Active Novel Forums Skill

A Codex skill for evidence-backed research across two active Chinese web-fiction communities:

- NGA 漩涡书院: search, thread and reply collection, resumable crawls, plus guarded new-thread preflight and publication.
- 龙的天空 (Longkong): read-only search, forum indexing, thread and reply collection, and resumable crawls.

The skill keeps authenticated browser state inside local Playwright profiles. It never exports cookies or login credentials, and the bridge services bind to loopback only.

## Install

Clone the repository and copy the skill folder into your Codex skills directory:

```bash
git clone https://github.com/touensan/active-novel-forums-skill.git
cp -R active-novel-forums-skill/active-novel-forums ~/.codex/skills/
```

The collectors require local authenticated browser bridges. See [`active-novel-forums/references/runtime.md`](active-novel-forums/references/runtime.md) for Playwright installation, token files, local login, and runtime troubleshooting.

## Safety model

- Longkong integration is strictly read-only.
- NGA posting supports new threads only and requires explicit current-turn authorization, a successful preflight, and a one-shot confirmation flow.
- Replies, edits, votes, favorites, follows, messages, and account changes are intentionally unsupported.
- Crawls use small scopes, delays, and resumable outputs; CAPTCHA and access-control failures stop the workflow.

This is an unofficial community tool. Use your own accounts, respect forum rules and rate limits, and quote forum users sparingly with links to the original discussions.
