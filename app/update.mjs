// Reads usage from ccusage and the Claude Code logs, then writes data.js for dashboard.html.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFileSync, renameSync, readFileSync, readdirSync, statSync } from 'node:fs';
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
const npx = path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npx-cli.js');
const env = { ...process.env, CCUSAGE_TELEMETRY_DISABLED: '1', NO_COLOR: '1' };
const pathKey = Object.keys(env).find(k => k.toLowerCase() === 'path') ?? 'Path';
env[pathKey] = nodeDir + path.delimiter + (env[pathKey] ?? '');

const save = (name, text) => {
  const f = path.join(here, name);
  writeFileSync(f + '.tmp', text, 'utf8');
  renameSync(f + '.tmp', f);
};
const saveStatus = error => save('status.js', `window.UPDATE_ERROR = ${JSON.stringify(error)};\nwindow.UPDATE_TIME = ${Date.now()};\n`);

// Lets the "Update" button of the page start this script without a window, for the current Windows user only.
// The command is fixed: nothing from the link reaches it.
// Undo: reg delete HKCU\Software\Classes\ai-usage-dashboard /f
async function register() {
  const key = 'HKCU\\Software\\Classes\\ai-usage-dashboard';
  const reg = (...a) => promisify(execFile)('reg.exe', ['add', ...a, '/f'], { windowsHide: true });
  await reg(key, '/ve', '/d', 'URL:AI Usage Dashboard');
  await reg(key, '/v', 'URL Protocol', '/d', '');
  await reg(key + '\\shell\\open\\command', '/ve', '/d', `conhost.exe --headless "${process.execPath}" "${fileURLToPath(import.meta.url)}"`);
}
if (process.argv.includes('--register')) await register().catch(e => console.error('The Update button will not work:', e.message));

async function ccusage(...args) {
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

// ---- Claude Code logs: one entry per response, with time, session and subagent ----
function readLogs() {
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
  const entries = new Map(), info = new Map(); let noId = 0;
  const total = u => (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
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
      const k = m.id && j.requestId ? m.id + ':' + j.requestId : 'x' + noId++;
      const v = entries.get(k);
      if (!v) entries.set(k, { u, d, m: m.model, s: f.s, sub: f.sub || !!j.isSidechain });
      else if (total(u) > total(v.u)) v.u = u; // the same response can appear several times: keep the most complete
    }
  }
  return { entries: [...entries.values()].sort((a, b) => a.d - b.d), info };
}

function analyze({ entries, info }, prices) {
  const rows = new Map(), sessions = new Map(), last = new Map(), pauses = [];
  for (const { u, d, m, s, sub } of entries) {
    const i = u.input_tokens ?? 0, o = u.output_tokens ?? 0, r = u.cache_read_input_tokens ?? 0, w = u.cache_creation_input_tokens ?? 0;
    const w1 = u.cache_creation?.ephemeral_1h_input_tokens ?? 0, l = prices[m] ?? {}, ctx = i + w + r;
    const long = ctx > 1e5 ? '_above_100k_tokens' : ''; // some models cost more above 100,000 tokens
    const p = k => l[k + long] ?? l[k] ?? 0;
    const c = i * p('input_cost_per_token') + o * p('output_cost_per_token') + r * p('cache_read_input_token_cost')
      + (w - w1) * p('cache_creation_input_token_cost') + w1 * p('cache_creation_input_token_cost_above_1hr');
    if (!sessions.has(s)) {
      const z = info.get(s);
      sessions.set(s, { id: s, title: z.custom || z.auto || null, p: projectName(z.folder), from: +d, to: +d });
    }
    sessions.get(s).to = +d;
    const g = dayOf(d), h = d.getHours(), k = [s, g, h, sub].join('|');
    // n requests, x sum of contexts, px largest context, mi minutes of activity
    const v = rows.get(k) ?? { s, d: g, h, b: sub ? 1 : 0, a: 'claude', n: 0, i: 0, o: 0, r: 0, w: 0, e: 0, c: 0, x: 0, px: 0, mi: 0 };
    v.n++; v.i += i; v.o += o; v.r += r; v.w += w; v.c += c; v.x += ctx; v.px = Math.max(v.px, ctx);
    if (!sub) {
      const q = last.get(s);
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
  return { log: [...rows.values()].map(short), sessions: [...sessions.values()], pauses };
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
    ccusage('claude', 'daily', '--instances').catch(() => null),
    fetchPrices(),
    fetchRates(),
  ]);
  running.catch(() => { });
  await new Promise(r => setImmediate(r)); // let ccusage start while the logs are read
  const raw = readLogs();
  const [u, byProject, prices, rates] = await running;

  const rows = [], noSavings = new Set(), totals = {};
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
      } else noSavings.add(m.modelName);
      rows.push({ d: g.period, a: a.agent, m: m.modelName, i: m.inputTokens, o: m.outputTokens,
        r: m.cacheReadTokens, w, c: m.cost, s: saved, e: extra });
      extra = 0;
    }
  }

  const projects = new Map();
  for (const [folder, days] of Object.entries(byProject?.projects ?? {})) for (const x of days) {
    const n = projectName(folder), k = n + '|' + x.date;
    const v = projects.get(k) ?? { p: n, d: x.date, c: 0, t: 0 };
    v.c += x.totalCost; v.t += x.totalTokens; projects.set(k, v);
  }

  // hours of the other tools are recalculated only when their usage changes
  let old = {};
  try { old = JSON.parse(readFileSync(path.join(here, 'data.js'), 'utf8').replace(/^window\.DATA = |;\s*$/g, '')); } catch { }
  const others = {};
  for (const [a, tokens] of Object.entries(totals)) {
    if (a === 'claude') continue;
    if (old.others?.[a]?.tokens === tokens) others[a] = old.others[a];
    // if a tool cannot be read, the page shows how much is missing
    else try { others[a] = { tokens, hours: await hoursOf(a) }; } catch { }
  }

  save('data.js', 'window.DATA = ' + JSON.stringify({
    created: NOW.getTime(), language: settings.language ?? null, rows, projects: [...projects.values()], ...analyze(raw, prices), others,
    rates: rates ?? old.rates ?? null, // offline: the last ones
    used: u.session.map(s => ({ a: s.agent, u: s.metadata?.lastActivity ?? null })),
    unpriced: u.totals.unpricedModels ?? [], noSavings: [...noSavings],
  }) + ';\n');
  saveStatus(null);
} catch (e) {
  // the previous data stays in place and the page shows a warning
  saveStatus(String(e.stderr || e.message || e).slice(0, 400));
  console.error('Update failed:', e.message);
  process.exitCode = 1;
}
