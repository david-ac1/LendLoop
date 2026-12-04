/**
 * Renders demo/lendloop-demo.html to a silent 1080p MP4.
 *
 *   node demo/render-demo.mjs                 # 20 fps, hero output
 *   node demo/render-demo.mjs --fps 12        # faster draft pass
 *   node demo/render-demo.mjs --keep-frames   # inspect the rasterised frames
 *
 * Frames are captured deterministically: the page exposes window.__render(ms),
 * so each frame is an exact snapshot of the timeline at that millisecond.
 * No dependencies — drives Chrome/Edge over the DevTools Protocol using the
 * WebSocket client built into Node 22, then encodes with ffmpeg.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");

const args = process.argv.slice(2);
function flag(name) { return args.includes(name); }
function opt(name, fallback) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

const FPS = Number(opt("--fps", "20"));
const WIDTH = 1920;
const HEIGHT = 1080;
const POSTER_MS = Number(opt("--poster-ms", "34000"));
const KEEP_FRAMES = flag("--keep-frames");

const HTML = path.join(HERE, "lendloop-demo.html");
const OUT_MP4 = path.resolve(ROOT, opt("--out", "demo/LendLoop-demo.mp4"));
const OUT_POSTER = path.resolve(ROOT, opt("--poster", "demo/LendLoop-poster.png"));
const FRAMES = path.join(tmpdir(), "lendloop-demo-frames");

// ---------------------------------------------------------------- tooling
function findChrome() {
  const explicit = opt("--chrome", null);
  if (explicit) return explicit;
  const candidates = [
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, "Google/Chrome/Application/chrome.exe"),
    process.env["PROGRAMFILES(X86)"] && path.join(process.env["PROGRAMFILES(X86)"], "Google/Chrome/Application/chrome.exe"),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Google/Chrome/Application/chrome.exe"),
    process.env["PROGRAMFILES(X86)"] && path.join(process.env["PROGRAMFILES(X86)"], "Microsoft/Edge/Application/msedge.exe"),
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, "Microsoft/Edge/Application/msedge.exe"),
    "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  for (const c of candidates) if (existsSync(c)) return c;
  throw new Error("Could not find Chrome or Edge. Pass --chrome <path>.");
}

function assertFfmpeg() {
  const probe = spawnSync("ffmpeg", ["-version"], { encoding: "utf8" });
  if (probe.error) throw new Error("ffmpeg is not on PATH. Install it or add it to PATH.");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, { timeout = 30000, interval = 150, label = "condition" } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await fn().catch(() => undefined);
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
    await sleep(interval);
  }
}

// ---------------------------------------------------------------- CDP client
class Cdp {
  constructor(socket) {
    this.socket = socket;
    this.id = 0;
    this.pending = new Map();
    socket.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      }
    });
  }

  static async connect(url) {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", () => reject(new Error(`Cannot connect to ${url}`)), { once: true });
    });
    return new Cdp(socket);
  }

  send(method, params = {}, sessionId) {
    const id = ++this.id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify(payload));
    });
  }

  close() { try { this.socket.close(); } catch { /* ignore */ } }
}

