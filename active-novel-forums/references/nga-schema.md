# NGA collection schema

## `thread_index`

- `_type`: `thread_index`
- `tid`: NGA thread ID
- `fid`: requested forum ID
- `keyword`: requested search term, if any
- `search_page`: zero-based search-result page
- `title`, `url`
- `replies`
- `author`, `author_uid`
- `posted_at`, `last_reply_at`, `last_reply_by`
- `collected_at`: UTC ISO-8601 timestamp

## `post`

- `_type`: `post`
- `tid`, `thread_title`, `thread_url`
- `thread_page`: zero-based thread page
- `floor`: NGA floor number; floor `0` is the opening post
- `author`, `author_uid`, `posted_at`
- `subject`, `text`
- `links`: `{text, url}` objects found in the floor
- `images`: image URLs found in the floor
- `collected_at`: UTC ISO-8601 timestamp

## Deduplication

- Thread index key: `thread_index:<tid>`
- Post key: `post:<tid>:<floor>`

NGA may renumber or hide floors after moderation. Re-collecting with `--resume` preserves the first collected record; use a new output file for historical snapshots.
