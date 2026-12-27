// Reads usage from ccusage and the Claude Code logs, then writes data.js for dashboard.html.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { writeFileSync, renameSync, readFileSync, readdirSync, statSync, copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CCUSAGE = 'ccusage@20.1.4'; // change this to use a newer version
const PRICES = 'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json';
const RATES = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml'; // European Central Bank
const NOW = new Date();
const HOUR = 3600e3, MIN = 60e3;
const here = path.dirname(fileURLToPath(import.meta.url));
const nodeDir = path.dirname(process.execPath);
// npm is next to node on Windows, in lib or share on Mac and Linux
const npx = ['node_modules', '../lib/node_modules', '../share/nodejs', '../share/node_modules'].map(x => path.join(nodeDir, x, 'npm', 'bin', 'npx-cli.js')).find(x => existsSync(x));
const env = { ...process.env, CCUSAGE_TELEMETRY_DISABLED: '1', NO_COLOR: '1' };
const pathKey = Object.keys(env).find(k => k.toLowerCase() === 'path') ?? 'Path';
env[pathKey] = nodeDir + path.delimiter + (env[pathKey] ?? '');

const save = (name, text) => {
  const f = path.join(here, name);
  const tmp = `${f}.${process.pid}.tmp`; // two updates can run at the same time
  writeFileSync(tmp, text, 'utf8');
  renameSync(tmp, f);
};
const saveStatus = error => save('status.js', `window.UPDATE_ERROR = ${JSON.stringify(error)};\nwindow.UPDATE_TIME = ${Date.now()};\n`);

