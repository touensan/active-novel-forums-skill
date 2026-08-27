---
name: active-novel-forums
description: 通过本地登录浏览器桥接，搜索、阅读、索引、采集并交叉分析 NGA 漩涡书院与龙的天空（龙空）的网文讨论。用于关键词搜索、版面索引、主题及回复采集、多页或断点续传 JSONL 数据集、跨论坛推书研究、作品口碑与讨论趋势分析，以及用户明确授权时的 NGA 新主题预检或发布。龙空严格只读；不得用于回复、编辑、投票、关注、私信、账户修改或未经明确授权的发帖。
---

# 活跃小说论坛

在不暴露用户浏览器登录状态的前提下，从 NGA 与龙空搜集可核验的讨论证据。分别保留两个论坛的权限边界和数据格式，只在分析阶段按规范化书名或话题合并记录。

除非用户明确要求其他语言，所有进度说明、摘要、结论、评分和来源说明均使用简体中文。命令名、JSON 字段、URL、用户名及原帖标题保持原样，必要时补充中文解释。

## 每次任务开始时

1. 根据用户要求选择 NGA、龙空或两个论坛。
2. 运行对应的状态命令：

```bash
python3 scripts/nga_collect.py status
python3 scripts/longkong_collect.py status
```

3. 桥接不可用时读取 [references/runtime.md](references/runtime.md)。`loggedIn` 为 `false` 时，请用户通过本地桥接页面自行登录。不得索取密码、Cookie、令牌、浏览器 profile 或 session storage。
4. 开放式研究先搜索一页有针对性的关键词；只有初始证据不足时才扩大范围。

## 处理 NGA 任务

对 `bbs.nga.cn` 使用 `scripts/nga_collect.py`：

```bash
python3 scripts/nga_collect.py search --fid 524 --keyword '小说' --pages 2 --out /tmp/nga-search.jsonl
python3 scripts/nga_collect.py thread --tid 47445343 --pages auto --out /tmp/nga-thread.jsonl
python3 scripts/nga_collect.py crawl --fid 524 --keyword '小说' --search-pages 2 --max-threads 30 --thread-pages auto --resume --out /tmp/nga-crawl.jsonl
```

仅在检查或调试单个合规 NGA URL 时使用 `fetch`。转换或验证采集记录前读取 [references/nga-schema.md](references/nga-schema.md)。

### 发布一个 NGA 新主题

只有用户在当前轮次明确要求发布确定的版面、标题和完整正文时，才视为获得授权。起草、审阅、排版、研究或询问能否发出都不构成发布授权。

1. 先运行不带 `--publish` 的预检，检查 `character_count`、`byte_count`、`editor_state`、弹窗和 `confirmation_ready`。
2. 编辑器拒绝或改动标题、正文时停止。
3. 使用完全相同的命令加 `--publish`，并且只执行一次。
4. 只有返回 `status=published` 和 `thread_url` 才算成功；随后读取新主题，核对标题和渲染后的正文。
5. 遇到超时、验证码、`status=unknown` 或缺少 URL 时，先搜索完全相同的标题。不得自动重试发布。

```bash
python3 scripts/nga_collect.py post-new --fid 524 --title '[推书]标题' --content-file /absolute/path/post.txt
python3 scripts/nga_collect.py post-new --fid 524 --title '[推书]标题' --content-file /absolute/path/post.txt --publish
```

不得回复、编辑、创建投票、评分、收藏、私信或修改 NGA 账户。

## 处理龙空任务

对 `www.lkong.com` 使用 `scripts/longkong_collect.py`，所有操作保持只读：

```bash
python3 scripts/longkong_collect.py search '关键词' --sort latest --output /tmp/longkong-search.json
python3 scripts/longkong_collect.py forum 60 --page 1 --output /tmp/longkong-forum.json
python3 scripts/longkong_collect.py thread 5942275 --page 1 --output /tmp/longkong-thread.json
python3 scripts/longkong_collect.py crawl-forum 60 --pages 5 --output /tmp/longkong-forum.jsonl
python3 scripts/longkong_collect.py crawl-thread 5942275 --pages 3 --output /tmp/longkong-thread.jsonl
```

主要文学版面为 `60`（推书试读）、`8`（原创评论）、`15`（网文江湖）、`10`（女频小说）和 `2`（幻想小说）。转换或验证采集记录前读取 [references/longkong-schema.md](references/longkong-schema.md)。

不得发帖、回复、评分、关注、私信或修改龙空账户。

## 综合两个论坛的证据

1. 在两个论坛搜索作品全名、常见简称、作者名及其他标题变体。
2. 保留来源 URL、采集时间、主题 ID、作者信息、楼层和论坛名称。
3. 先在各论坛内部去重，再跨论坛规范化书名。
4. 按独立正面提及、时效、回复数和浏览数筛选候选，然后阅读原帖；不得把讨论热度直接等同于好评。
5. 记录反复出现的优点、批评、样本量，以及批评被描述为可接受还是致命。
6. 尽可能通过官方作品页面核实作者、平台、连载状态和字数等外部事实。
7. 在结论附近引用对应原帖；摘录保持简短。

## 采集安全规则

- 页面请求之间至少间隔 1.2 秒，批量采集时增加随机抖动。
- 遇到 `403`、`429`、验证码或论坛错误页时增加延迟并停止扩张，不得绕过访问控制。
- 大型或可续传数据集优先使用 JSONL；CSV 仅用于扁平化汇总。
- 删除、权限受限或仅特定账户可见的内容按不可用处理。
- 不得暴露桥接令牌、Cookie、认证请求头、浏览器 profile、session storage 或发帖确认哈希。
- 本地桥接必须只绑定回环地址，禁止直接暴露到公网。