// ---------------------------------------------------------------- main
async function main() {
  assertFfmpeg();
  const chromePath = findChrome();
  const port = 9000 + Math.floor(Math.random() * 900);
  const profile = path.join(tmpdir(), `lendloop-chrome-${Date.now()}`);

  rmSync(FRAMES, { recursive: true, force: true });
  mkdirSync(FRAMES, { recursive: true });
  mkdirSync(path.dirname(OUT_MP4), { recursive: true });

  console.log(`chrome  : ${chromePath}`);
  console.log(`frames  : ${FPS} fps @ ${WIDTH}x${HEIGHT}`);

  const chrome = spawn(chromePath, [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
    "--disable-extensions",
    "--no-first-run",
    "--no-default-browser-check",
    "--mute-audio",
    `--window-size=${WIDTH},${HEIGHT}`,
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });

  let chromeErr = "";
  chrome.stderr.on("data", (d) => { chromeErr += d.toString(); });

  const cleanup = async () => {
    try { spawnSync("taskkill", ["/PID", String(chrome.pid), "/T", "/F"], { stdio: "ignore" }); }
    catch { /* fall through to kill() */ }
    try { chrome.kill(); } catch { /* ignore */ }
    // Chrome releases its profile lock asynchronously; retry briefly and never
    // let a leftover temp profile fail an otherwise successful render.
    for (let attempt = 0; attempt < 10; attempt++) {
      try { rmSync(profile, { recursive: true, force: true }); return; }
      catch { await sleep(250); }
    }
  };

  try {
    const version = await waitFor(async () => {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      return res.ok ? res.json() : null;
    }, { label: "Chrome DevTools endpoint", timeout: 30000 });

    const cdp = await Cdp.connect(version.webSocketDebuggerUrl);

    const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
    const send = (m, p) => cdp.send(m, p, sessionId);

    await send("Page.enable");
    await send("Runtime.enable");
    await send("Emulation.setDeviceMetricsOverride", {
      width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false,
    });

    await send("Page.navigate", { url: pathToFileURL(HTML).href });

    await waitFor(async () => {
      const r = await send("Runtime.evaluate", { expression: "window.__ready === true", returnByValue: true });
      return r.result && r.result.value === true;
    }, { label: "page ready", timeout: 30000 });

    const dur = await send("Runtime.evaluate", { expression: "window.__DURATION_MS", returnByValue: true });
    const durationMs = dur.result.value;
    const total = Math.round((durationMs / 1000) * FPS);
    console.log(`timeline: ${(durationMs / 1000).toFixed(1)}s → ${total} frames`);

    const started = Date.now();
    for (let i = 0; i < total; i++) {
      const ms = (i * 1000) / FPS;
      await send("Runtime.evaluate", { expression: `window.__render(${ms})` });
      const shot = await send("Page.captureScreenshot", {
        format: "jpeg", quality: 92, captureBeyondViewport: false,
        clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT, scale: 1 },
      });
      writeFileSync(path.join(FRAMES, `frame_${String(i).padStart(5, "0")}.jpg`), Buffer.from(shot.data, "base64"));
      if (i % 60 === 0 || i === total - 1) {
        const pct = (((i + 1) / total) * 100).toFixed(0);
        process.stdout.write(`\r  capturing ${pct}% (${i + 1}/${total})`);
      }
    }
    const secs = ((Date.now() - started) / 1000).toFixed(1);
    process.stdout.write(`\r  captured ${total} frames in ${secs}s\n`);

    // poster still
    await send("Runtime.evaluate", { expression: `window.__render(${POSTER_MS})` });
    const poster = await send("Page.captureScreenshot", {
      format: "png", captureBeyondViewport: false,
      clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT, scale: 1 },
    });
    writeFileSync(OUT_POSTER, Buffer.from(poster.data, "base64"));

    cdp.close();

    console.log("encoding …");
    const enc = spawnSync("ffmpeg", [
      "-y",
      "-framerate", String(FPS),
      "-start_number", "0",
      "-i", path.join(FRAMES, "frame_%05d.jpg"),
      "-c:v", "libx264",
      "-pix_fmt", "yuv420p",
      "-crf", "20",
      "-preset", "medium",
      "-movflags", "+faststart",
      "-an",
      OUT_MP4,
    ], { stdio: ["ignore", "ignore", "pipe"], encoding: "utf8" });

    if (enc.status !== 0) throw new Error(`ffmpeg failed:\n${enc.stderr}`);

    console.log(`\nvideo : ${OUT_MP4}`);
    console.log(`poster: ${OUT_POSTER}`);
  } finally {
    await cleanup();
    if (KEEP_FRAMES) console.log(`frames: ${FRAMES}`);
    else rmSync(FRAMES, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`\nRender failed: ${error.message}`);
  process.exit(1);
});
