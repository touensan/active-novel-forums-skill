#!/usr/bin/env python3
"""Read-only Longkong collector backed by the authenticated local browser bridge."""

from __future__ import annotations

import argparse
import datetime as dt
import html as html_lib
import json
import os
import random
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

BRIDGE = os.environ.get("LONGKONG_BRIDGE_URL", "http://127.0.0.1:4318").rstrip("/")
ENV_FILE = Path.home() / ".config" / "active-novel-forums" / "longkong.env"
BASE = "https://www.lkong.com"


def utc_now():
    return dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")


def iso_ms(value):
    if not value:
        return None
    return dt.datetime.fromtimestamp(value / 1000, dt.timezone.utc).isoformat().replace("+00:00", "Z")


def bridge_token():
    value = os.environ.get("LONGKONG_BRIDGE_TOKEN")
    if value:
        return value
    if ENV_FILE.exists():
        for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
            if line.startswith("LONGKONG_BRIDGE_TOKEN="):
                return line.split("=", 1)[1].strip()
    raise RuntimeError("Longkong bridge token is not configured")


def request_json(url, payload=None, headers=None):
    data = None if payload is None else json.dumps(payload, ensure_ascii=False).encode()
    req = urllib.request.Request(url, data=data, headers=headers or {})
    if data is not None:
        req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=45) as response:
        return json.loads(response.read())


def status():
    return request_json(f"{BRIDGE}/status")


def fetch_page(url):
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https" or not (parsed.hostname == "lkong.com" or parsed.hostname.endswith(".lkong.com")):
        raise ValueError("only HTTPS lkong.com URLs are allowed")
    result = request_json(f"{BRIDGE}/internal/fetch", {"url": url, "mode": "html"}, {"X-Longkong-Bridge-Token": bridge_token()})
    if "html" not in result:
        raise RuntimeError("bridge did not return HTML")
    return result


def next_data(document):
    match = re.search(r'<script id="__NEXT_DATA__" type="application/json">(.*?)</script>', document, re.S)
    if not match:
        raise RuntimeError("Longkong page has no __NEXT_DATA__ payload")
    return json.loads(html_lib.unescape(match.group(1)))


def flatten_editor(value):
    if not value:
        return ""
    try:
        value = json.loads(value) if isinstance(value, str) else value
    except json.JSONDecodeError:
        return re.sub(r"\s+", " ", str(value)).strip()

    def walk(node):
        if isinstance(node, list):
            return "".join(walk(item) for item in node)
        if not isinstance(node, dict):
            return str(node or "")
        rendered = str(node.get("text", "")) + walk(node.get("children", []))
        if node.get("type") == "link" and node.get("url"):
            rendered = f"{rendered} ({node['url']})"
        return rendered

    blocks = []
    for block in value if isinstance(value, list) else [value]:
        line = walk(block).strip()
        if line:
            blocks.append(line)
    return "\n".join(blocks)


def normalize_thread(item, page=None):
    author = item.get("author") or {}
    return {
        "record_type": "thread_index", "tid": item.get("tid"), "fid": item.get("fid"), "title": item.get("title"),
        "author": author.get("name"), "author_id": author.get("uid"), "posted_at": iso_ms(item.get("dateline")),
        "last_post_at": iso_ms(item.get("lastpost")), "replies": item.get("replies"), "views": item.get("views"),
        "tags": [tag.get("name") for tag in item.get("tags") or []], "status": item.get("status"),
        "url": f"{BASE}/thread/{item.get('tid')}", "forum_page": page, "collected_at": utc_now(),
    }


def forum(fid, page):
    query = "" if page == 1 else f"?page={page}"
    result = fetch_page(f"{BASE}/forum/{fid}{query}")
    props = next_data(result["html"])["props"]["pageProps"]
    if props.get("error"):
        raise RuntimeError(props["error"])
    return {"fid": fid, "page": page, "url": result["url"], "threads": [normalize_thread(item, page) for item in props.get("threads", [])], "collected_at": utc_now()}


def normalize_post(item):
    user = item.get("user") or {}
    ratings = item.get("rate") or []
    return {
        "pid": item.get("pid"), "floor": item.get("lou"), "author": user.get("name"), "author_id": user.get("uid"),
        "posted_at": iso_ms(item.get("dateline")), "edited_at": iso_ms(item.get("editTime")), "text": flatten_editor(item.get("content")),
        "rating_total": sum(r.get("num") or 0 for r in ratings),
        "ratings": [{"user": (r.get("user") or {}).get("name"), "num": r.get("num"), "reason": r.get("reason")} for r in ratings],
    }


