// Legge i consumi con ccusage e dai log di Claude Code e li salva in dati.js, che pagina.html mostra.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFileSync, renameSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CCUSAGE = 'ccusage@20.1.4'; // cambia qui per usare una versione più recente
const PREZZI = 'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json';
const ADESSO = new Date();
const ORA = 3600e3, MIN = 60e3;
const qui = path.dirname(fileURLToPath(import.meta.url));
const nodeDir = path.dirname(process.execPath);
const npx = path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npx-cli.js');
const env = { ...process.env, CCUSAGE_TELEMETRY_DISABLED: '1', NO_COLOR: '1' };
const pathKey = Object.keys(env).find(k => k.toLowerCase() === 'path') ?? 'Path';
env[pathKey] = nodeDir + path.delimiter + (env[pathKey] ?? '');

const salva = (nome, testo) => {
  const f = path.join(qui, nome);
  writeFileSync(f + '.tmp', testo, 'utf8');
  renameSync(f + '.tmp', f);
};
async function ccusage(...args) {
  const { stdout } = await promisify(execFile)(process.execPath, [npx, '--yes', CCUSAGE, ...args, '--json'],
    { env, windowsHide: true, maxBuffer: 256 * 1024 * 1024, timeout: 120000 });
  return JSON.parse(stdout.slice(stdout.indexOf('{')));
}
async function prezzi() {
  try {
    const r = await fetch(PREZZI, { signal: AbortSignal.timeout(8000) });
    return r.ok ? await r.json() : {};
  } catch { return {}; }
}
const giornoDi = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

// impostazioni.json (facoltativo): { "gruppi": { "Nome": "testo" } } riunisce sotto "Nome"
// tutte le cartelle che contengono "testo"
let gruppi = [];
try {
  const x = JSON.parse(readFileSync(path.join(qui, 'impostazioni.json'), 'utf8').replace(/^\uFEFF/, ''));
  gruppi = Object.entries(x.gruppi ?? {}).map(([nome, testo]) => [nome, String(testo).toLowerCase().replace(/[^a-z0-9]/g, '-')]);
} catch (e) { if (e.code !== 'ENOENT') console.error('impostazioni.json ignorato:', e.message); }

const pulisci = s => s.replace(/[^a-zA-Z0-9]/g, '-');
const casa = pulisci(homedir()) + '-';
function nomeProgetto(cartella) {
  let n = cartella.startsWith(casa) ? cartella.slice(casa.length) : cartella;
  if (n.includes('scratch-workspaces')) return 'Senza cartella';
  for (const [nome, testo] of gruppi) if (n.toLowerCase().includes(testo)) return nome;
  n = n.split('--claude-worktrees-')[0];
  n = n.replace(/^((OneDrive|Documenti|Documents|Desktop|Claude|Dev)-)+/, '');
  const meta = (n.length - 1) / 2;
  if (n[meta] === '-' && n.slice(0, meta) === n.slice(meta + 1)) n = n.slice(0, meta);
  return n.replace(/-+/g, ' ').trim() || 'Cartella utente';
}

