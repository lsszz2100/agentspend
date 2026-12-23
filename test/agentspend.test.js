'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const { readClaude, readCodex, aggregate, costOf, parseArgs } = require('../bin/agentspend.js');

const fx = (...p) => path.join(__dirname, 'fixtures', ...p);
const bin = path.join(__dirname, '..', 'bin', 'agentspend.js');

test('claude: streamed duplicates counted once, last usage wins; synthetic and bad lines skipped', async () => {
  const rows = await readClaude(fx('claude'));
  assert.strictEqual(rows.length, 2);
  const a = rows.find((r) => r.model === 'model-a');
  assert.deepStrictEqual(
    { input: a.input, output: a.output, cacheRead: a.cacheRead, cacheWrite: a.cacheWrite, project: a.project },
    { input: 10, output: 50, cacheRead: 100, cacheWrite: 20, project: 'demo-app' },
  );
});

test('codex: running totals become per-turn deltas, cached split out of input, repeats ignored', async () => {
  const rows = await readCodex(fx('codex'));
  assert.strictEqual(rows.length, 2);
  assert.deepStrictEqual(rows.map((r) => [r.input, r.cacheRead, r.output]), [[600, 400, 30], [0, 2000, 50]]);
  assert.ok(rows.every((r) => r.model === 'model-c' && r.project === 'codex-proj'));
});

test('aggregate by model with prices; unknown models reported', async () => {
  const rows = [...(await readClaude(fx('claude'))), ...(await readCodex(fx('codex')))];
  const prices = { 'model-a': { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 1.25 } };
  const { list, unpriced } = aggregate(rows, 'model', prices);
  const a = list.find((g) => g.key === 'model-a');
  assert.ok(Math.abs(a.cost - (10 * 1 + 50 * 2 + 100 * 0.1 + 20 * 1.25) / 1e6) < 1e-12);
  assert.deepStrictEqual(unpriced.sort(), ['model-b', 'model-c']);
});

test('costOf: cache prices fall back to input price', () => {
  const r = { model: 'm', input: 0, output: 0, cacheRead: 1e6, cacheWrite: 1e6 };
  assert.strictEqual(costOf(r, { m: { input: 2 } }), 4);
  assert.strictEqual(costOf(r, null), null);
});

test('parseArgs rejects bad input', () => {
  assert.throws(() => parseArgs(['--by', 'week']), /--by/);
  assert.throws(() => parseArgs(['--since', '12/20']), /YYYY-MM-DD/);
  assert.throws(() => parseArgs(['--days', '0']), /positive/);
  assert.throws(() => parseArgs(['--since']), /needs a value/);
});

test('CLI end to end: JSON output with date filter', () => {
  const out = execFileSync(process.execPath, [bin, '--json', '--by', 'tool', '--since', '2026-12-20', '--until', '2026-12-20',
    '--claude-dir', fx('claude'), '--codex-dir', fx('codex')], { encoding: 'utf8' });
  const j = JSON.parse(out);
  const byTool = Object.fromEntries(j.rows.map((r) => [r.key, r.total]));
  assert.deepStrictEqual(byTool, { claude: 180, codex: 3080 });
});
