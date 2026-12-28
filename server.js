// sayed212 — football score reel template editor.
// Fully separate from Reels Studio: own port, own data folder, no dependencies.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startWhatsApp, stopWhatsApp, logoutWhatsApp, getWhatsAppState, hasSession, findGroup, sendVideo, GROUP_NAME } from './whatsapp.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3005;
const DATA = path.join(ROOT, 'data');
const DIRS = {
  uploads: path.join(DATA, 'uploads'),
  logos: path.join(DATA, 'logos'),
  search: path.join(DATA, 'cache', 'search'),
  templates: path.join(DATA, 'templates'),
  jobs: path.join(DATA, 'jobs'),
  output: path.join(ROOT, 'output'),
};
for (const d of Object.values(DIRS)) fs.mkdirSync(d, { recursive: true });

// TheSportsDB free test key ("3" was retired; "123" is the public one).
const SPORTSDB = 'https://www.thesportsdb.com/api/v1/json/123';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.gif': 'image/gif',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.m4v': 'video/mp4',
};

const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);
const newId = () => Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
const safeName = (s) => String(s || '').replace(/[^\w\- ]+/g, '').trim().slice(0, 60);

function send(res, code, body, type = 'application/json') {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(data);
}
const readBody = (req, limit = 2 * 1024 ** 3) => new Promise((resolve, reject) => {
  const chunks = []; let size = 0;
  req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('Too large')); req.destroy(); } else chunks.push(c); });
  req.on('end', () => resolve(Buffer.concat(chunks)));
  req.on('error', reject);
});
// Streams a big upload straight to disk.
const saveStream = (req, file) => new Promise((resolve, reject) => {
  const out = fs.createWriteStream(file);
  req.pipe(out);
  out.on('finish', resolve); out.on('error', reject); req.on('error', reject);
});

// Serves a file with Range support so the video player can seek.
function sendFile(req, res, file, download) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, { error: 'Not found' });
  const size = fs.statSync(file).size;
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes' };
  if (download) headers['Content-Disposition'] = `attachment; filename="${path.basename(file)}"`;
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (m) {
    const start = m[1] ? Number(m[1]) : size - Number(m[2]);
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start >= size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, 'Content-Length': size });
  fs.createReadStream(file).pipe(res);
}

function inside(dir, name) {
  const p = path.resolve(dir, name);
  return p.startsWith(path.resolve(dir) + path.sep) ? p : null;
}

function run(cmd, args, onLine) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; if (onLine) String(d).split(/[\r\n]+/).forEach(onLine); if (err.length > 200000) err = err.slice(-100000); });
    p.on('error', reject);
    p.on('close', (code) => code === 0 ? resolve(out) : reject(new Error(err.split('\n').filter(Boolean).slice(-6).join('\n') || `${cmd} exited ${code}`)));
  });
}

async function probe(file) {
  const out = await run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]);
  const j = JSON.parse(out);
  const v = j.streams.find((s) => s.codec_type === 'video');
  const a = j.streams.find((s) => s.codec_type === 'audio');
  if (!v) throw new Error('No video stream in that file');
  let w = v.width, h = v.height;
  const rot = Math.abs(Number(v.tags?.rotate || v.side_data_list?.find((s) => s.rotation != null)?.rotation || 0));
  if (rot === 90 || rot === 270) [w, h] = [h, w];
  const [fn, fd] = String(v.avg_frame_rate || v.r_frame_rate || '30/1').split('/').map(Number);
  return { width: w, height: h, duration: Number(j.format.duration || v.duration || 0), fps: fd ? fn / fd : 30, hasAudio: !!a };
}

