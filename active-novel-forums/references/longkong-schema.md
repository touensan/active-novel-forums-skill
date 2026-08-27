# 龙空采集数据格式

龙空毫秒时间戳会尽可能转换为 ISO-8601 UTC 时间。每条记录都包含规范化 `url`。

## 版面主题索引

- `record_type`：固定为 `thread_index`
- `tid`、`fid`、`title`、`author`、`author_id`
- `posted_at`、`last_post_at`、`replies`、`views`、`tags`、`status`
- `url`、`forum_page`、`collected_at`

## 单个主题结果

- `thread`：主题元数据，包括标题、版面、回复数、浏览数和 URL
- `posts`：按顺序排列的楼层对象，包含 `pid`、`floor`、`author`、`author_id`、`posted_at`、`edited_at`、`text`、`rating_total` 和 `ratings`
- `page`、`collected_at`

## JSONL 楼层记录

- `record_type`：固定为 `post`
- `tid`、`thread_title`、`thread_url`、`page`
- 上述楼层字段
- `collected_at`

`text` 字段由龙空结构化编辑器 JSON 展平得到。链接会尽可能保存为 `标题 (URL)`。

## 证据判断

- `views` 代表曝光，不代表认可；`replies` 代表讨论，可能是正面或负面。
- 将作品判断为广受好评前，先阅读评分和回复。
- 单个推书帖只能视为个例，优先寻找相互独立的主题或明确表示赞同的回复。
- 论坛信息可能过时，字数和完本状态应在龙空以外通过官方来源核实。
