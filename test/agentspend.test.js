'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const { readClaude, readCodex, aggregate, costOf, parseArgs, shiftDay, windowDays, compareUsage, localDay, heatmap, renderHeatmap } = require('../bin/agentspend.js');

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

const span = { weeks: 2, end: '2026-12-23' };
const activity = (...dates) => dates.map(day => row('2026-12-' + day));

test('heatmap options use 12 weeks and accept an inclusive end', () => {
  assert.strictEqual(parseArgs(['--heatmap']).weeks, 12);
  const o = parseArgs(['--weeks', '4', '--heatmap', '--until', '2026-12-20', '--no-color']);
  assert.ok(o.heatmap);
  assert.strictEqual(o.weeks, 4);
  assert.strictEqual(o.until, '2026-12-20');
  assert.strictEqual(o.color, false);
  assert.strictEqual(parseArgs(['--weeks', '52']).weeks, 52);
});

test('weeks rejects invalid and missing values', () => {
  for (const v of ['0', '53', '1.5', 'x', undefined]) {
    assert.throws(() => parseArgs(['--weeks', v]), /--weeks must be an integer from 1 to 52/);
  }
  assert.throws(() => heatmap([], { weeks: 53 }), /--weeks/);
});

test('heatmap rejects explicit grouping, other ranges and formats', () => {
  for (const flags of ['--by day', '--since 2026-12-20', '--days 2', '--compare', '--csv', '--json']) {
    assert.throws(() => parseArgs([...flags.split(' '), '--heatmap']), /--heatmap cannot be combined/);
  }
});

test('heatmap fills two Monday weeks in order and excludes future usage', () => {
  const h = heatmap(activity(28, 13, 24, 27, 23, 14), span);
  assert.strictEqual(h.start, '2026-12-14');
  assert.strictEqual(h.last, '2026-12-27');
  assert.strictEqual(h.days.length, 14);
  h.days.forEach((d, i) => assert.strictEqual(d.day, shiftDay(h.start, i)));
  assert.strictEqual(h.total, 40);
  assert.ok(h.days.slice(10).every(d => !d.level && !d.total));
});

test('levels include the upper quartile boundary and combine same-day rows', () => {
  const h = heatmap(activity(15, 16, 16, 17, 17, 17, 18, 18, 18, 18), span);
  assert.strictEqual(h.max, 80);
  assert.deepStrictEqual(h.days.slice(0, 5).map(d => d.level), [0, 1, 2, 3, 4]);
});

test('streaks stop at the end date and restart across gaps', () => {
  const h = heatmap(activity(14, 15, 16, 16, 22, 23), span);
  assert.strictEqual(h.currentStreak, 2);
  assert.strictEqual(h.longestStreak, 3);
  assert.strictEqual(h.activeDays, 5);
  assert.strictEqual(h.total, 120);
  assert.deepStrictEqual(h.bestDay, { day: '2026-12-16', total: 40 });
  assert.strictEqual(heatmap(activity(22), span).currentStreak, 0);
});

test('priced days include cache tokens and report missing models once in range', () => {
  const prices = { m: { input: 1e6, output: 1e6 } };
  const h = heatmap([...activity(14, 14, 15), ...activity(15, 16).map(r => ({ ...r, model: 'unknown' })),
    { ...row('2026-12-24'), model: 'future' }], { ...span, prices });
  assert.deepStrictEqual(h.days.slice(0, 3).map(d => d.cost), [40, 20, 0]);
  assert.strictEqual(h.cost, 60);
  assert.deepStrictEqual(h.unpriced, ['unknown']);
  const out = renderHeatmap(h);
  assert.match(out, /Estimated cost: \$60\.00 \(unpriced: 1\)/);
  assert.doesNotMatch(out, /unknown/);
});

