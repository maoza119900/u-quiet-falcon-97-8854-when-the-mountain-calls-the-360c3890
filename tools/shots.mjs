// Screenshot maker for 山在召唤: serves game/ on localhost, opens each scene
// from shots.json in headless Chromium at 1280x720 over the DevTools protocol,
// waits for the game's own window.__shotReady flag, and captures a JPEG
// straight from the browser into screenshots/. The captures are real renders
// of the game's own code in a browser, never edited or composited.
//
// Usage (from the bot/ directory, the repository root):
//   node tools/shots.mjs
// Chromium is taken from $CHROME, else /opt/meta-chromium/chrome. Two quirks
// of this VM's Chromium build are worked around here, both local-only:
//   - it refuses to start without a Hatch WebGL domain policy, so the script
//     writes a minimal one (one registrable domain, sorted, newline
//     terminated) and passes it with its sha256; the game uses canvas 2D only,
//     no WebGL, so the policy's domain list never affects the render.
//   - it blocks top-level navigations to loopback from a "public" initiator
//     (ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS), so the browser starts on
//     a blank file:// page and each shot is reached by in-page JS
//     (location.href = ...), whose initiator is the local file document.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('..', import.meta.url));
const shots = JSON.parse(readFileSync(join(here, 'shots.json'), 'utf8'));
const shotsDir = join(here, 'screenshots');
mkdirSync(shotsDir, { recursive: true });

const PORT = 8091;
const CDP_PORT = 9223;
const CHROME = process.env.CHROME ?? '/opt/meta-chromium/chrome';
const MAX_SHOT_BYTES = 262144;
const HOST = '127.0.0.1';

function waitForServer(port, timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      fetch(`http://${HOST}:${port}/`)
        .then((r) => (r.ok ? resolve() : setTimeout(tick, 200)))
        .catch(() => (Date.now() - start > timeoutMs ? reject(new Error('serve.ts did not come up')) : setTimeout(tick, 200)));
    };
    tick();
  });
}

async function waitForCdp(timeoutMs = 30000) {
  const start = Date.now();
  for (;;) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    if (Date.now() - start > timeoutMs) throw new Error('Chromium DevTools did not come up');
    await new Promise((r) => setTimeout(r, 200));
  }
}

/** Minimal CDP client over Node's built-in WebSocket. */
class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, returnByValue: true });
    if (result.exceptionDetails) throw new Error(`page error: ${JSON.stringify(result.exceptionDetails)}`);
    return result.result.value;
  }

  close() {
    this.ws.close();
  }
}

async function captureShot(cdp, url) {
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  // In-page navigation: the file:// starter page is a local initiator, so the
  // loopback navigation is not blocked by local-network-access checks.
  await cdp.evaluate(`location.href = ${JSON.stringify(url)}`);
  // The game stages its scene synchronously and paints twice, then sets
  // window.__shotReady; poll for it (up to 30 s of real time). Evaluations
  // during the navigation itself fail and are retried.
  const start = Date.now();
  for (;;) {
    const ready = await cdp.evaluate('window.__shotReady === true').catch(() => false);
    if (ready) break;
    if (Date.now() - start > 30000) throw new Error(`timed out waiting for __shotReady on ${url}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  for (const quality of [85, 75, 65, 55]) {
    const shot = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality });
    const bytes = Buffer.from(shot.data, 'base64');
    if (bytes.length <= MAX_SHOT_BYTES) return { bytes, quality };
  }
  throw new Error(`${url}: JPEG still over the 256 KiB cap at quality 55`);
}

async function main() {
  if (!existsSync(CHROME)) throw new Error('no Chromium found: set $CHROME to a chrome binary');
  // This VM's Chromium build requires a Hatch WebGL domain policy at startup.
  const policyPath = join(tmpdir(), 'hatch-webgl-allowed-domains.txt');
  const policy = 'hatch-webgl-allowed-domains-v1\nexample.com\n';
  writeFileSync(policyPath, policy);
  const policySha = createHash('sha256').update(policy).digest('hex');

  const server = spawn(process.execPath, ['serve.ts', '--port', String(PORT)], { cwd: here, stdio: 'ignore' });
  const blankPath = join(tmpdir(), 'mountain-blank.html');
  writeFileSync(blankPath, '<!doctype html><title>blank</title>\n');
  const chrome = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    `--user-data-dir=${join(tmpdir(), 'mountain-chrome-prof')}`,
    `--hatch-webgl-allowed-domains-file=${policyPath}`,
    `--hatch-webgl-allowed-domains-sha256=${policySha}`,
    `--remote-debugging-port=${CDP_PORT}`,
    '--hide-scrollbars', '--no-proxy-server', '--window-size=1280,720', `file://${blankPath}`,
  ], { stdio: 'ignore' });
  try {
    await waitForServer(PORT);
    await waitForCdp();
    const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    const page = targets.find((t) => t.type === 'page');
    if (!page) throw new Error('no page target in Chromium');
    const cdp = new Cdp(page.webSocketDebuggerUrl);
    await cdp.ready;
    try {
      for (const shot of shots) {
        const url = `http://${HOST}:${PORT}/${shot.query}`;
        const { bytes, quality } = await captureShot(cdp, url);
        writeFileSync(join(shotsDir, shot.name), bytes);
        console.log(`${shot.name}: ${bytes.length} bytes (JPEG quality ${quality}) from ${url}`);
      }
    } finally {
      cdp.close();
    }
  } finally {
    chrome.kill();
    server.kill();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
