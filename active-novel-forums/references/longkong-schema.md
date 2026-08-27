# Data schema

All Longkong timestamps are converted from milliseconds to ISO 8601 UTC where available. Every record includes a canonical `url`.

## Forum thread-index record

- `record_type`: `thread_index`
- `tid`, `fid`, `title`, `author`, `author_id`
- `posted_at`, `last_post_at`, `replies`, `views`, `tags`, `status`
- `url`, `forum_page`, `collected_at`

## Thread result

- `thread`: thread metadata, including title, forum, reply/view counts and URL
- `posts`: ordered objects with `pid`, `floor`, `author`, `author_id`, `posted_at`, `edited_at`, `text`, `rating_total`, and `ratings`
- `page`, `collected_at`

## Thread-post JSONL record

- `record_type`: `post`
- `tid`, `thread_title`, `thread_url`, `page`
- post fields listed above
- `collected_at`

The `text` field is flattened from Longkong's structured editor JSON. Links are preserved inline as `label (URL)` where possible.

## Evidence guidance

- `views` measures exposure, not approval; `replies` measures discussion, which can be positive or negative.
- Inspect ratings and replies before calling a work well-regarded.
- A single recommendation post is anecdotal. Prefer independent threads or clearly agreeing replies.
- Verify word counts and completion status outside Longkong because forum posts can be stale.
