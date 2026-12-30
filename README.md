# 网文社区 Skill

用于从两个活跃中文网文社区搜集讨论证据并进行综合分析的 Codex Skill：

- NGA 漩涡书院：搜索主题、采集主楼与回复、断点续采，以及带严格确认流程的新主题发布。
- 龙的天空（龙空）：只读搜索、版面索引、主题与回复采集、断点续采。

默认使用简体中文输出分析、摘要与进度说明。代码命令、JSON 字段和论坛原帖标题保持原样，方便检索与核验。

登录状态保存在使用者本机的 Playwright 浏览器目录中。Skill 不会导出 Cookie 或登录凭据，桥接服务也只监听本机回环地址。

## 安装

克隆仓库，并把 Skill 目录复制到 Codex skills 目录：

```bash
git clone https://github.com/touensan/active-novel-forums-skill.git
cp -R active-novel-forums-skill/active-novel-forums ~/.codex/skills/
```

如果在中国大陆访问 GitHub 时下载缓慢或连接不稳定，可改用[夸克网盘备用下载](https://pan.quark.cn/s/3deb32b9e2a8)。解压到对应目录后，跳过 `git clone` 这一步。

采集器依赖本地登录浏览器桥接。Playwright 安装、令牌文件、本地登录和故障排查见 [`active-novel-forums/references/runtime.md`](active-novel-forums/references/runtime.md)。

## 安全边界

- 龙空功能严格只读。
- NGA 只支持发布新主题，并且必须有用户当次明确授权、通过预检且只提交一次。
- 不支持回复、编辑、投票、收藏、关注、私信或账户修改。
- 采集任务默认小范围、带延迟且可续传；遇到验证码或访问控制错误时停止。

这是非官方社区工具。请使用自己的账户，遵守论坛规则和访问频率限制；引用用户发言时保持简短，并附上原帖链接。

问题反馈：[wsygxb@qq.com](mailto:wsygxb@qq.com)

<details>
<summary>微信</summary>

<img src="docs/contact/wechat-feedback.jpg" width="240" alt="微信二维码">

</details>
