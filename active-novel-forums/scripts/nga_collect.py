#!/usr/bin/env python3
"""NGA forum collector and explicitly authorized new-thread publisher."""

import argparse
import hashlib
import json
import os
import random
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode

import requests


DEFAULT_BRIDGE = os.environ.get("NGA_BRIDGE_URL", "http://127.0.0.1:4317").rstrip("/")
DEFAULT_ENV_FILE = Path.home() / ".config" / "active-novel-forums" / "nga.env"


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def load_bridge_token():
    token = os.environ.get("NGA_BRIDGE_TOKEN", "").strip()
    if token:
        return token
    try:
        for line in DEFAULT_ENV_FILE.read_text(encoding="utf-8").splitlines():
            if line.startswith("NGA_BRIDGE_TOKEN="):
                return line.split("=", 1)[1].strip()
    except OSError:
        pass
    raise RuntimeError("NGA bridge token is unavailable")


class Bridge:
    def __init__(self, base_url=DEFAULT_BRIDGE, timeout=60):
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.session = requests.Session()
        self.token = load_bridge_token()

    def status(self):
        response = self.session.get(f"{self.base_url}/status", timeout=10)
        response.raise_for_status()
        return response.json()

    def fetch(self, url, mode):
        response = self.session.post(
            f"{self.base_url}/internal/fetch",
            headers={"X-NGA-Bridge-Token": self.token},
            json={"url": url, "mode": mode},
            timeout=self.timeout,
        )
        response.raise_for_status()
        return response.json()

    def post_new(self, fid, title, content, publish=False):
        title = title.strip()
        payload_hash = hashlib.sha256(f"{title}\0{content}".encode("utf-8")).hexdigest()
        response = self.session.post(
            f"{self.base_url}/internal/post-new",
            headers={"X-NGA-Bridge-Token": self.token},
            json={
                "fid": int(fid),
                "title": title,
                "content": content,
                "publish": bool(publish),
                "confirm_hash": payload_hash if publish else None,
            },
            timeout=max(self.timeout, 75),
        )
        response.raise_for_status()
        return response.json()


class JsonlOutput:
    def __init__(self, path, resume=False):
        self.path = Path(path) if path else None
        self.seen = set()
        if self.path and resume and self.path.exists():
            with self.path.open("r", encoding="utf-8") as handle:
                for line in handle:
                    try:
                        self.seen.add(record_key(json.loads(line)))
                    except (ValueError, KeyError):
                        continue
        if self.path:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.handle = self.path.open("a" if resume else "w", encoding="utf-8")
        else:
            self.handle = sys.stdout

    def write(self, record):
        key = record_key(record)
        if key in self.seen:
            return False
        self.seen.add(key)
        self.handle.write(json.dumps(record, ensure_ascii=False) + "\n")
        self.handle.flush()
        return True

    def close(self):
        if self.path:
            self.handle.close()


def record_key(record):
    if record.get("_type") == "thread_index":
        return f"thread_index:{record['tid']}"
    if record.get("_type") == "post":
        return f"post:{record['tid']}:{record['floor']}"
    return json.dumps(record, sort_keys=True, ensure_ascii=False)


def pause(delay, jitter):
    time.sleep(max(0, delay + random.uniform(0, max(0, jitter))))


def parse_pages(value):
    if value == "auto":
        return None
    number = int(value)
    if number < 1:
        raise argparse.ArgumentTypeError("pages must be a positive integer or 'auto'")
    return number


def page_url(base, page):
    separator = "&" if "?" in base else "?"
    return base if page == 0 else f"{base}{separator}page={page + 1}"


def collect_search(bridge, fid, keyword, pages, output, delay, jitter):
    base = "https://bbs.nga.cn/thread.php?" + urlencode({"fid": fid, "key": keyword})
    collected = []
    requested = pages or 1
    for page_number in range(requested):
        data = bridge.fetch(page_url(base, page_number), "listing")
        if "ERROR" in data.get("title", "").upper():
            raise RuntimeError(f"NGA returned an error page: {data['title']}")
        for thread in data.get("threads", []):
            record = {
                "_type": "thread_index",
                "fid": str(fid),
                "keyword": keyword,
                "search_page": page_number,
                "collected_at": utc_now(),
                **thread,
            }
            output.write(record)
            collected.append(record)
        if page_number + 1 >= min(requested, int(data.get("page_count", requested))):
            break
        pause(delay, jitter)
    return collected


