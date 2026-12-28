// WhatsApp for sayed212: send exported videos to the group "SAYED212 videos" as documents.
// Same approach as Reels Studio's src/whatsapp.js (whatsapp-web.js + real Chrome), but with
// its OWN login (a separate linked device), kept in data/wa-session, so the two apps never
// lock or close each other's WhatsApp.
import fs from 'node:fs';
import path from 'node:path';
import { execSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pkg from 'whatsapp-web.js';
import QR from 'qrcode';

const { Client, LocalAuth } = pkg;
const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const AUTH_DIR = path.join(ROOT, 'data', 'wa-session');
export const GROUP_NAME = 'SAYED212 videos';
const LOAD_LIMIT_MS = 600e3; // after the QR scan: loading the chats (slow on older computers)
const START_LIMIT_MS = 180e3; // whole start (a first load can be slow)
const log = (m) => console.log(`  [WhatsApp] ${m}`);

// Real Chrome is needed: the bundled Chromium can't send MP4 video.
function chromePath() {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(ROOT, '..', 'config.json'), 'utf8')).whatsapp?.chromePath;
    if (p && fs.existsSync(p)) return p;
  } catch {}
  const home = process.env.HOME || process.env.USERPROFILE || '';
  const candidates = {
    win32: ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe')],
    darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', path.join(home, 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome')],
    linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'],
  }[process.platform] || [];
  return candidates.find((p) => p && fs.existsSync(p));
}

// Loading the live WhatsApp Web page with a fresh profile times out ("Waiting failed: 30000ms"),
// while a saved copy of a known-good version starts in ~15s. So start from the newest saved
// version: ours (data/wa-cache) or one Reels Studio saved (../.wwebjs_cache), copied into ours.
// Not every saved version works with this whatsapp-web.js release (the newest can time out),
// so they are tried newest → oldest and the one that worked is remembered in data/wa-good.json.
const CACHE_DIR = path.join(ROOT, 'data', 'wa-cache');
const KNOWN_GOOD = '2.3000.1052599095'; // tested with whatsapp-web.js 1.34.7 (GitHub commit 064a3d5)
const GOOD_FILE = path.join(ROOT, 'data', 'wa-good.json');
function savedVersions() {
  const ver = (v) => v.split('.').map(Number);
  const cmp = (a, b) => { const x = ver(a), y = ver(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (y[i] || 0) - (x[i] || 0); if (d) return d; } return 0; };
  const found = new Map(); // version → folder
  for (const dir of [CACHE_DIR, path.join(ROOT, '..', '.wwebjs_cache')]) {
    try { for (const f of fs.readdirSync(dir)) if (/^\d+(\.\d+)+\.html$/.test(f) && !found.has(f.slice(0, -5))) found.set(f.slice(0, -5), dir); } catch {}
  }
  return [...found.keys()].sort(cmp).map((v) => ({ v, dir: found.get(v) }));
}
function useVersion(entry) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const mine = path.join(CACHE_DIR, entry.v + '.html');
  if (!fs.existsSync(mine)) fs.copyFileSync(path.join(entry.dir, entry.v + '.html'), mine);
  return entry.v;
}
function goodVersion() { try { return JSON.parse(fs.readFileSync(GOOD_FILE, 'utf8')).version; } catch { return null; } }
function versionsToTry() {
  const all = savedVersions(), good = goodVersion();
  const first = all.find((e) => e.v === good);
  return first ? [first, ...all.filter((e) => e !== first)] : all;
}

const LINKED_FILE = path.join(ROOT, 'data', 'wa-linked.json'); // written once WhatsApp has connected
let wiped = false; // the login folder is cleared at most once per server run

let client = null;
let ready = null;
let state = { status: 'disconnected', qr: null, error: null, progress: null, me: null };
const setState = (patch) => { state = { ...state, ...patch }; };
export const getWhatsAppState = () => state;
// linked before (so it can reconnect by itself without a QR code)
export const hasSession = () => fs.existsSync(AUTH_DIR) && fs.existsSync(LINKED_FILE);

