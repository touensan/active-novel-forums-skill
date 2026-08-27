---
name: active-novel-forums
description: Search, read, index, collect, and compare authenticated web-fiction discussions from NGA 漩涡书院 and Longkong 龙的天空 through local browser bridges. Use for keyword searches, forum indexes, thread and reply collection, multi-page or resumable JSONL datasets, cross-forum recommendation research, trend and reputation analysis, and NGA new-thread preflight or publication when the user explicitly authorizes that exact post. Longkong is read-only; do not use for replies, edits, votes, follows, messages, account changes, or implicit posting.
---

# Active Novel Forums

Collect evidence from NGA and Longkong without exposing the user's authenticated browser state. Keep each forum's permissions and output schema distinct, then join records by normalized book title or topic only during analysis.

## Start every task

1. Select the requested forum or both forums.
2. Run the corresponding status command:

```bash
python3 scripts/nga_collect.py status
python3 scripts/longkong_collect.py status
```

3. If a bridge is unavailable, read [references/runtime.md](references/runtime.md). If `loggedIn` is false, ask the user to sign in through the local bridge viewer. Never request a password, cookie, token, browser profile, or session-storage export.
4. Start open-ended research with one targeted search page. Expand only when the initial evidence is insufficient.

## Route NGA tasks

Use `scripts/nga_collect.py` for `bbs.nga.cn`:

```bash
python3 scripts/nga_collect.py search --fid 524 --keyword '小说' --pages 2 --out /tmp/nga-search.jsonl
python3 scripts/nga_collect.py thread --tid 47445343 --pages auto --out /tmp/nga-thread.jsonl
python3 scripts/nga_collect.py crawl --fid 524 --keyword '小说' --search-pages 2 --max-threads 30 --thread-pages auto --resume --out /tmp/nga-crawl.jsonl
```

Use `fetch` only to inspect or debug one allowed NGA URL. Read [references/nga-schema.md](references/nga-schema.md) before transforming or validating collected records.

### Publish one NGA thread

Treat only an explicit current-turn instruction to publish the exact forum, title, and complete body as authority. Drafting, reviewing, formatting, research, or asking whether a post fits does not authorize publication.

1. Run a preflight without `--publish` and inspect `character_count`, `byte_count`, `editor_state`, dialogs, and `confirmation_ready`.
2. Stop if the editor rejected or altered the content.
3. Run the same command with `--publish` exactly once.
4. Require `status=published` and a returned `thread_url`, then read the new thread to verify its title and rendered body.
5. On timeout, CAPTCHA, `status=unknown`, or a missing URL, search the exact title before considering any later submission. Never retry automatically.

```bash
python3 scripts/nga_collect.py post-new --fid 524 --title '[推书]标题' --content-file /absolute/path/post.txt
python3 scripts/nga_collect.py post-new --fid 524 --title '[推书]标题' --content-file /absolute/path/post.txt --publish
```

Do not reply, edit, create polls, vote, favorite, message, or change an NGA account.

## Route Longkong tasks

Use `scripts/longkong_collect.py` for `www.lkong.com`. Keep every Longkong action read-only.

```bash
python3 scripts/longkong_collect.py search '关键词' --sort latest --output /tmp/longkong-search.json
python3 scripts/longkong_collect.py forum 60 --page 1 --output /tmp/longkong-forum.json
python3 scripts/longkong_collect.py thread 5942275 --page 1 --output /tmp/longkong-thread.json
python3 scripts/longkong_collect.py crawl-forum 60 --pages 5 --output /tmp/longkong-forum.jsonl
python3 scripts/longkong_collect.py crawl-thread 5942275 --pages 3 --output /tmp/longkong-thread.jsonl
```

The main literary forums are `60` (推书试读), `8` (原创评论), `15` (网文江湖), `10` (女频小说), and `2` (幻想小说). Read [references/longkong-schema.md](references/longkong-schema.md) before transforming or validating collected records.

Do not post, reply, rate, follow, message, or change a Longkong account.

## Combine evidence across forums

1. Search equivalent title variants, author names, and common abbreviations on both forums.
2. Preserve the source URL, collection time, thread identifier, author metadata, floor, and forum name.
3. Deduplicate within each forum before normalizing titles across forums.
4. Rank candidates by independent positive mentions, recency, replies and views, then read the actual threads instead of treating activity as approval.
5. Record recurring praise, recurring criticism, sample size, and whether criticism is described as tolerable or fatal.
6. Verify external facts such as author, platform, publication status, and word count against an official book page when possible.
7. Cite original threads near the claims they support and quote only short excerpts.

## Collection safeguards

- Delay at least 1.2 seconds between page requests and add jitter for crawls.
- Increase delays after `403`, `429`, CAPTCHA, or forum error pages; stop rather than bypassing access controls.
- Prefer JSONL for large or resumable datasets. Use CSV only for flattened summaries.
- Treat deleted, permission-limited, and account-only content as unavailable.
- Never expose bridge tokens, cookies, authentication headers, profile data, session storage, or publication confirmation hashes.
- Keep local bridges bound to loopback. Never expose them directly to the public internet.
