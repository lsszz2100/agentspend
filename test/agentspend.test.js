'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const { readClaude, readCodex, aggregate, costOf, parseArgs, shiftDay, windowDays, compareUsage, localDay } = require('../bin/agentspend.js');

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
  assert.throws(() => parseArgs(['--by', 'year']), /--by/);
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

const fs = require('node:fs');
const os = require('node:os');
const cli = (...args) => execFileSync(process.execPath, [bin,
  '--claude-dir', fx('claude'), '--codex-dir', fx('codex'), ...args], { encoding: 'utf8', stdio: 'pipe' });
const period = ['--since', '2026-12-21', '--until', '2026-12-21'];
const row = (day) => ({ ts: day + 'T12:00:00', tool: 'claude', model: 'm',
  input: 10, output: 2, cacheRead: 3, cacheWrite: 5 });

test('parseArgs accepts week, month, CSV and bounded comparisons', () => {
  for (const by of ['week', 'month']) assert.equal(parseArgs(['--by', by]).by, by);
  assert.equal(parseArgs(['--csv']).csv, true);
  assert.equal(parseArgs(['--compare', ...period]).compare, true);
  assert.throws(() => parseArgs(['--by', 'year']), /day, week, month, project, model or tool/);
});

test('parseArgs rejects incomplete comparisons and conflicting formats', () => {
  for (const args of [[], period.slice(0, 2), period.slice(2)]) {
    assert.throws(() => parseArgs(['--compare', ...args]), /--compare needs --since and --until, or --days N/);
  }
  assert.throws(() => parseArgs(['--json', '--csv']), /--json and --csv cannot be combined/);
  assert.throws(() => parseArgs(['--compare', '--csv']), /--compare cannot be combined with --csv/);
});

test('dates must exist and ranges must be ordered', () => {
  assert.throws(() => parseArgs(['--since', '2026-02-31']), /YYYY-MM-DD/);
  assert.throws(() => parseArgs([...period, '--until', '2026-12-20']), /after/);
});

test('days includes today and takes priority for comparison', () => {
  const opts = parseArgs(['--compare', '--days', '7', ...period]);
  assert.equal(opts.until, localDay(new Date()));
  assert.equal(windowDays(opts.since, opts.until), 7);
});

test('calendar arithmetic crosses years, leap days and DST', () => {
  assert.equal(shiftDay('2027-01-01', -1), '2026-12-31');
  assert.equal(shiftDay('2024-03-01', -1), '2024-02-29');
  assert.equal(windowDays('2024-02-28', '2024-03-01'), 3);
  assert.equal(windowDays('2026-03-07', '2026-03-09'), 3);
});

const boundary = ['2027-01-01', '2026-12-31', '2026-12-21', '2026-12-20'].map(row);
test('weeks start Monday and span New Year', () => {
  assert.deepStrictEqual(aggregate(boundary, 'week').list.map(g => [g.key, g.calls]),
    [['2026-12-14', 1], ['2026-12-21', 1], ['2026-12-28', 2]]);
});

test('months sort chronologically across years', () => {
  assert.deepStrictEqual(aggregate(boundary, 'month').list.map(g => [g.key, g.calls]),
    [['2026-12', 3], ['2027-01', 1]]);
});

test('compareUsage sums all token categories and tool calls', async () => {
  const rows = [...await readClaude(fx('claude')), ...await readCodex(fx('codex'))];
  const day = r => localDay(new Date(r.ts));
  const c = compareUsage(rows.filter(r => day(r) === '2026-12-21'), rows.filter(r => day(r) === '2026-12-20'));
  assert.equal(c.current.cost, null);
  assert.equal(c.current.total, 1000);
  assert.equal(c.previous.total, 3260);
  assert.equal(c.deltaPct, -2260 / 3260 * 100);
  assert.equal(c.tools.codex.deltaPct, -100);
  assert.equal(c.tools.claude.calls.current, 1);
});

test('zero baseline yields null percentages and priced totals', () => {
  const c = compareUsage([row('2026-12-21')], [], { m: { input: 1, output: 1 } });
  assert.equal(c.current.cost, 20 / 1e6);
  assert.equal(c.previous.cost, 0);
  assert.equal(c.deltaPct, null);
  assert.equal(c.tools.codex.deltaPct, null);
});

test('CLI JSON limits grouped rows to the current period', () => {
  const { comparison: c, rows } = JSON.parse(cli('--json', '--compare', ...period));
  assert.deepStrictEqual(rows.map(r => r.total), [1000]);
  assert.equal(c.current.total, 1000);
  assert.equal(c.previous.total, 3260);
  assert.equal(c.previous.from, '2026-12-20');
  assert.equal(c.tools.claude.current, 1000);
  assert.equal(c.tools.claude.previous, 180);
});

test('CLI weekly JSON omits comparison by default', () => {
  const j = JSON.parse(cli('--by', 'week', '--json'));
  assert.deepStrictEqual(j.rows.map(r => r.key), ['2026-12-14', '2026-12-21']);
  assert.ok(!('comparison' in j));
});

test('CLI comparison handles empty periods and tool filtering', () => {
  const empty = cli('--compare', '--since', '2026-12-24', '--until', '2026-12-25');
  assert.match(empty, /2026-12-24\.\.2026-12-25 vs 2026-12-22\.\.2026-12-23/);
  assert.match(empty, /total.*\(same\)/);
  assert.match(cli('--compare', '--tool', 'codex', ...period), /total.*\(-100.0%\)/);
  assert.match(cli('--compare', '--since', '2026-12-20', '--until', '2026-12-20'), /total.*\(new\)/);
});

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentspend-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('CLI model CSV quotes special keys, blocks formulas and fixes cost precision', t => {
  const dir = tempDir(t);
  const models = ['a,"b"\nc', '=x', '+x', '-x', '@x'];
  const logs = models.map((model, i) => JSON.stringify({ timestamp: '2026-12-21T12:00:00',
    message: { id: String(i), model, usage: { input_tokens: 1000, output_tokens: '=bad' } } }));
  fs.writeFileSync(path.join(dir, 'log.jsonl'), logs.join('\n'));
  const file = path.join(dir, 'prices.json');
  fs.writeFileSync(file, JSON.stringify({ '=x': { input: 2 } }));
  const args = ['--csv', '--by', 'model', '--tool', 'claude', '--claude-dir', dir];
  const header = 'key,input,output,cache_read,cache_write,total,calls';
  const csv = cli(...args);
  assert.ok(csv.startsWith(header + '\n"a,""b""\nc",1000,0,0,0,1000,1\n'));
  for (const model of models.slice(1)) assert.ok(csv.includes("\n'" + model + ',1000,0,0,0,1000,1\n'));
  assert.ok(csv.endsWith('\n'));
  const priced = cli(...args, '--prices', file);
  assert.ok(priced.startsWith(header + ',cost_usd\n'));
  assert.ok(priced.includes("'=x,1000,0,0,0,1000,1,0.0020\n"));
});

test('CLI rejects invalid prices', t => {
  const file = path.join(tempDir(t), 'prices.json');
  for (const value of ['-1', '"2"', '1e999']) {
    fs.writeFileSync(file, '{"m":{"input":' + value + '}}');
    assert.throws(() => cli('--prices', file), /non-negative number/);
  }
});
