# Local browser bridge runtime

Read this reference only when installing the bridges or diagnosing status, login, browser, CAPTCHA, or service failures.

## Requirements

- Python 3.8 or newer for the collectors
- Node.js 18 or newer
- Playwright and its Chromium browser
- A separate forum account and authenticated local browser profile for each site

Install the Python dependency:

```bash
python3 -m pip install -r active-novel-forums/scripts/requirements.txt
```

Install the JavaScript dependency from the bridge directory:

```bash
cd active-novel-forums/scripts/bridges
npm install
npx playwright install chromium
```

## Credentials and state

Generate a different random token for each bridge and store it outside the repository:

- `~/.config/active-novel-forums/nga.env`: `NGA_BRIDGE_TOKEN=<at-least-32-random-characters>`
- `~/.config/active-novel-forums/longkong.env`: `LONGKONG_BRIDGE_TOKEN=<at-least-32-random-characters>`

Set both files to mode `0600`. The collectors read these files automatically and also accept the same environment variables. The bridge processes require their token environment variable at startup.

Browser profiles default to `~/.local/share/active-novel-forums/nga-profile` and `~/.local/share/active-novel-forums/longkong-profile`. Override either with `PROFILE_DIR`. Never commit or copy a profile, Cookie database, session-storage file, or token file.

## Start and sign in

Load the matching token file into the process environment, then start one bridge per terminal:

```bash
node active-novel-forums/scripts/bridges/nga_bridge.js
node active-novel-forums/scripts/bridges/longkong_bridge.js
```

The bridges listen only on loopback by design:

- NGA: `http://127.0.0.1:4317`
- Longkong: `http://127.0.0.1:4318`

Open the matching local URL and complete the site's normal sign-in flow. Do not bind a bridge to a public interface. For a remote machine, use an authenticated SSH tunnel rather than changing the loopback binding.

Set `CHROMIUM_EXECUTABLE_PATH` only when Playwright's bundled Chromium is unavailable. Override the ports with `PORT`; avoid running both bridges with the same port.

## Collector overrides

- NGA bridge URL: `NGA_BRIDGE_URL` or `--bridge`
- Longkong bridge URL: `LONGKONG_BRIDGE_URL`
- NGA token: `NGA_BRIDGE_TOKEN`
- Longkong token: `LONGKONG_BRIDGE_TOKEN`

## Failure handling

- If the bridge is unreachable, confirm that the matching Node process is running and that the URL and port agree.
- If `loggedIn` is false, complete login in the local viewer. Never pass credentials through an agent prompt.
- If Chromium fails to launch, run `npx playwright install chromium` or set `CHROMIUM_EXECUTABLE_PATH`.
- If the forum shows an advertisement, JavaScript/Cookie gate, or CAPTCHA, complete the visible flow normally or stop. Do not automate access-control bypasses.
- If a collection receives `403` or `429`, reduce scope, increase delay, and retry only after an appropriate pause.