test('empty heatmap has zero levels and no best day or cost', () => {
  const h = heatmap([], span);
  assert.strictEqual(h.max, 0);
  assert.strictEqual(h.total, 0);
  assert.strictEqual(h.bestDay, null);
  assert.strictEqual(h.cost, null);
  assert.ok(h.days.every(d => d.level === 0 && d.cost === null));
  assert.match(renderHeatmap(h), /Best day: -/);
});

test('Monday and Sunday across New Year use Monday month labels', () => {
  for (const end of ['2027-01-04', '2027-01-10']) {
    const h = heatmap([row(end)], { weeks: 2, end });
    assert.strictEqual(h.start, '2026-12-28');
    assert.strictEqual(h.last, '2027-01-10');
    assert.strictEqual(h.currentStreak, 1);
    assert.match(renderHeatmap(h), /^    DecJan\n/);
  }
});

test('52 weeks include leap day', () => {
  const h = heatmap([row('2024-02-29')], { weeks: 52, end: '2024-03-03' });
  assert.strictEqual(h.days.length, 364);
  assert.strictEqual(h.days[360].total, 20);
});

test('plain heatmap shows the legend, axes and summary without escapes', () => {
  const out = renderHeatmap(heatmap(activity(23), span), { color: false });
  assert.doesNotMatch(out, /\x1b\[/);
  assert.match(out, /Dec.*Mon.*Wed.*Fri.*Less.*·.*░.*▒.*▓.*█.*More/s);
  assert.match(out, /Total: 20 tokens · Active days: 1\/14\nCurrent streak: 1 days · Longest streak: 1 days\nBest day: 2026-12-23 \(20 tokens\)\n$/);
});

test('color heatmap uses five reset-terminated backgrounds', () => {
  const out = renderHeatmap(heatmap([], span), { color: true });
  for (const n of [236, 22, 28, 34, 46]) assert.ok(out.includes(`\x1b[48;5;${n}m  \x1b[0m`));
});

test('malformed renderer inputs produce an empty summary', () => {
  for (const data of [null, undefined, {}, { weeks: 1, days: Array(7) },
    { ...heatmap([], span), bestDay: { day: '\x1b[2J', total: 1 } }]) {
    assert.match(renderHeatmap(data), /^Total: 0 tokens · Active days: 0\/0/);
  }
});

const mapCli = (...args) => execFileSync(process.execPath, [bin, '--heatmap', '--until', '2026-12-21',
  '--claude-dir', fx('claude'), '--codex-dir', fx('codex'), ...args],
{ encoding: 'utf8', stdio: 'pipe', env: { ...process.env, NO_COLOR: '1' } });

test('CLI heatmap combines tools without ANSI', () => {
  const out = mapCli('--weeks', '2');
  assert.match(out, /Total: 4,260 tokens/);
  assert.match(out, /Best day: 2026-12-20/);
  assert.doesNotMatch(out, /\x1b\[/);
});

test('CLI Codex activity falls on the preceding Sunday', () => {
  assert.match(mapCli('--tool', 'codex', '--weeks', '1'), /No usage found in the last 1 weeks/);
  assert.match(mapCli('--tool', 'codex', '--weeks', '2'), /Total: 3,080 tokens/);
});

test('CLI heatmap reports both empty directories', t => {
  const dir = tempDir(t);
  assert.strictEqual(mapCli('--claude-dir', dir, '--codex-dir', dir),
    `No usage found in the last 12 weeks. Checked:\n  ${dir}\n  ${dir}\n`);
});

test('CLI heatmap rejects JSON with exit code 2', () => {
  assert.throws(() => mapCli('--json'), e => e.status === 2 && /--heatmap cannot be combined/.test(e.stderr));
});

test('CLI heatmap warns about missing prices after the summary', t => {
  const file = path.join(tempDir(t), 'prices.json');
  fs.writeFileSync(file, '{}');
  assert.match(mapCli('--tool', 'codex', '--prices', file), /No price for: model-c \(counted as \$0\)\n$/);
});