// ---------- team search (TheSportsDB, cached) ----------
// The free key is rate limited, so calls go out one at a time, spaced, and a
// 429 waits for the Retry-After time before trying again.
let sdbChain = Promise.resolve();
let sdbNext = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function sdbSearch(key, gone = () => false) {
  const job = sdbChain.then(async () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      if (gone()) throw new Error('cancelled'); // the page moved on, skip this call
      if (sdbNext > Date.now()) await sleep(sdbNext - Date.now());
      if (gone()) throw new Error('cancelled');
      sdbNext = Date.now() + 3000;
      const r = await fetch(`${SPORTSDB}/searchteams.php?t=${encodeURIComponent(key.replace(/\s+/g, '_'))}`);
      const text = await r.text();
      if (r.status === 429) {
        const wait = (Number(r.headers.get('retry-after')) || 60) * 1000 + 1000;
        console.log(`  TheSportsDB is rate limiting, waiting ${Math.round(wait / 1000)}s…`);
        sdbNext = Date.now() + wait; continue;
      }
      try { return JSON.parse(text).teams || []; }
      catch { sdbNext = Date.now() + 10000; }
    }
    throw new Error('Team search is busy, try again in a minute');
  });
  sdbChain = job.catch(() => {});
  return job;
}
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
// Best single soccer match for a library name.
async function findTeam(name, gone) {
  let list = (await searchTeams(name, gone)).filter((t) => t.sport === 'Soccer');
  const n = norm(name);
  // e.g. "Nottingham Forest" only finds a netball team; "Nottingham" finds the club.
  const first = name.trim().split(/\s+/)[0];
  if (!list.length && first.length >= 4 && first !== name.trim()) {
    list = (await searchTeams(first, gone)).filter((t) => t.sport === 'Soccer' && norm(t.name).includes(norm(first)));
  }
  return list.find((t) => norm(t.name) === n) || list.find((t) => norm(t.short) === n) || list.find((t) => norm(t.name).includes(n)) || list[0] || null;
}
async function searchTeams(q, gone) {
  const key = q.toLowerCase().trim();
  const cacheFile = path.join(DIRS.search, hash(key) + '.json');
  if (fs.existsSync(cacheFile) && Date.now() - fs.statSync(cacheFile).mtimeMs < 60 * 864e5) return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  const teams = await sdbSearch(key, gone);
  const list = teams
    .filter((t) => t.strBadge || t.strTeamBadge)
    .map((t) => ({
      name: t.strTeam, short: t.strTeamShort || '', sport: t.strSport, country: t.strCountry, league: t.strLeague,
      logo: '/api/logo?u=' + encodeURIComponent(t.strBadge || t.strTeamBadge),
    }))
    .sort((a, b) => (b.sport === 'Soccer') - (a.sport === 'Soccer'));
  fs.writeFileSync(cacheFile, JSON.stringify(list));
  return list;
}

async function proxyLogo(req, res, u) {
  let url;
  try { url = new URL(u); } catch { return send(res, 400, { error: 'Bad url' }); }
  if (url.protocol !== 'https:' || !/(^|\.)(thesportsdb\.com|espncdn\.com)$/.test(url.hostname)) return send(res, 400, { error: 'Unknown logo host' });
  const file = path.join(DIRS.logos, 'sdb-' + hash(url.href) + (path.extname(url.pathname) || '.png'));
  if (!fs.existsSync(file)) {
    const r = await fetch(url.href);
    if (!r.ok) return send(res, 502, { error: 'Logo download failed' });
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  }
  res.setHeader('Cache-Control', 'public, max-age=604800');
  sendFile(req, res, file);
}

// ---------- WhatsApp sending ----------
// One send at a time (WhatsApp Web handles one big upload at once).
let sendChain = Promise.resolve();
const sends = new Map(); // id → { status, error, file }
function sendJob(job, file) {
  job.send = 'waiting';
  sendChain = sendChain.then(async () => {
    job.send = 'sending'; job.sendProgress = 0;
    try { await sendVideo(file, '', (pct) => { job.sendProgress = pct; }); job.send = 'sent'; }
    catch (e) { job.send = 'error'; job.sendError = e.message; console.log('  [WhatsApp] send failed:', e.message); }
  });
  return job;
}