// Lets the "Update" button of the page start this script without a window, for the current Windows user only.
// The command is fixed: nothing from the link reaches it.
// Undo on Windows: reg delete HKCU\Software\Classes\ai-usage-dashboard /f
// Undo on Linux: delete ~/.local/share/applications/ai-usage-dashboard.desktop
// On a Mac a link can only open an app, so there the page asks to open the launcher again.
async function register() {
  if (process.platform === 'darwin') return;
  if (process.platform === 'linux') {
    const dir = path.join(process.env.XDG_DATA_HOME || path.join(homedir(), '.local', 'share'), 'applications'), file = 'ai-usage-dashboard.desktop';
    const quote = x => '"' + x.replace(/(["`$\\])/g, '\\$1').replaceAll('\\', '\\\\').replaceAll('%', '%%') + '"';
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, file), `[Desktop Entry]\nType=Application\nName=AI Usage Dashboard\nNoDisplay=true\nTerminal=false\nExec=${quote(process.execPath)} ${quote(fileURLToPath(import.meta.url))}\nMimeType=x-scheme-handler/ai-usage-dashboard;\n`);
    await promisify(execFile)('xdg-mime', ['default', file, 'x-scheme-handler/ai-usage-dashboard']);
    return;
  }
  const key = 'HKCU\\Software\\Classes\\ai-usage-dashboard';
  const reg = (...a) => promisify(execFile)('reg.exe', ['add', ...a, '/f'], { windowsHide: true });
  await reg(key, '/ve', '/d', 'URL:AI Usage Dashboard');
  await reg(key, '/v', 'URL Protocol', '/d', '');
  await reg(key + '\\shell\\open\\command', '/ve', '/d', `conhost.exe --headless "${process.execPath}" "${fileURLToPath(import.meta.url)}"`);
}
if (process.argv.includes('--register')) await register().catch(e => console.error('The Update button will not work:', e.message));

async function ccusage(...args) {
  if (!npx) throw new Error('npm not found next to ' + process.execPath);
  const { stdout } = await promisify(execFile)(process.execPath, [npx, '--yes', CCUSAGE, ...args, '--json'],
    { env, windowsHide: true, maxBuffer: 256 * 1024 * 1024, timeout: 120000 });
  return JSON.parse(stdout.slice(stdout.indexOf('{')));
}
async function fetchPrices() {
  try {
    const r = await fetch(PRICES, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const prices = {};
    for (const [model, v] of Object.entries(await r.json())) {
      const costs = Object.entries(v).filter(([k]) => /^((in|out)put_cost_per_token|cache_(read|creation)_input_token_cost)/.test(k) && !/priority|flex|batch/.test(k));
      if (costs.length) prices[model] = Object.fromEntries(costs);
    }
    save('prices.json', JSON.stringify(prices));
    return prices;
  } catch (e) {
    // use the last downloaded prices: without any, costs would silently be zero
    try { return JSON.parse(readFileSync(path.join(here, 'prices.json'), 'utf8')); }
    catch { throw new Error('model prices not available: ' + e.message); }
  }
}
// exchange rates for the plan prices, as units for 1 euro; null if they cannot be read
async function fetchRates() {
  try {
    const text = await (await fetch(RATES, { signal: AbortSignal.timeout(8000) })).text();
    const eur = { EUR: 1 };
    for (const [, c, v] of text.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) if (+v > 0) eur[c] = +v;
    const date = /time=['"](\d{4}-\d\d-\d\d)['"]/.exec(text)?.[1];
    return eur.USD && date ? { date, eur } : null;
  } catch { return null; }
}
const dayOf = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

// settings.json (optional): "language" is the initial language, "groups" maps a name to show
// to the text to look for in folder names
let settings = {}, groups = [];
try {
  settings = JSON.parse(readFileSync(path.join(here, 'settings.json'), 'utf8').replace(/^\uFEFF/, ''));
  groups = Object.entries(settings.groups ?? {}).map(([name, text]) => [name, String(text).toLowerCase().replace(/[^a-z0-9]/g, '-')]);
} catch (e) { if (e.code !== 'ENOENT') console.error('settings.json ignored:', e.message); }

const home = homedir().replace(/[^a-zA-Z0-9]/g, '-') + '-';
// '@none' and '@home' are translated by the page
function projectName(folder) {
  let n = folder.startsWith(home) ? folder.slice(home.length) : folder;
  if (n.includes('scratch-workspaces')) return '@none';
  for (const [name, text] of groups) if (n.toLowerCase().includes(text)) return name;
  n = n.split('--claude-worktrees-')[0];
  n = n.replace(/^((OneDrive|Documents|Documenti|Documentos|Desktop|Escritorio|Bureau|Claude|Dev)-)+/, '');
  const mid = (n.length - 1) / 2;
  if (n[mid] === '-' && n.slice(0, mid) === n.slice(mid + 1)) n = n.slice(0, mid);
  return n.replace(/-+/g, ' ').trim() || '@home';
}

// ---- history.json: everything read so far, because the tools delete their old logs ----
function openHistory() {
  const file = path.join(here, 'history.json'), backup = path.join(here, 'history.backup.json');
  const read = f => { const h = JSON.parse(readFileSync(f, 'utf8')); if (!Array.isArray(h.entries) || !Array.isArray(h.rows)) throw new SyntaxError('not a history file'); return h; };
  try {
    const h = read(file);
    let age = Infinity; try { age = NOW - statSync(backup).mtimeMs; } catch { }
    if (age > 24 * HOUR) { copyFileSync(file, backup + '.tmp'); renameSync(backup + '.tmp', backup); }
    return h;
  } catch (e) {
    if (e instanceof SyntaxError) renameSync(file, path.join(here, `history.damaged-${NOW.getTime()}.json`)); // kept, never overwritten
    else if (e.code !== 'ENOENT') throw e; // e.g. locked: stop here instead of starting an empty history
    try { return read(backup); } catch { return null; }
  }
}
// for each group (a day of a tool) keeps the version with more tokens: deleting logs can only make a day smaller
function keepLargest(oldRows, newRows, groupOf) {
  const collect = rows => { const m = new Map(); for (const r of rows) { const k = groupOf(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };
  const size = rows => rows.reduce((s, r) => s + r.i + r.o + r.r + r.w + r.e, 0), all = collect(oldRows);
  for (const [k, rows] of collect(newRows)) if (!all.has(k) || size(rows) >= size(all.get(k)) - .5) all.set(k, rows);
  return [...all.values()].flat();
}

// ---- Claude Code logs: one entry per response, with time, session and subagent ----
function readLogs(history) {
  const bases = process.env.CLAUDE_CONFIG_DIR?.split(',').map(s => s.trim()).filter(Boolean)
    ?? [path.join(homedir(), '.claude'), path.join(homedir(), '.config', 'claude')];
  const files = [];
  for (const base of bases) {
    const root = path.join(base, 'projects');
    let list; try { list = readdirSync(root, { recursive: true, withFileTypes: true }); } catch { continue; }
    for (const x of list) {
      if (!x.isFile() || !x.name.endsWith('.jsonl')) continue;
      const name = path.join(x.parentPath, x.name), parts = path.relative(root, name).split(path.sep);
      if (parts.length < 2) continue;
      try { files.push({ name, folder: parts[0], s: parts[1].replace(/\.jsonl$/, ''), sub: parts.length > 2, born: statSync(name).birthtimeMs }); } catch { }
    }
  }
  // a forked chat repeats the messages of the original: they stay with the oldest file
  files.sort((a, b) => a.born - b.born);
  const entries = new Map(), info = new Map(Object.entries(history?.sessions ?? {}).map(([s, [folder, title]]) => [s, { folder, auto: title }]));
  for (const [k, d, m, s, sub, i, o, r, w, w1] of history?.entries ?? []) entries.set(k, { d, m, s, sub: !!sub, i, o, r, w, w1 });
  const total = v => v.i + v.o + v.r + v.w;
  for (const f of files) {
    let text; try { text = readFileSync(f.name, 'utf8'); } catch { continue; }
    if (!info.has(f.s)) info.set(f.s, { folder: f.folder });
    const z = info.get(f.s);
    for (const line of text.split('\n')) {
      const title = !f.sub && (line.includes('"customTitle":') || line.includes('"aiTitle":'));
      if (!title && !line.includes('"usage"')) continue;
      let j; try { j = JSON.parse(line); } catch { continue; }
      if (typeof j.customTitle === 'string') z.custom = j.customTitle;
      if (typeof j.aiTitle === 'string') z.auto = j.aiTitle;
      const m = j.message, u = m?.usage, d = new Date(j.timestamp);
      if (!u || isNaN(d) || d > NOW || m.model === '<synthetic>') continue;
      const n = { d: +d, m: m.model, s: f.s, sub: f.sub || !!j.isSidechain, i: u.input_tokens ?? 0, o: u.output_tokens ?? 0,
        r: u.cache_read_input_tokens ?? 0, w: u.cache_creation_input_tokens ?? 0, w1: u.cache_creation?.ephemeral_1h_input_tokens ?? 0 };
      const id = m.id && j.requestId ? m.id + ':' + j.requestId : [f.s, j.uuid ?? +d, total(n)].join(':');
      const k = createHash('sha1').update(id).digest('base64url').slice(0, 16), v = entries.get(k);
      if (!v) entries.set(k, n);
      else if (total(n) > total(v)) entries.set(k, { ...n, d: v.d, s: v.s, sub: v.sub }); // the same response can appear several times: keep the most complete
    }
  }
  return { entries: [...entries].map(([k, v]) => ({ k, ...v })).sort((a, b) => a.d - b.d), info };
}

// Estimate: what a session would have saved by compacting the context every time it reached "at" tokens
const COMPACT = { at: 200e3, keep: 30e3, summary: 5e3 }; // "keep" tokens stay in the context, "summary" tokens are written
function analyze({ entries, info }, prices) {
  const rows = new Map(), sessions = new Map(), last = new Map(), pauses = [], turns = {}, projects = new Map();
  for (const { d: time, m, s, sub, i, o, r, w, w1 } of entries) {
    const d = new Date(time), l = prices[m] ?? {}, ctx = i + w + r;
    const long = ctx > 1e5 ? '_above_100k_tokens' : ''; // some models cost more above 100,000 tokens
    const p = k => l[k + long] ?? l[k] ?? 0;
    const c = i * p('input_cost_per_token') + o * p('output_cost_per_token') + r * p('cache_read_input_token_cost')
      + (w - w1) * p('cache_creation_input_token_cost') + w1 * p('cache_creation_input_token_cost_above_1hr');
    if (!sessions.has(s)) {
      const z = info.get(s);
      sessions.set(s, { id: s, title: z.custom || z.auto || null, p: projectName(z.folder), from: +d, to: +d, sim: 0, cut: 0 });
    }
    const S = sessions.get(s), g = dayOf(d), h = d.getHours(), k = [s, g, h, sub].join('|');
    // n requests, x sum of contexts, px largest context, mi minutes of activity
    S.to = +d;
    const pk = S.p + '|' + g, P = projects.get(pk) ?? { p: S.p, d: g, c: 0, t: 0 };
    P.c += c; P.t += ctx + o; projects.set(pk, P);
    const v = rows.get(k) ?? { s, d: g, h, b: sub ? 1 : 0, a: 'claude', n: 0, i: 0, o: 0, r: 0, w: 0, e: 0, c: 0, x: 0, px: 0, mi: 0 };
    v.n++; v.i += i; v.o += o; v.r += r; v.w += w; v.c += c; v.x += ctx; v.px = Math.max(v.px, ctx);
    if (!sub) {
      const q = last.get(s), grown = ctx - (q?.ctx ?? 0);
      (turns[s] ??= []).push([Math.round((d - S.from) / 1000), ctx, +c.toFixed(5)]);
      S.sim = Math.min(ctx, grown < 0 ? S.sim : S.sim + grown);
      S.cut += (ctx - S.sim) * p('cache_read_input_token_cost');
      if (S.sim >= COMPACT.at) {
        S.cut -= COMPACT.summary * p('output_cost_per_token') + COMPACT.keep * p('cache_creation_input_token_cost');
        S.sim = COMPACT.keep;
      }
      if (q) {
        const gap = d - q.d;
        if (gap <= 15 * MIN) v.mi += gap / MIN;
        // expired cache: after a pause the same context is written again instead of read
        const redone = Math.min(w, q.ctx - r);
        if (gap > q.ttl && ctx >= q.ctx * .8 && r < q.ctx * .5 && redone > 0) {
          const write = w1 ? p('cache_creation_input_token_cost_above_1hr') : p('cache_creation_input_token_cost');
          pauses.push({ s, d: g, h, min: Math.round(gap / MIN), t: redone, c: redone * (write - p('cache_read_input_token_cost')) });
        }
      }
      last.set(s, { d, ctx, ttl: w1 ? HOUR : w ? 5 * MIN : q?.ttl ?? 5 * MIN });
    }
    rows.set(k, v);
  }
  const short = v => { v.mi = Math.round(v.mi * 10) / 10; v.c = +v.c.toFixed(6); return v; };
  return { log: [...rows.values()].map(short), sessions: [...sessions.values()].map(({ sim, ...z }) => ({ ...z, cut: +Math.max(0, z.cut).toFixed(4) })), pauses, turns, projects: [...projects.values()], compact: COMPACT };
}

// ---- Hours of the other tools (Antigravity, Codex...) ----
// ccusage only groups by day, but a different time zone makes the day start at any hour.
// F(b) = usage in the 24 hours from b, so hour(b) = F(b) - F(b+1h) + hour(b+24h), starting from the end.
async function hoursOf(tool) {
  const F = new Map(), queue = [...Array(24).keys()], fields = ['i', 'o', 'r', 'w', 'e', 'c'];
  const read = async H => {
    const o = H <= 12 ? -H : 24 - H, zone = o === 0 ? 'UTC' : 'Etc/GMT' + (o < 0 ? '+' + -o : '-' + o);
    for (const x of (await ccusage(tool, 'daily', '--timezone', zone)).daily) {
      const v = { i: x.inputTokens, o: x.outputTokens, r: x.cacheReadTokens, w: x.cacheCreationTokens, c: x.totalCost };
      v.e = x.totalTokens - v.i - v.o - v.r - v.w;
      F.set(Date.parse((x.date ?? x.period) + 'T00:00:00Z') - o * HOUR, v);
    }
  };
  await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) await read(queue.shift()); }));
  if (!F.size) return [];
  const hours = new Map(), start = Math.min(...F.keys()), end = Math.max(...F.keys()) + 24 * HOUR, out = [];
  for (let b = end; b >= start; b -= HOUR) {
    const v = {};
    for (const k of fields) v[k] = (F.get(b)?.[k] ?? 0) - (F.get(b + HOUR)?.[k] ?? 0) + (hours.get(b + 24 * HOUR)?.[k] ?? 0);
    hours.set(b, v);
    if (v.i + v.o + v.r + v.w + v.e > .5) {
      const d = new Date(b), z = { d: dayOf(d), h: d.getHours(), a: tool };
      for (const k of fields) z[k] = Math.max(0, v[k]);
      out.push(z);
    }
  }
  return out;
}

try {
  const running = Promise.all([
    ccusage('--sections', 'daily,session', '--by-agent'),
    fetchPrices(),
    fetchRates(),
  ]);
  running.catch(() => { });
  await new Promise(r => setImmediate(r)); // let ccusage start while the logs are read
  const history = openHistory(), raw = readLogs(history);
  const [u, prices, rates] = await running;

  let rows = []; const totals = {};
  for (const g of u.daily) for (const a of g.agents ?? [g]) {
    totals[a.agent] = (totals[a.agent] ?? 0) + a.totalTokens;
    // tokens counted in the total but without a category (e.g. Antigravity reasoning)
    let extra = a.totalTokens - a.inputTokens - a.outputTokens - a.cacheReadTokens - a.cacheCreationTokens;
    for (const m of a.modelBreakdowns ?? []) {
      const l = prices[m.modelName] ?? prices['gemini/' + m.modelName];
      const h = m.cacheCreation1hTokens ?? 0, w = m.cacheCreationTokens;
      let saved = null;
      if (l?.input_cost_per_token && l.cache_read_input_token_cost != null) {
        const i = l.input_cost_per_token, w5 = l.cache_creation_input_token_cost ?? i;
        const w1 = l.cache_creation_input_token_cost_above_1hr ?? w5;
        // net savings: discounted reads minus the surcharge on writes
        saved = m.cacheReadTokens * (i - l.cache_read_input_token_cost) - (w - h) * (w5 - i) - h * (w1 - i);
      }
      rows.push({ d: g.period, a: a.agent, m: m.modelName, i: m.inputTokens, o: m.outputTokens,
        r: m.cacheReadTokens, w, c: m.cost, s: saved, e: extra });
      extra = 0;
    }
  }

  // hours of the other tools are recalculated only when their usage changes
  let old = {};
  try { old = JSON.parse(readFileSync(path.join(here, 'data.js'), 'utf8').replace(/^window\.DATA = |;\s*$/g, '')); } catch { }
  // the first history also takes the days that only the last data.js still has
  rows = keepLargest(history?.rows ?? old.rows ?? [], rows, r => r.a + '|' + r.d);
  const others = {};
  for (const [a, tokens] of Object.entries(totals)) {
    if (a === 'claude') continue;
    if (old.others?.[a]?.tokens === tokens) others[a] = old.others[a];
    // if a tool cannot be read, the page shows how much is missing
    else try { others[a] = { tokens, hours: await hoursOf(a) }; } catch { }
  }
  const hours = keepLargest(history?.hours ?? Object.values(old.others ?? {}).flatMap(x => x.hours), Object.values(others).flatMap(x => x.hours), r => r.a + '|' + r.d);
  for (const a of new Set(hours.map(r => r.a))) others[a] = { tokens: others[a]?.tokens ?? null, hours: hours.filter(r => r.a === a) };
  const used = { ...history?.used, ...Object.fromEntries(u.session.map(s => [s.agent + '|' + s.period, s.metadata?.lastActivity ?? null])) };
  const unpriced = [...new Set([...history?.unpriced ?? [], ...u.totals.unpricedModels ?? []])].filter(m => rows.some(r => r.m === m && !r.c));

  save('history.json', JSON.stringify({
    version: 1, entries: raw.entries.map(v => [v.k, v.d, v.m, v.s, v.sub ? 1 : 0, v.i, v.o, v.r, v.w, v.w1]),
    sessions: Object.fromEntries([...new Set(raw.entries.map(v => v.s))].map(s => { const z = raw.info.get(s); return [s, [z.folder, z.custom || z.auto || null]]; })),
    rows, hours, used, unpriced,
  }));

  save('data.js', 'window.DATA = ' + JSON.stringify({
    created: NOW.getTime(), language: settings.language ?? null, rows, ...analyze(raw, prices), others,
    rates: rates ?? old.rates ?? null, // offline: the last ones
    used: Object.entries(used).map(([k, u]) => ({ a: k.split('|')[0], u })),
    unpriced, noSavings: [...new Set(rows.filter(r => r.s == null).map(r => r.m))],
  }) + ';\n');
  saveStatus(null);
} catch (e) {
  // the previous data stays in place and the page shows a warning
  saveStatus(String(e.stderr || e.message || e).slice(0, 400));
  console.error('Update failed:', e.message);
  process.exitCode = 1;
}
