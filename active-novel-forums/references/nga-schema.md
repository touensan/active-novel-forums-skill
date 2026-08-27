# NGA 采集数据格式

## `thread_index`

- `_type`：固定为 `thread_index`
- `tid`：NGA 主题 ID
- `fid`：请求的版面 ID
- `keyword`：搜索关键词；没有搜索时为空
- `search_page`：从零开始的搜索结果页码
- `title`、`url`：主题标题和链接
- `replies`：回复数
- `author`、`author_uid`：作者名称和 UID
- `posted_at`、`last_reply_at`、`last_reply_by`：发布时间及最后回复信息
- `collected_at`：UTC ISO-8601 采集时间

## `post`

- `_type`：固定为 `post`
- `tid`、`thread_title`、`thread_url`：主题信息
- `thread_page`：从零开始的主题页码
- `floor`：NGA 楼层号；`0` 为主楼
- `author`、`author_uid`、`posted_at`：作者与发布时间
- `subject`、`text`：楼层标题和正文
- `links`：楼层中发现的 `{text, url}` 对象
- `images`：楼层中发现的图片 URL
- `collected_at`：UTC ISO-8601 采集时间

## 去重键

- 主题索引：`thread_index:<tid>`
- 楼层记录：`post:<tid>:<floor>`

主题经过管理操作后可能出现楼层重排或隐藏。使用 `--resume` 重新采集会保留首次写入的记录；需要历史快照时使用新的输出文件。