// ---- Log di Claude Code: una voce per risposta, con ora, sessione e subagente ----
function leggiLog() {
  const basi = process.env.CLAUDE_CONFIG_DIR?.split(',').map(s => s.trim()).filter(Boolean)
    ?? [path.join(homedir(), '.claude'), path.join(homedir(), '.config', 'claude')];
  const file = [];
  for (const base of basi) {
    const radice = path.join(base, 'projects');
    let elenco; try { elenco = readdirSync(radice, { recursive: true, withFileTypes: true }); } catch { continue; }
    for (const x of elenco) {
      if (!x.isFile() || !x.name.endsWith('.jsonl')) continue;
      const nome = path.join(x.parentPath, x.name), parti = path.relative(radice, nome).split(path.sep);
      if (parti.length < 2) continue;
      try { file.push({ nome, cartella: parti[0], s: parti[1].replace(/\.jsonl$/, ''), sub: parti.length > 2, nato: statSync(nome).birthtimeMs }); } catch { }
    }
  }
  // una chat duplicata ripete i messaggi dell'originale: restano assegnati al file più vecchio
  file.sort((a, b) => a.nato - b.nato);
  const voci = new Map(), info = new Map(); let senzaId = 0;
  const tot = u => (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
  for (const f of file) {
    let testo; try { testo = readFileSync(f.nome, 'utf8'); } catch { continue; }
    if (!info.has(f.s)) info.set(f.s, { cartella: f.cartella });
    const z = info.get(f.s);
    for (const riga of testo.split('\n')) {
      const titolo = !f.sub && (riga.includes('"customTitle":') || riga.includes('"aiTitle":'));
      if (!titolo && !riga.includes('"usage"')) continue;
      let j; try { j = JSON.parse(riga); } catch { continue; }
      if (typeof j.customTitle === 'string') z.scelto = j.customTitle;
      if (typeof j.aiTitle === 'string') z.auto = j.aiTitle;
      const m = j.message, u = m?.usage, d = new Date(j.timestamp);
      if (!u || isNaN(d) || d > ADESSO || m.model === '<synthetic>') continue;
      const k = m.id && j.requestId ? m.id + ':' + j.requestId : 'x' + senzaId++;
      const v = voci.get(k);
      if (!v) voci.set(k, { u, d, m: m.model, s: f.s, sub: f.sub || !!j.isSidechain });
      else if (tot(u) > tot(v.u)) v.u = u;
    }
  }
  return { voci: [...voci.values()].sort((a, b) => a.d - b.d), info };
}

function analizza({ voci, info }, listino) {
  const righe = new Map(), sessioni = new Map(), prima = new Map(), pause = [];
  for (const { u, d, m, s, sub } of voci) {
    const i = u.input_tokens ?? 0, o = u.output_tokens ?? 0, r = u.cache_read_input_tokens ?? 0, w = u.cache_creation_input_tokens ?? 0;
    const w1 = u.cache_creation?.ephemeral_1h_input_tokens ?? 0, l = listino[m] ?? {}, ctx = i + w + r;
    const lungo = ctx > 1e5 ? '_above_100k_tokens' : ''; // alcuni modelli costano di più oltre 100.000 token
    const p = k => l[k + lungo] ?? l[k] ?? 0;
    const c = i * p('input_cost_per_token') + o * p('output_cost_per_token') + r * p('cache_read_input_token_cost')
      + (w - w1) * p('cache_creation_input_token_cost') + w1 * p('cache_creation_input_token_cost_above_1hr');
    if (!sessioni.has(s)) {
      const z = info.get(s);
      sessioni.set(s, { id: s, ti: z.scelto || z.auto || 'Senza titolo', p: nomeProgetto(z.cartella), da: +d, a: +d });
    }
    sessioni.get(s).a = +d;
    const g = giornoDi(d), h = d.getHours(), k = [s, g, h, sub].join('|');
    // n richieste, x somma dei contesti, px contesto massimo, mi minuti di attività
    const v = righe.get(k) ?? { s, g, h, b: sub ? 1 : 0, a: 'claude', n: 0, i: 0, o: 0, r: 0, w: 0, e: 0, c: 0, x: 0, px: 0, mi: 0 };
    v.n++; v.i += i; v.o += o; v.r += r; v.w += w; v.c += c; v.x += ctx; v.px = Math.max(v.px, ctx);
    if (!sub) {
      const q = prima.get(s);
      if (q) {
        const stacco = d - q.d;
        if (stacco <= 15 * MIN) v.mi += stacco / MIN;
        // cache scaduta: dopo una pausa lo stesso contesto viene riscritto invece che riletto
        const rifatti = Math.min(w, q.ctx - r);
        if (stacco > q.durata && ctx >= q.ctx * .8 && r < q.ctx * .5 && rifatti > 0) {
          const scrivi = w1 ? p('cache_creation_input_token_cost_above_1hr') : p('cache_creation_input_token_cost');
          pause.push({ s, g, h, min: Math.round(stacco / MIN), t: rifatti, c: rifatti * (scrivi - p('cache_read_input_token_cost')) });
        }
      }
      prima.set(s, { d, ctx, durata: w1 ? ORA : w ? 5 * MIN : q?.durata ?? 5 * MIN });
    }
    righe.set(k, v);
  }
  const corto = v => { v.mi = Math.round(v.mi * 10) / 10; v.c = +v.c.toFixed(6); return v; };
  return { log: [...righe.values()].map(corto), sessioni: [...sessioni.values()], pause };
}

// ---- Ore degli altri strumenti (Antigravity, Codex...) ----
// ccusage raggruppa solo per giorno, ma cambiando fuso orario il giorno può iniziare a ogni ora.
// F(b) = consumo nelle 24 ore da b, quindi ora(b) = F(b) - F(b+1h) + ora(b+24h), partendo dalla fine.
async function oreAltri(strumento) {
  const F = new Map(), coda = [...Array(24).keys()], campi = ['i', 'o', 'r', 'w', 'e', 'c'];
  const leggi = async H => {
    const o = H <= 12 ? -H : 24 - H, fuso = o === 0 ? 'UTC' : 'Etc/GMT' + (o < 0 ? '+' + -o : '-' + o);
    for (const x of (await ccusage(strumento, 'daily', '--timezone', fuso)).daily) {
      const v = { i: x.inputTokens, o: x.outputTokens, r: x.cacheReadTokens, w: x.cacheCreationTokens, c: x.totalCost };
      v.e = x.totalTokens - v.i - v.o - v.r - v.w;
      F.set(Date.parse((x.date ?? x.period) + 'T00:00:00Z') - o * ORA, v);
    }
  };
  await Promise.all(Array.from({ length: 6 }, async () => { while (coda.length) await leggi(coda.shift()); }));
  if (!F.size) return [];
  const ore = new Map(), inizio = Math.min(...F.keys()), fine = Math.max(...F.keys()) + 24 * ORA, out = [];
  for (let b = fine; b >= inizio; b -= ORA) {
    const v = {};
    for (const k of campi) v[k] = (F.get(b)?.[k] ?? 0) - (F.get(b + ORA)?.[k] ?? 0) + (ore.get(b + 24 * ORA)?.[k] ?? 0);
    ore.set(b, v);
    if (v.i + v.o + v.r + v.w + v.e > .5) {
      const d = new Date(b); for (const k of campi) v[k] = Math.max(0, v[k]);
      out.push({ g: giornoDi(d), h: d.getHours(), a: strumento, ...v });
    }
  }
  return out;
}

try {
  const inCorso = Promise.all([
    ccusage('--sections', 'daily,session', '--by-agent'),
    ccusage('claude', 'daily', '--instances').catch(() => null),
    prezzi(),
  ]);
  inCorso.catch(() => { });
  await new Promise(r => setImmediate(r)); // fa partire ccusage mentre si leggono i log
  const grezzi = leggiLog();
  const [u, p, listino] = await inCorso;

  const righe = [], senzaRisparmio = new Set(), totali = {};
  for (const g of u.daily) for (const a of g.agents ?? [g]) {
    totali[a.agent] = (totali[a.agent] ?? 0) + a.totalTokens;
    // token contati nel totale ma senza categoria (es. ragionamento di Antigravity)
    let extra = a.totalTokens - a.inputTokens - a.outputTokens - a.cacheReadTokens - a.cacheCreationTokens;
    for (const m of a.modelBreakdowns ?? []) {
      const l = listino[m.modelName] ?? listino['gemini/' + m.modelName];
      const h = m.cacheCreation1hTokens ?? 0, w = m.cacheCreationTokens;
      let risparmio = null;
      if (l?.input_cost_per_token && l.cache_read_input_token_cost != null) {
        const i = l.input_cost_per_token, w5 = l.cache_creation_input_token_cost ?? i;
        const w1 = l.cache_creation_input_token_cost_above_1hr ?? w5;
        // risparmio netto: letture scontate meno il sovrapprezzo delle scritture
        risparmio = m.cacheReadTokens * (i - l.cache_read_input_token_cost) - (w - h) * (w5 - i) - h * (w1 - i);
      } else senzaRisparmio.add(m.modelName);
      righe.push({ g: g.period, a: a.agent, m: m.modelName, i: m.inputTokens, o: m.outputTokens,
        r: m.cacheReadTokens, w, c: m.cost, s: risparmio, e: extra });
      extra = 0;
    }
  }

  const prog = new Map();
  for (const [cartella, giorni] of Object.entries(p?.projects ?? {})) for (const x of giorni) {
    const n = nomeProgetto(cartella), k = n + '|' + x.date;
    const v = prog.get(k) ?? { p: n, g: x.date, c: 0, t: 0 };
    v.c += x.totalCost; v.t += x.totalTokens; prog.set(k, v);
  }

  // le ore degli altri strumenti si ricalcolano solo se i loro consumi sono cambiati
  let vecchi = {};
  try { vecchi = JSON.parse(readFileSync(path.join(qui, 'dati.js'), 'utf8').replace(/^window\.DATI = |;\s*$/g, '')).altri ?? {}; } catch { }
  const altri = {};
  for (const [s, token] of Object.entries(totali)) {
    if (s === 'claude') continue;
    if (vecchi[s]?.token === token) altri[s] = vecchi[s];
    // se uno strumento non si riesce a leggere, la pagina segnala quanto manca
    else try { altri[s] = { token, ore: await oreAltri(s) }; } catch { }
  }

  const dati = {
    creato: ADESSO.getTime(), righe, progetti: [...prog.values()], ...analizza(grezzi, listino), altri,
    usate: u.session.map(s => ({ a: s.agent, u: s.metadata?.lastActivity ?? null })),
    totale: { costo: u.totals.totalCost, token: u.totals.totalTokens },
    senzaPrezzo: u.totals.unpricedModels ?? [], senzaRisparmio: [...senzaRisparmio],
  };
  salva('dati.js', 'window.DATI = ' + JSON.stringify(dati) + ';\n');
  salva('stato.js', 'window.ERRORE = null;\n');
} catch (e) {
  // i dati precedenti restano al loro posto e la pagina avvisa
  salva('stato.js', 'window.ERRORE = ' + JSON.stringify(String(e.stderr || e.message || e).slice(0, 400)) + ';\n');
  console.error('Aggiornamento non riuscito:', e.message);
  process.exitCode = 1;
}