def thread(tid, page):
    query = "" if page == 1 else f"?page={page}"
    result = fetch_page(f"{BASE}/thread/{tid}{query}")
    props = next_data(result["html"])["props"]["pageProps"]
    if props.get("error"):
        raise RuntimeError(props["error"])
    source = props.get("source") or {}
    raw_thread = source.get("thread") or {}
    meta = normalize_thread(raw_thread)
    meta["forum"] = (raw_thread.get("forum") or {}).get("name")
    return {"thread": meta, "page": page, "posts": [normalize_post(item) for item in source.get("posts") or []], "collected_at": utc_now()}


class SearchParser(HTMLParser):
    def __init__(self):
        super().__init__(); self.depth = 0; self.in_item = False; self.item_depth = 0; self.href = None; self.parts = []; self.results = []

    def handle_starttag(self, tag, attrs):
        self.depth += 1
        attrs = dict(attrs)
        if tag == "div" and "item" in attrs.get("class", "").split() and not self.in_item:
            self.in_item, self.item_depth, self.href, self.parts = True, self.depth, None, []
        if self.in_item and tag == "a" and re.fullmatch(r"/thread/\d+", attrs.get("href", "")):
            self.href = attrs["href"]

    def handle_data(self, data):
        if self.in_item:
            self.parts.append(data)

    def handle_endtag(self, tag):
        if self.in_item and tag == "div" and self.depth == self.item_depth:
            if self.href:
                text = " ".join("".join(self.parts).split())
                self.results.append({"tid": int(self.href.rsplit("/", 1)[1]), "url": BASE + self.href, "text": text})
            self.in_item = False
        self.depth -= 1


def search(keyword, sort):
    path = urllib.parse.quote(keyword, safe="")
    result = fetch_page(f"{BASE}/search/thread/{path}?sort={urllib.parse.quote(sort)}")
    parser = SearchParser(); parser.feed(result["html"])
    return {"keyword": keyword, "sort": sort, "url": result["url"], "results": parser.results, "collected_at": utc_now()}


def write_json(value, output=None):
    rendered = json.dumps(value, ensure_ascii=False, indent=2)
    if output:
        path = Path(output); path.parent.mkdir(parents=True, exist_ok=True); path.write_text(rendered + "\n", encoding="utf-8")
    else:
        print(rendered)


def append_jsonl(path, records, key):
    path.parent.mkdir(parents=True, exist_ok=True)
    seen = set()
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            try:
                seen.add(str(json.loads(line).get(key)))
            except json.JSONDecodeError:
                pass
    added = 0
    with path.open("a", encoding="utf-8") as handle:
        for record in records:
            value = str(record.get(key))
            if value not in seen:
                handle.write(json.dumps(record, ensure_ascii=False) + "\n"); seen.add(value); added += 1
    return added


def main():
    parser = argparse.ArgumentParser(description=__doc__); sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("status")
    p = sub.add_parser("search"); p.add_argument("keyword"); p.add_argument("--sort", default="latest", choices=["latest", "relevance"]); p.add_argument("--output")
    p = sub.add_parser("forum"); p.add_argument("fid", type=int); p.add_argument("--page", type=int, default=1); p.add_argument("--output")
    p = sub.add_parser("thread"); p.add_argument("tid", type=int); p.add_argument("--page", type=int, default=1); p.add_argument("--output")
    for name in ("crawl-forum", "crawl-thread"):
        p = sub.add_parser(name); p.add_argument("target", type=int); p.add_argument("--pages", type=int, default=1); p.add_argument("--start-page", type=int, default=1); p.add_argument("--delay", type=float, default=1.2); p.add_argument("--output", required=True)
    args = parser.parse_args()
    try:
        if args.command == "status": write_json(status()); return
        if args.command == "search": write_json(search(args.keyword, args.sort), args.output); return
        if args.command == "forum": write_json(forum(args.fid, args.page), args.output); return
        if args.command == "thread": write_json(thread(args.tid, args.page), args.output); return
        output = Path(args.output); total = 0
        for offset in range(args.pages):
            page = args.start_page + offset
            if args.command == "crawl-forum":
                total += append_jsonl(output, forum(args.target, page)["threads"], "tid")
            else:
                result = thread(args.target, page); records = []
                for post in result["posts"]:
                    post.update({"record_type": "post", "tid": args.target, "thread_title": result["thread"].get("title"), "thread_url": result["thread"].get("url"), "page": page, "collected_at": result["collected_at"]}); records.append(post)
                total += append_jsonl(output, records, "pid")
            if offset + 1 < args.pages:
                time.sleep(max(1.2, args.delay) + random.uniform(0.05, 0.35))
        print(json.dumps({"output": str(output), "added": total}, ensure_ascii=False))
    except (RuntimeError, ValueError, urllib.error.URLError) as exc:
        print(f"error: {exc}", file=sys.stderr); raise SystemExit(1)


if __name__ == "__main__":
    main()