// A WhatsApp Chrome left over from a server closed hard keeps the login folder locked.
// Only sayed212's own one is closed (its command line has "wa-session"), never Reels Studio's.
function closeLeftoverChrome() {
  if (process.platform !== 'win32') {
    // Mac / Linux: Chrome processes whose command line has our login folder path
    try { execFileSync('pkill', ['-f', AUTH_DIR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')], { timeout: 10e3 }); } catch {}
    return;
  }
  try {
    execSync(
      'powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \\"Name=\'chrome.exe\'\\" | Where-Object { $_.CommandLine -like \'*sayed212*wa-session*\' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"',
      { encoding: 'utf8', timeout: 15e3, windowsHide: true },
    );
  } catch {}
}

export function startWhatsApp({ attempt = 1, tryIndex = 0 } = {}) {
  if (ready) return ready;
  if (!client) closeLeftoverChrome();
  // Not linked yet: start from a clean login folder. One left by a start that never got
  // linked makes Chrome hang for minutes (it holds no login, so nothing is lost).
  if (!client && !fs.existsSync(LINKED_FILE)) { try { fs.rmSync(AUTH_DIR, { recursive: true, force: true }); } catch {} }
  const chrome = chromePath();
  if (!chrome) {
    const e = new Error('Google Chrome was not found. Install it from google.com/chrome (on a Mac, in Applications), then connect again.');
    setState({ status: 'error', progress: null, qr: null, loggedIn: false, error: e.message });
    return Promise.reject(e);
  }
  const t0 = Date.now();
  setState({ status: 'starting', progress: null, qr: null, error: null, loggedIn: false });
  const tries = versionsToTry();
  const version = tries[tryIndex] ? useVersion(tries[tryIndex]) : null;
  // No saved copy at all (a new PC): load a known-good version from the public WhatsApp Web
  // version archive that whatsapp-web.js users rely on.
  const cache = version
    ? { webVersion: version, webVersionCache: { type: 'local', path: CACHE_DIR } }
    : { webVersion: KNOWN_GOOD, webVersionCache: { type: 'remote', remotePath: 'https://raw.githubusercontent.com/wppconnect-team/wa-version/main/html/{version}-alpha.html' } };
  const remember = () => { if (version && version !== goodVersion()) fs.writeFileSync(GOOD_FILE, JSON.stringify({ version })); };
  client = new Client({
    authStrategy: new LocalAuth({ dataPath: AUTH_DIR }),
    takeoverOnConflict: true,
    takeoverTimeoutMs: 3000,
    authTimeoutMs: 120e3, // the library waits only 30s by default for WhatsApp Web to load; a fresh profile can take longer
    ...cache,
    puppeteer: {
      headless: true,
      protocolTimeout: 600e3, // one step may take up to 10 minutes on a slow computer (default: 3)
      executablePath: chrome,
      args: ['--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-dev-shm-usage', '--disable-extensions', '--mute-audio'],
    },
  });
  const self = client;
  let isReady = false;
  let qrShown = false;
  let authed = false; // the phone accepted the login: from here on it must never be thrown away
  client.on('qr', async (qr) => {
    remember();
    // Loading is done: from now on the limit is the time to scan (3 minutes), not the start limit.
    if (!qrShown) { qrShown = true; clearTimeout(timer); timer = setTimeout(() => stuckReject(Object.assign(new Error('The QR code was not scanned in time'), { stuck: true })), 180e3); }
    setState({ status: 'qr', qr: await QR.toDataURL(qr, { margin: 1, width: 280 }) });
  });
  client.on('loading_screen', (p) => { if (!isReady) setState({ status: 'starting', progress: Number(p) || 0, qr: null }); });
  client.on('authenticated', () => {
    if (isReady) return;
    if (!authed) {
      authed = true;
      log('logged in, loading chats (this can take a few minutes the first time)…');
      if (!fs.existsSync(LINKED_FILE)) fs.writeFileSync(LINKED_FILE, JSON.stringify({ at: new Date().toISOString(), ready: false }));
      clearTimeout(timer);
      timer = setTimeout(() => stuckReject(Object.assign(new Error('WhatsApp logged in, but loading the chats took too long'), { stuck: true })), LOAD_LIMIT_MS);
    }
    setState({ status: 'starting', qr: null, loggedIn: true });
  });
  client.on('disconnected', (reason) => {
    log(`disconnected: ${reason}`);
    if (reason === 'LOGOUT') fs.rmSync(LINKED_FILE, { force: true }); // unlinked from the phone
    client = null; ready = null;
    setState({ status: 'disconnected', qr: null, me: null });
  });

  let timer = null, stuckReject = null;
  const stuck = new Promise((_, reject) => {
    stuckReject = reject;
    timer = setTimeout(() => reject(Object.assign(new Error('WhatsApp took too long to start'), { stuck: true })), START_LIMIT_MS);
  });
  ready = Promise.race([stuck, new Promise((resolve, reject) => {
    client.once('ready', () => {
      clearTimeout(timer);
      isReady = true;
      remember();
      fs.writeFileSync(LINKED_FILE, JSON.stringify({ at: new Date().toISOString(), ready: true }));
      const me = self.info?.pushname || self.info?.wid?.user || null;
      log(`connected${me ? ` as ${me}` : ''} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
      setState({ status: 'connected', progress: null, qr: null, me });
      const lost = () => {
        if (client !== self) return;
        client = null; ready = null;
        self.destroy().catch(() => {});
        setState({ status: 'disconnected', qr: null });
      };
      self.pupPage?.on('close', lost);
      self.pupPage?.on('error', lost);
      self.pupBrowser?.on('disconnected', lost);
      resolve(self);
    });
    client.once('auth_failure', (m) => reject(new Error(`WhatsApp login failed: ${m}`)));
    client.initialize().catch(reject);
  })]).catch(async (e) => {
    clearTimeout(timer);
    if (client === self) { client = null; ready = null; }
    await self.destroy().catch(() => {});
    log(`start failed: ${e.message}`);
    // Logged in but the chats didn't finish loading: start again with the same login (no new QR code).
    if (authed) {
      if (attempt < 2) return startWhatsApp({ attempt: attempt + 1, tryIndex });
      setState({ status: 'error', progress: null, qr: null, loggedIn: false, error: e.message + '. Click Connect to try again.' });
      throw e;
    }
    // Never linked yet and it didn't start: the login folder may be broken by an interrupted
    // start (that makes Chrome hang). It holds no login yet, so clear it and try once more.
    if (!fs.existsSync(LINKED_FILE) && state.status !== 'qr' && !wiped) {
      log('not linked yet, trying again with a clean login folder…');
      wiped = true;
      closeLeftoverChrome();
      await new Promise((r) => setTimeout(r, 1500));
      fs.rmSync(AUTH_DIR, { recursive: true, force: true });
      return startWhatsApp({ attempt, tryIndex });
    }
    // This WhatsApp Web version didn't load: try the next older saved one.
    if (/Waiting failed|Execution context was destroyed/i.test(e.message) && state.status !== 'qr' && tryIndex + 1 < Math.min(tries.length, 8)) {
      log(`WhatsApp Web ${version} didn't load, trying an older version…`);
      return startWhatsApp({ attempt, tryIndex: tryIndex + 1 });
    }
    // Waiting for a QR scan isn't "stuck": only retry when it never got that far.
    if (e.stuck && state.status !== 'qr' && attempt < 2) return startWhatsApp({ attempt: attempt + 1, tryIndex });
    // A login that never got as far as loading once is forgotten, so the next Connect shows a new QR code.
    try { if (JSON.parse(fs.readFileSync(LINKED_FILE, 'utf8')).ready === false) fs.rmSync(LINKED_FILE, { force: true }); } catch {}
    setState({ status: e.stuck && state.status === 'qr' ? 'disconnected' : 'error', progress: null, error: e.stuck && state.status === 'qr' ? null : e.message, qr: null });
    throw e;
  });
  return ready;
}

export async function stopWhatsApp() {
  const c = client;
  client = null; ready = null;
  if (c) await c.destroy().catch(() => {});
  setState({ status: 'disconnected', progress: null, qr: null });
}

// Unlink this device and forget the login (next connect shows a new QR code).
export async function logoutWhatsApp() {
  const c = client;
  if (c) { try { await c.logout(); } catch {} }
  await stopWhatsApp();
  fs.rmSync(AUTH_DIR, { recursive: true, force: true });
  fs.rmSync(LINKED_FILE, { force: true });
  setState({ me: null });
}

let closing = false;
const shutdown = async () => {
  if (closing) return;
  closing = true;
  await Promise.race([stopWhatsApp(), new Promise((r) => setTimeout(r, 4000))]);
  process.exit(0);
};
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(sig, shutdown);

// [{ id, name }] for every group, read from the chat list WhatsApp Web already has in memory.
// The library's getChats() is only the fallback: it asks the server for every group's member
// list, which takes minutes on an account with many groups.
async function groupChats(c) {
  try {
    return await c.pupPage.evaluate(() => {
      const idOf = (id) => id._serialized || id.$1 || `${id.user}@${id.server}`;
      return window.require('WAWebCollections').Chat.getModelsArray().filter((ch) => ch.id?.server === 'g.us')
        .map((ch) => ({ id: idOf(ch.id), name: ch.formattedTitle || ch.name || ch.groupMetadata?.subject || '' }));
    });
  } catch (e) {
    if (browserGone(e)) throw e;
    log(`reading the chat list failed (${e.message}), using the slower way…`);
    return (await c.getChats()).filter((ch) => ch.isGroup).map((g) => ({ id: g.id._serialized, name: g.name || '' }));
  }
}
const norm = (s) => String(s || '').normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
let finding = null; // one search at a time, shared by everyone who asks
export function findGroup() {
  finding ??= (async () => {
    const c = await startWhatsApp();
    const groups = await groupChats(c);
    return { group: groups.find((g) => norm(g.name) === norm(GROUP_NAME)) || null, count: groups.length };
  })().finally(() => { finding = null; });
  return finding;
}

const browserGone = (e) => /Target closed|Session closed|detached Frame|Execution context was destroyed|Protocol error/i.test(String(e?.message || e));
const GROUP_WAIT_MS = 60e3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PIECE = 6 * 1024 * 1024; // multiple of 3, so the base64 pieces join cleanly

// Big 4K files crash the hidden page if handed over in one message, so they go in pieces
// (same as Reels Studio), then WhatsApp Web's own send function sends them. The upload runs in
// the page on its own and is checked every few seconds, so a slow connection can't time it out.
const SEND_LIMIT_MS = 1800e3;

// The progress line in the Terminal, redrawn in place:
//   [WhatsApp] [############------------]  50%  45 / 89 MB  0.8 MB/s  1 min left
function progressLine(total) {
  const tty = process.stdout.isTTY, samples = [];
  let lastPct = -1, open = false;
  return {
    update(loaded) {
      const now = Date.now();
      samples.push([now, loaded]);
      while (samples.length > 2 && now - samples[0][0] > 15e3) samples.shift(); // speed over the last 15s
      const [t0, l0] = samples[0], speed = now > t0 ? Math.max(0, (loaded - l0) / ((now - t0) / 1000)) : 0;
      const pct = Math.min(99, Math.floor((loaded / total) * 100)); // 100% only once WhatsApp has accepted it
      let text;
      if (!loaded) text = 'preparing the video…';
      else {
        const done = Math.round((pct / 100) * 24), left = speed > 0 ? (total - loaded) / speed : 0;
        text = `[${'#'.repeat(done)}${'-'.repeat(24 - done)}] ${String(pct).padStart(3)}%  ${Math.round(Math.min(loaded, total) / 1e6)} / ${Math.round(total / 1e6)} MB`
          + (pct >= 99 ? '  finishing…' : speed > 0 ? `  ${(speed / 1e6).toFixed(1)} MB/s  ${left < 60 ? Math.ceil(left) + ' sec' : Math.ceil(left / 60) + ' min'} left` : '');
      }
      if (tty) { process.stdout.write(`\r\x1b[2K  [WhatsApp] ${text}`); open = true; }
      else if (pct >= lastPct + 10) { log(text); lastPct = pct; } // not a real Terminal: a line every 10%
      return loaded ? pct : 0;
    },
    end(ok) {
      if (ok) { const t = `[${'#'.repeat(24)}] 100%  ${Math.round(total / 1e6)} MB`; if (tty) process.stdout.write(`\r\x1b[2K  [WhatsApp] ${t}`); else log(t); }
      if (open) process.stdout.write('\n');
      open = false;
    },
  };
}

// Puts the video in the page as a real file, read by Chrome straight from the disk.
// If that isn't possible, copies it over as text in pieces (much slower on an older computer).
async function giveFile(page, id, file, size) {
  try {
    const input = await page.evaluateHandle(() => { const i = document.createElement('input'); i.type = 'file'; return i; });
    await input.uploadFile(path.resolve(file));
    const got = await page.evaluate((i, id) => { const f = i.files[0]; if (f) (window.__syUploads ??= {})[id] = f; return f ? f.size : 0; }, input, id);
    await input.dispose();
    if (got === size) return;
    throw new Error('size does not match');
  } catch (e) {
    if (browserGone(e)) throw e;
    log(`giving Chrome the file directly failed (${e.message}), copying it instead…`);
  }
  await page.evaluate((id) => { (window.__syUploads ??= {})[id] = []; }, id);
  const buf = fs.readFileSync(file);
  for (let o = 0; o < buf.length; o += PIECE) {
    await page.evaluate((id, part) => { window.__syUploads[id].push(part); }, id, buf.subarray(o, o + PIECE).toString('base64'));
  }
}

// To load its fixed WhatsApp Web version, the library routes EVERY request of the page through
// this app, uploads included: Chrome then copies the whole video out and back, which is very slow
// or gets stuck with big files. Only the start page needs it, so limit it to that address.
// (Not page.setRequestInterception(false): the library's own handler would crash the app.)
async function onlyStartPageThroughApp(page) {
  try { await page._client().send('Fetch.enable', { handleAuthRequests: true, patterns: [{ urlPattern: 'https://web.whatsapp.com/' }] }); }
  catch (e) { if (browserGone(e)) throw e; log(`could not speed up the upload (${e.message})`); }
}

async function sendFile(c, chatId, file, filename, caption, onProgress) {
  await onlyStartPageThroughApp(c.pupPage);
  await uploadAndSend(c, chatId, file, filename, caption, onProgress);
}

async function uploadAndSend(c, chatId, file, filename, caption, onProgress) {
  const id = `sy${Date.now()}`, size = fs.statSync(file).size, t0 = Date.now();
  await giveFile(c.pupPage, id, file, size);
  await c.pupPage.evaluate((id, chatId, filename, caption) => {
    const job = (window.__sySends ??= {})[id] = { status: 'sending', error: null, media: null };
    // WhatsApp counts the uploaded bytes on its media object (loadedSize): keep hold of ours to read it.
    try {
      const mms = window.require('WAWebMediaMmsV4Upload'), original = mms.uploadMedia;
      mms.uploadMedia = function (arg, ...rest) { mms.uploadMedia = original; job.media = arg?.mediaObject || null; return original.call(this, arg, ...rest); };
    } catch {} // only the percentage would be missing
    (async () => {
      const given = window.__syUploads[id];
      delete window.__syUploads[id];
      let data = null;
      if (Array.isArray(given)) data = given.join('');
      else {
        // Already a real file: hand it to the library as it is, instead of decoding text into one.
        const original = window.WWebJS.mediaInfoToFile;
        window.WWebJS.mediaInfoToFile = (info) => { window.WWebJS.mediaInfoToFile = original; return new File([given], info.filename, { type: info.mimetype, lastModified: Date.now() }); };
      }
      const chat = await window.WWebJS.getChat(chatId, { getAsModel: false });
      if (!chat) throw new Error('WhatsApp could not open the group');
      const msg = await window.WWebJS.sendMessage(chat, '', {
        media: { mimetype: 'video/mp4', data, filename },
        caption, isCaptionByUser: !!caption, sendMediaAsDocument: true,
        linkPreview: true, parseVCards: true, mentionedJidList: [], ignoreQuoteErrors: true, waitUntilMsgSent: false,
      });
      if (!msg) throw new Error('WhatsApp did not accept the video');
    })().then(() => { job.status = 'sent'; }, (e) => { job.status = 'error'; job.error = String(e?.message || e); });
  }, id, chatId, filename, caption || '');
  const line = progressLine(size);
  let uploadFrom = 0;
  try {
    line.update(0);
    for (;;) {
      await sleep(1000);
      const job = await c.pupPage.evaluate((id) => {
        const j = window.__sySends?.[id];
        return j ? { status: j.status, error: j.error, loaded: Number(j.media?.loadedSize) || 0 } : null;
      }, id);
      const gone = Date.now() - t0;
      if (!job) throw new Error('WhatsApp Web reloaded during the upload. Check the group, then send again if the video is not there');
      if (job.loaded && !uploadFrom) uploadFrom = Date.now();
      if (job.status === 'sent') {
        line.end(true); onProgress?.(100);
        const s = (ms) => `${Math.round(ms / 1000)}s`;
        if (uploadFrom) log(`took ${s(gone)}: preparing ${s(uploadFrom - t0)}, uploading ${s(Date.now() - uploadFrom)}`);
        return;
      }
      if (job.status === 'error') throw new Error(job.error);
      if (gone > SEND_LIMIT_MS) throw new Error('The upload took longer than 30 minutes. Check the internet connection, or export at 1080×1920');
      onProgress?.(line.update(job.loaded));
    }
  } finally { line.end(false); }
}

async function sendOnce(file, caption, onProgress) {
  const c = await startWhatsApp();
  let { group } = await findGroup();
  // Just connected: the chat list can still be loading, so look for up to a minute.
  for (const t0 = Date.now(); !group && Date.now() - t0 < GROUP_WAIT_MS;) { await sleep(3000); ({ group } = await findGroup()); }
  if (!group) throw Object.assign(new Error(`No WhatsApp group named "${GROUP_NAME}". Create it in WhatsApp (just you is fine), then send again.`), { noGroup: true });
  const name = path.basename(file);
  const size = fs.statSync(file).size;
  log(`sending ${name} (${(size / 1e6).toFixed(0)} MB) to "${group.name}" as a document…`);
  await sendFile(c, group.id, file, name, caption, onProgress);
}

// Sends one exported video to "SAYED212 videos" as a document (restarts WhatsApp once if its page went stale).
export async function sendVideo(file, caption = '', onProgress = null) {
  try { await sendOnce(file, caption, onProgress); }
  catch (e) {
    if (!browserGone(e)) throw e;
    log('page was stale, restarting…');
    await stopWhatsApp();
    await sendOnce(file, caption, onProgress);
  }
  // Give WhatsApp Web time to finish pushing the upload before anything closes it.
  await new Promise((r) => setTimeout(r, 8000));
  log('sent');
}
