// Runs update.mjs on made-up logs, in a temporary folder: node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = mkdtempSync(path.join(tmpdir(), 'ai-usage-')), app = path.join(root, 'app'), home = path.join(root, 'home');
const logs = path.join(home, '.claude', 'projects', 'sample');
mkdirSync(app); mkdirSync(logs, { recursive: true });
cpSync(path.join(import.meta.dirname, '..', 'app', 'update.mjs'), path.join(app, 'update.mjs'));
test.after(() => rmSync(root, { recursive: true, force: true }));

const at = (daysAgo, minutes) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(10, minutes, 0, 0); return d.toISOString(); };
const reply = (id, time, read) => JSON.stringify({ type: 'assistant', timestamp: time, requestId: 'req_' + id, uuid: id, sessionId: 's', version: '2.0.0',
  message: { id: 'msg_' + id, model: 'claude-opus-5-5', role: 'assistant', content: [], usage: { input_tokens: 10, output_tokens: 100, cache_creation_input_tokens: 1000, cache_read_input_tokens: read } } });
const write = (name, lines) => writeFileSync(path.join(logs, name + '.jsonl'), lines.join('\n') + '\n');
function update() {
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  for (const k of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME']) delete env[k];
  execFileSync(process.execPath, [path.join(app, 'update.mjs')], { env, stdio: 'inherit' });
  return JSON.parse(readFileSync(path.join(app, 'data.js'), 'utf8').replace(/^window\.DATA = |;\s*$/g, ''));
}
const sum = (a, k) => a.reduce((s, x) => s + x[k], 0);
const first = [reply('a', at(20, 0), 50000), reply('b', at(20, 5), 210000), reply('c', at(20, 9), 215000)];

test('reads the logs', () => {
  write('one', first);
  const d = update();
  assert.equal(sum(d.log, 'n'), 3);
  assert.equal(sum(d.rows, 'r'), 475000);
  assert.ok(sum(d.rows, 'c') > 0);
  assert.ok(Math.abs(sum(d.rows, 'c') - sum(d.log, 'c')) < 1e-4);
  assert.equal(d.turns.one.length, 3);
});
test('keeps the usage of deleted logs, and counts the messages of a forked chat once', () => {
  rmSync(path.join(logs, 'one.jsonl'));
  write('two', [...first, reply('d', at(2, 0), 1000)]);
  const d = update();
  assert.equal(sum(d.log, 'n'), 4);
  assert.equal(d.turns.one.length, 3);
  assert.equal(sum(d.rows, 'r'), 476000);
  rmSync(path.join(logs, 'two.jsonl'));
  write('three', [reply('e', at(1, 0), 500)]);
  const later = update();
  assert.equal(sum(later.log, 'n'), 5);
  assert.equal(sum(later.rows, 'r'), 476500);
  assert.equal(sum(later.projects, 't'), sum(later.rows, 'r') + 5 * 1110);
});
test('recovers from a damaged history', () => {
  writeFileSync(path.join(app, 'history.json'), '{"entries":[');
  const d = update();
  assert.equal(d.turns.one.length, 3);
  assert.ok(readdirSync(app).some(f => f.startsWith('history.damaged-')));
});