// ---------- export ----------
// Export settings come from Reels Studio's config.json ("export" block), so both tools
// always export the same way. These are its values, used if that file can't be read.
const REELS_STUDIO_CONFIG = path.join(ROOT, '..', 'config.json');
const DEFAULT_EXPORT = { width: 2160, height: 3840, fps: 60, interpolation: 'minterpolate', encoder: 'h264_nvenc', bitrate: '48M', maxrate: '60M' };
function exportSettings() {
  try { return { ...DEFAULT_EXPORT, ...JSON.parse(fs.readFileSync(REELS_STUDIO_CONFIG, 'utf8')).export }; }
  catch { return DEFAULT_EXPORT; }
}
// Exported files are numbered 1021, 1022, 1023… (saved in data/counter.json).
const COUNTER_FILE = path.join(DATA, 'counter.json');
function nextExportNumber() {
  let n = 1021;
  try { n = Math.max(1021, Number(JSON.parse(fs.readFileSync(COUNTER_FILE, 'utf8')).next) || 1021); } catch {}
  while (fs.existsSync(path.join(DIRS.output, `${n}.mp4`))) n++; // never overwrite an existing file
  fs.writeFileSync(COUNTER_FILE, JSON.stringify({ next: n + 1 }));
  return n;
}
const jobs = new Map();

function decodeDataUrl(s) {
  const m = /^data:image\/png;base64,(.+)$/.exec(s || '');
  if (!m) throw new Error('Bad image data');
  return Buffer.from(m[1], 'base64');
}