def collect_thread(bridge, tid, pages, output, delay, jitter):
    base = f"https://bbs.nga.cn/read.php?tid={int(tid)}"
    page_number = 0
    count = 0
    while pages is None or page_number < pages:
        data = bridge.fetch(page_url(base, page_number), "thread")
        if "ERROR" in data.get("title", "").upper():
            raise RuntimeError(f"NGA returned an error page: {data['title']}")
        for post in data.get("posts", []):
            output.write({
                "_type": "post",
                "tid": str(tid),
                "thread_title": data.get("thread_title"),
                "thread_url": data.get("url", base),
                "thread_page": page_number,
                "collected_at": utc_now(),
                **post,
            })
            count += 1
        page_count = min(200, max(1, int(data.get("page_count", 1))))
        page_number += 1
        if page_number >= page_count:
            break
        pause(delay, jitter)
    return count


def ensure_logged_in(bridge):
    state = bridge.status()
    if not state.get("loggedIn"):
        raise RuntimeError("NGA session is not logged in; use the remote login viewer first")
    return state


def add_output_args(parser, output_required=False):
    parser.add_argument("--out", required=output_required, help="JSONL output path; defaults to stdout")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--delay", type=float, default=1.2)
    parser.add_argument("--jitter", type=float, default=0.4)


def build_parser():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bridge", default=DEFAULT_BRIDGE)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("status", help="show browser and login state")

    fetch = sub.add_parser("fetch", help="inspect one NGA URL")
    fetch.add_argument("--url", required=True)
    fetch.add_argument("--mode", choices=("html", "listing", "thread"), default="html")

    search = sub.add_parser("search", help="collect search-result thread indexes")
    search.add_argument("--fid", required=True)
    search.add_argument("--keyword", required=True)
    search.add_argument("--pages", type=parse_pages, default=1)
    add_output_args(search)

    thread = sub.add_parser("thread", help="collect all floors from one thread")
    thread.add_argument("--tid", required=True, type=int)
    thread.add_argument("--pages", type=parse_pages, default=None)
    add_output_args(thread)

    crawl = sub.add_parser("crawl", help="search, then collect floors from matching threads")
    crawl.add_argument("--fid", required=True)
    crawl.add_argument("--keyword", required=True)
    crawl.add_argument("--search-pages", type=int, default=1)
    crawl.add_argument("--thread-pages", type=parse_pages, default=None)
    crawl.add_argument("--max-threads", type=int, default=50)
    add_output_args(crawl, output_required=True)

    post_new = sub.add_parser("post-new", help="preflight or explicitly publish one new NGA thread")
    post_new.add_argument("--fid", required=True, type=int)
    post_new.add_argument("--title", required=True)
    post_new.add_argument("--content-file", required=True, type=Path)
    post_new.add_argument(
        "--publish",
        action="store_true",
        help="submit the thread; without this flag the command only fills and validates the editor",
    )
    return parser


def main():
    args = build_parser().parse_args()
    bridge = Bridge(args.bridge)
    if args.command == "status":
        print(json.dumps(bridge.status(), ensure_ascii=False, indent=2))
        return 0
    ensure_logged_in(bridge)
    if args.command == "fetch":
        print(json.dumps(bridge.fetch(args.url, args.mode), ensure_ascii=False, indent=2))
        return 0
    if args.command == "post-new":
        content = args.content_file.read_text(encoding="utf-8")
        result = bridge.post_new(args.fid, args.title, content, publish=args.publish)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        if args.publish and result.get("status") != "published":
            print("warning: publish result is inconclusive; do not retry automatically", file=sys.stderr)
            return 2
        return 0

    output = JsonlOutput(args.out, args.resume)
    try:
        if args.command == "search":
            records = collect_search(bridge, args.fid, args.keyword, args.pages, output, args.delay, args.jitter)
            print(f"Collected {len(records)} thread-index records", file=sys.stderr)
        elif args.command == "thread":
            count = collect_thread(bridge, args.tid, args.pages, output, args.delay, args.jitter)
            print(f"Collected {count} post records", file=sys.stderr)
        elif args.command == "crawl":
            threads = collect_search(bridge, args.fid, args.keyword, args.search_pages, output, args.delay, args.jitter)
            unique = list({record["tid"]: record for record in threads}.values())[: max(0, args.max_threads)]
            post_count = 0
            for index, record in enumerate(unique):
                if index:
                    pause(args.delay, args.jitter)
                try:
                    post_count += collect_thread(bridge, record["tid"], args.thread_pages, output, args.delay, args.jitter)
                except Exception as error:
                    print(f"Skipping tid={record['tid']}: {error}", file=sys.stderr)
            print(f"Collected {len(threads)} thread-index and {post_count} post records", file=sys.stderr)
    finally:
        output.close()
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        raise SystemExit(130)
    except Exception as error:
        print(f"error: {error}", file=sys.stderr)
        raise SystemExit(1)
