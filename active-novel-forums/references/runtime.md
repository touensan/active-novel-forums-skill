# 本地浏览器桥接运行说明

仅在安装桥接，或排查状态、登录、浏览器、验证码和服务故障时读取本文档。

## 环境要求

- Python 3.8 或更高版本，用于运行采集器
- Node.js 18 或更高版本
- Playwright 及其 Chromium 浏览器
- 两个论坛各自的账户和本地登录浏览器 profile

安装 Python 依赖：

```bash
python3 -m pip install -r active-novel-forums/scripts/requirements.txt
```

在桥接目录安装 JavaScript 依赖：

```bash
cd active-novel-forums/scripts/bridges
npm install
npx playwright install chromium
```

## 凭据与本地状态

为两个桥接分别生成不同的随机令牌，并存放在仓库外：

- `~/.config/active-novel-forums/nga.env`：`NGA_BRIDGE_TOKEN=<至少32位随机字符>`
- `~/.config/active-novel-forums/longkong.env`：`LONGKONG_BRIDGE_TOKEN=<至少32位随机字符>`

把两个文件的权限设置为 `0600`。采集器会自动读取，也可使用同名环境变量。启动桥接进程时必须提供对应的令牌环境变量。

浏览器 profile 默认位于 `~/.local/share/active-novel-forums/nga-profile` 和 `~/.local/share/active-novel-forums/longkong-profile`，可用 `PROFILE_DIR` 覆盖。不得提交或复制 profile、Cookie 数据库、session storage 或令牌文件。

## 启动与登录

先把对应令牌文件载入进程环境，再分别在两个终端启动桥接：

```bash
node active-novel-forums/scripts/bridges/nga_bridge.js
node active-novel-forums/scripts/bridges/longkong_bridge.js
```

桥接只监听本机回环地址：

- NGA：`http://127.0.0.1:4317`
- 龙空：`http://127.0.0.1:4318`

在浏览器打开对应本地地址，完成论坛正常登录流程。禁止把桥接绑定到公网接口；桥接位于远程机器时，应使用带认证的 SSH 隧道。

仅当 Playwright 自带 Chromium 不可用时设置 `CHROMIUM_EXECUTABLE_PATH`。可通过 `PORT` 修改端口，但两个桥接不得使用同一端口。

## 采集器覆盖参数

- NGA 桥接地址：`NGA_BRIDGE_URL` 或 `--bridge`
- 龙空桥接地址：`LONGKONG_BRIDGE_URL`
- NGA 令牌：`NGA_BRIDGE_TOKEN`
- 龙空令牌：`LONGKONG_BRIDGE_TOKEN`

## 故障处理

- 桥接无法连接：确认对应 Node 进程正在运行，并核对 URL 和端口。
- `loggedIn` 为 `false`：在本地页面完成登录，不得通过 Agent 提示词传递账号密码。
- Chromium 无法启动：运行 `npx playwright install chromium`，或设置 `CHROMIUM_EXECUTABLE_PATH`。
- 出现广告页、JavaScript/Cookie 检查或验证码：正常完成可见流程，否则停止；不得自动绕过访问控制。
- 收到 `403` 或 `429`：缩小范围、增加延迟，并等待适当时间后再尝试。