async function startExport(body) {
  const src = inside(DIRS.uploads, String(body.video || ''));
  if (!src || !fs.existsSync(src)) throw new Error('Upload a video first');
  const info = await probe(src);
  const W = Math.round(Number(body.width) / 2) * 2, H = Math.round(Number(body.height) / 2) * 2;
  if (!(W >= 64 && H >= 64 && W <= 4096 && H <= 4096)) throw new Error('Bad output size');
  const id = newId();
  const dir = path.join(DIRS.jobs, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'base.png'), decodeDataUrl(body.base));
  const D = info.duration;
  const scores = (body.scores || []).map((s, k) => {
    const pos = { x: Math.round(Number(s.x) || 0), y: Math.round(Number(s.y) || 0), start: Math.max(0, Number(s.start) || 0) };
    // Animated intro: a numbered image sequence (one image per video frame), last image held.
    if (Array.isArray(s.frames) && s.frames.length) {
      s.frames.slice(0, 400).forEach((f, i) => fs.writeFileSync(path.join(dir, `score${k}_${String(i).padStart(4, '0')}.png`), decodeDataUrl(f)));
      return { ...pos, seq: path.join(dir, `score${k}_%04d.png`), fps: Math.min(60, Math.max(1, Number(s.fps) || 30)) };
    }
    const file = path.join(dir, `score${k}.png`);
    fs.writeFileSync(file, decodeDataUrl(s.png));
    return { ...pos, file };
  });
  const outName = `${nextExportNumber()}.mp4`;
  // send: after the export, send the file to the WhatsApp group (status in job.send / job.sendError)
  const job = { id, status: 'running', progress: 0, log: [], output: outName, encoder: null, error: null, send: body.send ? 'waiting' : null, sendError: null };
  jobs.set(id, job);

  // Looped stills need a length; endless ones can stall the encode.
  const loopLen = (D + 1).toFixed(3);
  const inputs = ['-i', src, '-loop', '1', '-framerate', '1', '-t', loopLen, '-i', path.join(dir, 'base.png')];
  scores.forEach((s) => s.seq
    ? inputs.push('-framerate', String(s.fps), '-start_number', '0', '-i', s.seq)
    : inputs.push('-loop', '1', '-framerate', '1', '-t', loopLen, '-i', s.file));
  // Same chain as Reels Studio (src/finish.js): frame rate → lanczos scale → pad → bt709.
  const exp = exportSettings(), fps = exp.fps;
  // Motion interpolation only when the source has fewer frames than the target (it's slow, and a no-op otherwise).
  const interp = exp.interpolation === 'minterpolate' && info.fps < fps - 0.5
    ? `minterpolate=fps=${fps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1` : `fps=${fps}`;
  const bt709 = 'setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv';
  const g = [`[0:v]${interp},scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1[b]`,
    `[b][1:v]overlay=0:0:format=auto[o0]`];
  scores.forEach((s, k) => {
    let src = `[${k + 2}:v]`;
    // shift the intro so its first image lands on the score's show-at time
    if (s.seq) { g.push(`${src}setpts=PTS-STARTPTS+${s.start.toFixed(3)}/TB[a${k}]`); src = `[a${k}]`; }
    g.push(`[o${k}]${src}overlay=x=${s.x}:y=${s.y}:format=auto:eof_action=repeat:enable='between(t,${s.start.toFixed(3)},${(D + 1).toFixed(3)})'[o${k + 1}]`);
  });
  g.push(`[o${scores.length}]format=yuv420p,${bt709}[v]`);
  const out = path.join(DIRS.output, outName);
  const common = ['-y', '-hide_banner', ...inputs, '-filter_complex', g.join(';'), '-map', '[v]',
    ...(info.hasAudio ? ['-map', '0:a:0', '-c:a', 'aac', '-b:a', '192k', '-ar', '44100'] : []),
    '-t', D.toFixed(3),
    // Metadata exactly like Reels Studio: strip container, per-stream, chapters and encoder tags…
    '-map_metadata', '-1', '-map_metadata:s:v', '-1', '-map_metadata:s:a', '-1', '-map_chapters', '-1',
    '-flags:v', '+bitexact', '-flags:a', '+bitexact',
    '-metadata:s:v', 'encoder=', '-metadata:s:a', 'encoder=',
    // …then only the real export date.
    '-metadata', `creation_time=${new Date().toISOString()}`,
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
    '-pix_fmt', 'yuv420p', '-r', String(fps),
    '-movflags', '+faststart'];
  // ~48 Mbps average, peaks up to maxrate (60 Mbps), as in Reels Studio.
  const maxrate = exp.maxrate || exp.bitrate;
  const ENC = {
    h264_nvenc: ['-c:v', 'h264_nvenc', '-preset', 'p6', '-rc', 'vbr', '-b:v', exp.bitrate, '-maxrate', maxrate, '-bufsize', maxrate, '-profile:v', 'high', '-level', '5.2'],
    // Mac: Apple's hardware encoder (no NVIDIA card on a Mac)
    h264_videotoolbox: ['-c:v', 'h264_videotoolbox', '-b:v', exp.bitrate, '-maxrate', maxrate, '-bufsize', maxrate, '-profile:v', 'high', '-allow_sw', '1'],
    libx264: ['-c:v', 'libx264', '-preset', 'medium', '-b:v', exp.bitrate, '-maxrate', maxrate, '-bufsize', maxrate, '-profile:v', 'high', '-level', '5.2'],
  };
  // Hardware encoder first (NVENC on Windows/Linux, VideoToolbox on Mac), then the software one.
  const hw = process.platform === 'darwin' ? 'h264_videotoolbox' : 'h264_nvenc';
  const order = exp.encoder === 'libx264' ? ['libx264'] : [hw, 'libx264'];
  const onLine = (l) => {
    const m = /time=(\d+):(\d+):([\d.]+)/.exec(l);
    if (m && D) job.progress = Math.min(99, Math.round(((+m[1]) * 3600 + (+m[2]) * 60 + (+m[3])) / D * 100));
  };
  (async () => {
    try {
      for (let i = 0; i < order.length; i++) {
        job.encoder = order[i]; job.progress = 0;
        try { await run('ffmpeg', [...common, ...ENC[order[i]], out], onLine); break; }
        catch (e) {
          if (i === order.length - 1) throw e;
          job.log.push(`${order[i]} failed, trying ${order[i + 1]}: ${e.message}`);
        }
      }
      job.status = 'done'; job.progress = 100;
      if (job.send) sendJob(job, out);
    } catch (e) { job.status = 'error'; job.error = e.message; }
    finally { fs.rmSync(dir, { recursive: true, force: true }); }
  })();
  return job;
}

// ---------- team catalog (ESPN public team lists: no key, logo for every team) ----------
const ESPN_LEAGUES = ['eng.1', 'eng.2', 'eng.3', 'eng.4', 'sco.1', 'esp.1', 'esp.2', 'ita.1', 'ita.2', 'ger.1', 'ger.2', 'fra.1', 'fra.2',
  'por.1', 'ned.1', 'ned.2', 'bel.1', 'tur.1', 'gre.1', 'aut.1', 'sui.1', 'den.1', 'nor.1', 'swe.1', 'rus.1', 'rou.1', 'isr.1', 'cyp.1', 'wal.1',
  'uefa.champions', 'uefa.europa', 'uefa.europa.conf', 'caf.champions', 'afc.champions', 'conmebol.libertadores', 'fifa.cwc',
  'ksa.1', 'rsa.1', 'usa.1', 'mex.1', 'bra.1', 'arg.1', 'col.1', 'chi.1', 'jpn.1', 'aus.1', 'chn.1',
  'fifa.world', 'fifa.friendly', 'uefa.nations', 'fifa.worldq.caf', 'fifa.worldq.afc', 'fifa.worldq.concacaf', 'fifa.worldq.conmebol', 'caf.nations', 'afc.asian.cup'];
const CATALOG_FILE = path.join(DATA, 'catalog.json');
let catalog = fs.existsSync(CATALOG_FILE) ? JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8')) : null;
let catalogBuilding = null;
function buildCatalog() {
  if (catalogBuilding) return catalogBuilding;
  catalogBuilding = (async () => {
    const byKey = new Map(); let k = 0;
    const worker = async () => {
      while (k < ESPN_LEAGUES.length) {
        const slug = ESPN_LEAGUES[k++];
        try {
          const j = await (await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/teams`)).json();
          const lg = j.sports?.[0]?.leagues?.[0];
          for (const { team: t } of lg?.teams || []) {
            const logo = t.logos?.[0]?.href;
            if (!logo || !t.displayName) continue;
            const key = slug.startsWith('fifa') || /\/countries\//.test(logo) ? 'n' + norm(t.displayName) : 'c' + t.id;
            if (!byKey.has(key)) byKey.set(key, { name: t.displayName, alt: [t.shortDisplayName, t.name, t.abbreviation].filter((x) => x && x !== t.displayName), logo: '/api/logo?u=' + encodeURIComponent(logo), league: lg.name });
          }
        } catch (e) { console.log('  catalog: skipped', slug, e.message); }
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    if (byKey.size > 200) {
      catalog = { built: Date.now(), teams: [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name)) };
      fs.writeFileSync(CATALOG_FILE, JSON.stringify(catalog));
      console.log(`  Team catalog ready: ${catalog.teams.length} teams`);
    }
    catalogBuilding = null;
    return catalog;
  })();
  return catalogBuilding;
}
// Refresh in the background every 2 weeks (new seasons, promotions).
if (!catalog || Date.now() - catalog.built > 14 * 864e5) buildCatalog();

// True once the browser has given up on this request (e.g. new search text).
function clientGone(res) { let gone = false; res.on('close', () => { if (!res.writableEnded) gone = true; }); return () => gone; }

// ---------- routes ----------
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const p = decodeURIComponent(url.pathname);

    if (p === '/api/search' && req.method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim();
      if (q.length < 2) return send(res, 200, { teams: [] });
      return send(res, 200, { teams: await searchTeams(q, clientGone(res)) });
    }
    if (p === '/api/catalog' && req.method === 'GET') {
      return send(res, 200, { teams: (catalog || await buildCatalog())?.teams || [] });
    }
    if (p === '/api/team' && req.method === 'GET') {
      const name = (url.searchParams.get('name') || '').trim();
      return send(res, 200, { team: name ? await findTeam(name, clientGone(res)) : null });
    }
    if (p === '/api/custom-logos' && req.method === 'GET') {
      const namesFile = path.join(DIRS.logos, 'custom-names.json');
      const names = fs.existsSync(namesFile) ? JSON.parse(fs.readFileSync(namesFile, 'utf8')) : {};
      const list = fs.readdirSync(DIRS.logos).filter((f) => f.startsWith('custom-') && f !== 'custom-names.json')
        .map((f) => ({ logo: '/logos/' + f, name: names['/logos/' + f] || '', mtime: fs.statSync(path.join(DIRS.logos, f)).mtimeMs })).sort((a, b) => b.mtime - a.mtime);
      return send(res, 200, { logos: list });
    }
    if (p === '/api/logo' && req.method === 'GET') return await proxyLogo(req, res, url.searchParams.get('u'));

    if (p === '/api/upload-video' && req.method === 'POST') {
      const ext = (path.extname(String(req.headers['x-filename'] || '')).toLowerCase().match(/^\.(mp4|mov|webm|mkv|m4v)$/) || ['.mp4'])[0];
      const name = newId() + ext;
      const file = path.join(DIRS.uploads, name);
      await saveStream(req, file);
      try { return send(res, 200, { video: name, url: '/media/' + name, ...(await probe(file)) }); }
      catch (e) { fs.rmSync(file, { force: true }); throw e; }
    }
    if (p === '/api/upload-logo' && req.method === 'POST') {
      const buf = await readBody(req, 20 * 1024 ** 2);
      const ext = (path.extname(String(req.headers['x-filename'] || '')).toLowerCase().match(/^\.(png|jpe?g|webp|svg|gif)$/) || ['.png'])[0];
      const name = 'custom-' + hash(buf.toString('base64')) + ext;
      fs.writeFileSync(path.join(DIRS.logos, name), buf);
      // Remember the file's name so the library can label it.
      const namesFile = path.join(DIRS.logos, 'custom-names.json');
      const names = fs.existsSync(namesFile) ? JSON.parse(fs.readFileSync(namesFile, 'utf8')) : {};
      names['/logos/' + name] = String(req.headers['x-filename'] || '').replace(/\.[^.]+$/, '').slice(0, 60);
      fs.writeFileSync(namesFile, JSON.stringify(names, null, 1));
      return send(res, 200, { logo: '/logos/' + name, name: names['/logos/' + name] });
    }
    if (p.startsWith('/media/')) { const f = inside(DIRS.uploads, p.slice(7)); return f ? sendFile(req, res, f) : send(res, 404, {}); }
    if (p.startsWith('/logos/')) { const f = inside(DIRS.logos, p.slice(7)); return f ? sendFile(req, res, f) : send(res, 404, {}); }
    if (p.startsWith('/output/')) { const f = inside(DIRS.output, p.slice(8)); return f ? sendFile(req, res, f, url.searchParams.has('dl')) : send(res, 404, {}); }

    if (p === '/api/templates' && req.method === 'GET') {
      const list = fs.readdirSync(DIRS.templates).filter((f) => f.endsWith('.json'))
        .map((f) => ({ name: f.slice(0, -5), mtime: fs.statSync(path.join(DIRS.templates, f)).mtimeMs }))
        .sort((a, b) => b.mtime - a.mtime);
      return send(res, 200, { templates: list });
    }
    const tm = /^\/api\/templates\/(.+)$/.exec(p);
    if (tm) {
      const name = safeName(tm[1]);
      if (!name) return send(res, 400, { error: 'Give the template a name' });
      const file = path.join(DIRS.templates, name + '.json');
      if (req.method === 'GET') return fs.existsSync(file) ? send(res, 200, fs.readFileSync(file, 'utf8')) : send(res, 404, { error: 'No such template' });
      if (req.method === 'PUT' || req.method === 'POST') {
        const data = JSON.parse((await readBody(req, 5 * 1024 ** 2)).toString('utf8'));
        fs.writeFileSync(file, JSON.stringify({ ...data, name }, null, 2));
        return send(res, 200, { ok: true, name });
      }
      if (req.method === 'DELETE') { fs.rmSync(file, { force: true }); return send(res, 200, { ok: true }); }
    }

    if (p === '/api/export-settings' && req.method === 'GET') return send(res, 200, exportSettings());

    // ---- WhatsApp ----
    if (p === '/api/whatsapp' && req.method === 'GET') return send(res, 200, { ...getWhatsAppState(), group: GROUP_NAME, hasSession: hasSession() });
    if (p === '/api/whatsapp/connect' && req.method === 'POST') { startWhatsApp().catch(() => {}); return send(res, 200, { ok: true }); }
    if (p === '/api/whatsapp/disconnect' && req.method === 'POST') { await stopWhatsApp(); return send(res, 200, { ok: true }); }
    if (p === '/api/whatsapp/logout' && req.method === 'POST') { await logoutWhatsApp(); return send(res, 200, { ok: true }); }
    if (p === '/api/whatsapp/group' && req.method === 'GET') {
      if (getWhatsAppState().status !== 'connected') return send(res, 200, { connected: false });
      const { group, count } = await findGroup();
      return send(res, 200, { connected: true, found: !!group, name: group?.name || GROUP_NAME, groups: count });
    }
    // send an existing video from My videos
    const sm = /^\/api\/exports\/([^/]+)\/send$/.exec(p);
    if (sm && req.method === 'POST') {
      const f = inside(DIRS.output, sm[1]);
      if (!f || !fs.existsSync(f)) return send(res, 404, { error: 'Not found' });
      const id = newId(), job = { id, output: path.basename(f), send: 'waiting', sendError: null };
      sends.set(id, job); sendJob(job, f);
      return send(res, 200, { id });
    }
    const ss = /^\/api\/send\/(\w+)$/.exec(p);
    if (ss) { const j = sends.get(ss[1]); return j ? send(res, 200, j) : send(res, 404, { error: 'No such send' }); }
    // ---- My videos: every exported file in output/ ----
    if (p === '/api/exports' && req.method === 'GET') {
      const list = fs.readdirSync(DIRS.output).filter((f) => /\.mp4$/i.test(f)).map((f) => {
        const st = fs.statSync(path.join(DIRS.output, f));
        return { name: f, size: st.size, mtime: st.mtimeMs, url: '/output/' + encodeURIComponent(f) };
      }).sort((a, b) => b.mtime - a.mtime);
      // skip files still being written by a running export
      const busy = new Set([...jobs.values()].filter((j) => j.status === 'running').map((j) => j.output));
      return send(res, 200, { videos: list.filter((v) => !busy.has(v.name)), folder: DIRS.output });
    }
    const em = /^\/api\/exports\/([^/]+)$/.exec(p);
    if (em && req.method === 'DELETE') {
      const f = inside(DIRS.output, em[1]);
      if (!f || !/\.mp4$/i.test(f)) return send(res, 400, { error: 'Bad file' });
      fs.rmSync(f, { force: true });
      return send(res, 200, { ok: true });
    }
    const rm = /^\/api\/exports\/([^/]+)\/reveal$/.exec(p);
    if (rm && req.method === 'POST') {
      // Shows the file in Explorer / Finder.
      const f = inside(DIRS.output, rm[1]);
      if (!f || !fs.existsSync(f)) return send(res, 404, { error: 'Not found' });
      // Windows: Explorer with the file selected · Mac: Finder with the file selected · Linux: the folder
      const [cmd, args] = process.platform === 'win32' ? ['explorer.exe', [`/select,${f}`]]
        : process.platform === 'darwin' ? ['open', ['-R', f]] : ['xdg-open', [path.dirname(f)]];
      spawn(cmd, args, { detached: true, windowsHide: false, stdio: 'ignore' }).on('error', () => {}).unref();
      return send(res, 200, { ok: true });
    }

    if (p === '/api/export' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req, 500 * 1024 ** 2)).toString('utf8'));
      const job = await startExport(body);
      return send(res, 200, { id: job.id });
    }
    const jm = /^\/api\/export\/(\w+)$/.exec(p);
    if (jm) {
      const job = jobs.get(jm[1]);
      if (!job) return send(res, 404, { error: 'No such export' });
      return send(res, 200, { ...job, url: job.status === 'done' ? '/output/' + encodeURIComponent(job.output) : null });
    }

    // static
    if (req.method === 'GET') {
      const f = inside(path.join(ROOT, 'public'), p === '/' ? 'index.html' : p.slice(1));
      if (f && fs.existsSync(f)) return sendFile(req, res, f);
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, { error: e.message });
  }
});

server.listen(PORT, () => {
  console.log(`\n  sayed212 is running →  http://localhost:${PORT}\n`);
  // Already linked before: reconnect WhatsApp in the background.
  if (hasSession()) startWhatsApp().catch(() => {});
});
