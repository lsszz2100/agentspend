#!/usr/bin/env node
'use strict';
// agentspend — local token usage report for Claude Code and Codex CLI.
// Reads only local log files. Sends nothing anywhere. No dependencies.

const fs = require('fs');
const path = require('path');
const os = require('os');
const readline = require('readline');

const HELP = `agentspend — see how many tokens your coding agents used

Usage: agentspend [options]

  --by <day|week|month|project|model|tool>  group rows (default: day, weeks start Monday)
  --since <YYYY-MM-DD>           only count usage on/after this date
  --until <YYYY-MM-DD>           only count usage on/before this date
  --days <n>                     last n days including today
  --heatmap                      activity heatmap of daily tokens (GitHub-style, last 12 weeks)
  --weeks <n>                    weeks shown by --heatmap (default: 12, 1..52)
  --no-color                     no ANSI colors (also honors NO_COLOR)
  --compare                      previous equal period (--days or --since and --until)
  --csv                          grouped CSV (excludes --json and --compare)
  --tool <claude|codex>          only one tool
  --prices <file.json>           per-model USD per 1M tokens, to show cost
  --json                         machine-readable output
  --claude-dir <dir>             default: ~/.claude/projects
  --codex-dir <dir>              default: ~/.codex/sessions
  -h, --help

Prices file example:
  { "my-model": { "input": 3, "output": 15, "cacheRead": 0.3, "cacheWrite": 3.75 } }
`;

function parseArgs(argv) {
  const o = { by: 'day', json: false, weeks: 12 };
  let days, explicitBy;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    switch (a) {
      case '--by': explicitBy = true; o.by = next(); break;
      case '--since': o.since = next(); break;
      case '--until': o.until = next(); break;
      case '--days': {
        const n = Number(next());
        if (!Number.isInteger(n) || n < 1) throw new Error('--days must be a positive integer');
        days = n;
        break;
      }
      case '--tool': o.tool = next(); break;
      case '--prices': o.prices = next(); break;
      case '--heatmap': o.heatmap = true; break;
      case '--no-color': o.color = false; break;
      case '--weeks':
        o.weeks = Number(argv[++i]);
        if (!validWeeks(o.weeks)) throw new Error('--weeks must be an integer from 1 to 52');
        break;
      case '--compare': o.compare = true; break;
      case '--csv': o.csv = true; break;
      case '--json': o.json = true; break;
      case '--claude-dir': o.claudeDir = next(); break;
      case '--codex-dir': o.codexDir = next(); break;
      case '-h': case '--help': o.help = true; break;
      default: throw new Error(`unknown option: ${a}`);
    }
  }
  if (![...Object.keys(dateKeys), 'project', 'model', 'tool'].includes(o.by)) throw new Error('--by must be day, week, month, project, model or tool');
  if (o.tool && !['claude', 'codex'].includes(o.tool)) throw new Error('--tool must be claude or codex');
  for (const k of ['since', 'until']) {
    if (o[k] !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(o[k]) || shiftDay(o[k], 0) !== o[k])) throw new Error(`--${k} must be YYYY-MM-DD`);
  }
  if (o.json && o.csv) throw new Error('--json and --csv cannot be combined');
  if (o.compare && o.csv) throw new Error('--compare cannot be combined with --csv');
  if (o.heatmap && (explicitBy || o.since || days || o.compare || o.csv || o.json)) {
    throw new Error('--heatmap cannot be combined with --by, --since, --days, --compare, --csv or --json');
  }
  if (days) {
    const today = localDay(new Date());
    o.since = shiftDay(today, 1 - days);
    if (o.compare) o.until = today;
    else o.until ??= today;
  }
  if (o.compare && !(o.since && o.until)) throw new Error('--compare needs --since and --until, or --days N');
  if (o.since > o.until) throw new Error('--since must not be after --until');
  return o;
}

function localDay(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const DAY_MS = 86400000;

function utcDay(day) {
  const [year, month, date] = day.split('-').map(Number);
  // Date.UTC maps years 0..99 to 1900..1999.
  if (year < 100) return new Date(0).setUTCFullYear(year, month - 1, date);
  return Date.UTC(year, month - 1, date);
}

function shiftDay(day, deltaDays) {
  const date = new Date(utcDay(day) + deltaDays * DAY_MS);
  const year = date.getUTCFullYear();
  if (!(year >= 0 && year <= 9999)) throw new Error('date outside YYYY-MM-DD range');
  return date.toISOString().slice(0, 10);
}

function windowDays(from, to) {
  return (utcDay(to) - utcDay(from)) / DAY_MS + 1;
}

function isoWeekKey(day) {
  return shiftDay(day, -((new Date(utcDay(day)).getUTCDay() + 6) % 7));
}

const monthKey = (day) => day.slice(0, 7);
const dateKeys = { day: (day) => day, week: isoWeekKey, month: monthKey };
const rowDay = (row) => localDay(new Date(row.ts));

function* walk(dir, ext) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p, ext);
    else if (e.isFile() && p.endsWith(ext)) yield p;
  }
}

// `needles`: skip lines containing none of these strings before paying for JSON.parse.
// Agent logs are mostly tool output; this keeps large histories fast.
async function eachJsonLine(file, needles, fn) {
  const rl = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line || !needles.some((n) => line.includes(n))) continue;
    let obj;
    try { obj = JSON.parse(line); } catch { continue; } // skip partial/corrupt lines
    fn(obj);
  }
}

// Logs are append-only, so a file last written before `since` holds nothing newer.
function modifiedBefore(file, since) {
  if (!since) return false;
  try { return localDay(fs.statSync(file).mtime) < since; } catch { return true; }
}

const tokenCount = (n) => Number.isSafeInteger(n) && n >= 0 ? n : 0;
const emptyUsage = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

// Claude Code: one assistant message can be logged several times while streaming;
// count each message id once, keeping the last (most complete) usage seen.
async function readClaude(dir, since) {
  const byId = new Map();
  for (const file of walk(dir, '.jsonl')) {
    if (modifiedBefore(file, since)) continue;
    await eachJsonLine(file, ['"usage"'], (o) => {
      const m = o.message;
      if (!m || !m.usage || !o.timestamp) return;
      const u = m.usage;
      const key = m.id ? `${m.id}:${o.requestId || ''}` : `${file}:${o.uuid}`;
      byId.set(key, {
        tool: 'claude',
        ts: o.timestamp,
        model: m.model || 'unknown',
        project: o.cwd ? path.basename(o.cwd) : path.basename(path.dirname(file)),
        input: tokenCount(u.input_tokens),
        output: tokenCount(u.output_tokens),
        cacheRead: tokenCount(u.cache_read_input_tokens),
        cacheWrite: tokenCount(u.cache_creation_input_tokens),
      });
    });
  }
  return [...byId.values()].filter((r) => r.model !== '<synthetic>');
}

// Codex: token_count events carry a running total per session. Emit the delta
// between consecutive totals so each turn lands on the day it happened.
async function readCodex(dir, since) {
  const rows = [];
  for (const file of walk(dir, '.jsonl')) {
    if (modifiedBefore(file, since)) continue;
    let project = 'unknown';
    let model = 'unknown';
    let prev = null;
    await eachJsonLine(file, ['"token_count"', '"turn_context"', '"session_meta"'], (o) => {
      const p = o.payload || {};
      if (o.type === 'session_meta' && p.cwd) project = path.basename(p.cwd);
      if (o.type === 'turn_context') {
        if (p.model) model = p.model;
        if (p.cwd) project = path.basename(p.cwd);
      }
      if (o.type !== 'event_msg' || p.type !== 'token_count' || !p.info) return;
      const t = p.info.total_token_usage;
      if (!t) return;
      const cur = {
        cached: tokenCount(t.cached_input_tokens),
        input: tokenCount(t.input_tokens),
        output: tokenCount(t.output_tokens),
        cacheWrite: tokenCount(t.cache_write_input_tokens),
      };
      const base = prev || { cached: 0, input: 0, output: 0, cacheWrite: 0 };
      if (cur.input < base.input) { prev = cur; return; } // counter reset; skip
      const d = {
        cached: cur.cached - base.cached,
        input: cur.input - base.input,
        output: cur.output - base.output,
        cacheWrite: cur.cacheWrite - base.cacheWrite,
      };
      prev = cur;
      if (!d.input && !d.output) return;
      rows.push({
        tool: 'codex', ts: o.timestamp, model, project,
        // OpenAI reports cached tokens inside input_tokens; split them out.
        input: Math.max(0, d.input - d.cached),
        output: d.output,
        cacheRead: d.cached,
        cacheWrite: d.cacheWrite,
      });
    });
  }
  return rows;
}

function loadPrices(file) {
  if (!file) return null;
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const [model, p] of Object.entries(raw)) {
    for (const k of ['input', 'output', 'cacheRead', 'cacheWrite']) {
      if (p[k] != null && (!Number.isFinite(p[k]) || p[k] < 0)) throw new Error(`prices: ${model}.${k} must be a non-negative number`);
    }
  }
  return raw;
}

function costOf(r, prices) {
  if (!prices || !Object.hasOwn(prices, r.model)) return null;
  const p = prices[r.model];
  if (!p) return null;
  return (r.input * (p.input || 0) + r.output * (p.output || 0) +
    r.cacheRead * (p.cacheRead ?? p.input ?? 0) + r.cacheWrite * (p.cacheWrite ?? p.input ?? 0)) / 1e6;
}

function aggregate(rows, by, prices) {
  const groups = new Map();
  const unpriced = new Set();
  for (const r of rows) {
    const key = dateKeys[by] ? dateKeys[by](rowDay(r)) : r[by];
    const g = groups.get(key) || { key, ...emptyUsage(), cost: 0, calls: 0 };
    g.input += r.input; g.output += r.output; g.cacheRead += r.cacheRead; g.cacheWrite += r.cacheWrite;
    g.calls += 1;
    const c = costOf(r, prices);
    if (c == null) { if (prices) unpriced.add(r.model); } else g.cost += c;
    groups.set(key, g);
  }
  const list = [...groups.values()];
  if (dateKeys[by]) list.sort((a, b) => a.key.localeCompare(b.key));
  else list.sort((a, b) => total(b) - total(a));
  return { list, unpriced: [...unpriced] };
}

const total = (g) => g.input + g.output + g.cacheRead + g.cacheWrite;
const fmt = (n) => n.toLocaleString('en-US');

const deltaPct = (current, previous) => previous ? (current - previous) / previous * 100 : null;

function summarize(rows, prices, range) {
  const summary = { from: null, to: null, total: 0, cost: prices ? 0 : null };
  const tools = { claude: { tokens: 0, calls: 0 }, codex: { tokens: 0, calls: 0 } };
  for (const row of rows) {
    if (!range) {
      const day = rowDay(row);
      if (!summary.from || day < summary.from) summary.from = day;
      if (!summary.to || day > summary.to) summary.to = day;
    }
    const tokens = total(row);
    summary.total += tokens;
    if (prices) summary.cost += costOf(row, prices) ?? 0;
    tools[row.tool].tokens += tokens;
    tools[row.tool].calls++;
  }
  return { summary: { ...summary, ...range }, tools };
}

function compareUsage(currentRows, previousRows, prices, ranges = {}) {
  const a = summarize(currentRows, prices, ranges.current);
  const b = summarize(previousRows, prices, ranges.previous);
  const tools = {};
  for (const name of Object.keys(a.tools)) {
    const current = a.tools[name].tokens;
    const previous = b.tools[name].tokens;
    tools[name] = { current, previous, deltaPct: deltaPct(current, previous),
      calls: { current: a.tools[name].calls, previous: b.tools[name].calls } };
  }
  return { current: a.summary, previous: b.summary, deltaPct: deltaPct(a.summary.total, b.summary.total), tools };
}

function printComparison({ current, previous, deltaPct, tools }) {
  console.log(`\nCompare  ${current.from}..${current.to} vs ${previous.from}..${previous.to}`);
  function line(name, a, b, pct) {
    const change = pct == null ? (a ? 'new' : 'same') : `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`;
    console.log(`${name.padEnd(7)}${fmt(a).padStart(10)}  vs ${fmt(b).padStart(10)}  (${change})`);
  }
  line('total', current.total, previous.total, deltaPct);
  for (const [name, t] of Object.entries(tools)) line(name, t.current, t.previous, t.deltaPct);
}

function csvKey(value) {
  let key = String(value);
  if (/^\s*[=+@-]/.test(key)) key = "'" + key;
  return /[,"\r\n]/.test(key) ? '"' + key.replaceAll('"', '""') + '"' : key;
}

function printCsv(list, showCost) {
  console.log('key,input,output,cache_read,cache_write,total,calls' + (showCost ? ',cost_usd' : ''));
  for (const g of list) {
    const cells = [csvKey(g.key), g.input, g.output, g.cacheRead, g.cacheWrite, total(g), g.calls];
    if (showCost) cells.push(g.cost.toFixed(4));
    console.log(cells.join(','));
  }
}

function printTable(list, by, showCost) {
  const head = [by, 'input', 'output', 'cache read', 'cache write', 'total'];
  if (showCost) head.push('cost (USD)');
  const body = list.map((g) => {
    const row = [String(g.key), fmt(g.input), fmt(g.output), fmt(g.cacheRead), fmt(g.cacheWrite), fmt(total(g))];
    if (showCost) row.push(g.cost.toFixed(2));
    return row;
  });
  const sum = list.reduce((s, g) => {
    s.input += g.input; s.output += g.output; s.cacheRead += g.cacheRead; s.cacheWrite += g.cacheWrite; s.cost += g.cost; return s;
  }, { ...emptyUsage(), cost: 0 });
  const foot = ['TOTAL', fmt(sum.input), fmt(sum.output), fmt(sum.cacheRead), fmt(sum.cacheWrite), fmt(total(sum))];
  if (showCost) foot.push(sum.cost.toFixed(2));
  const all = [head, ...body, foot];
  const w = head.map((_, i) => Math.max(...all.map((r) => r[i].length)));
  const line = (r) => r.map((c, i) => (i === 0 ? c.padEnd(w[i]) : c.padStart(w[i]))).join('  ');
  const sep = w.map((n) => '-'.repeat(n)).join('  ');
  console.log([line(head), sep, ...body.map(line), sep, line(foot)].join('\n'));
}

const validWeeks = (n) => Number.isInteger(n) && n >= 1 && n <= 52;
const heatmapStart = (end, weeks) => shiftDay(isoWeekKey(end), -(weeks - 1) * 7);
const colors = [236, 22, 28, 34, 46];
const blocks = ['· ', '░ ', '▒ ', '▓ ', '█ '];
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

function activityLevel(value, max) {
  return value > 0 ? Math.ceil(4 * value / max) : 0;
}

function streaks(days, end) {
  let currentStreak = 0, longestStreak = 0;
  for (const d of days) {
    if (d.day > end) break;
    currentStreak = d.total > 0 ? currentStreak + 1 : 0;
    longestStreak = Math.max(longestStreak, currentStreak);
  }
  return { currentStreak, longestStreak };
}

function heatmap(rows, { weeks = 12, end, prices = null } = {}) {
  if (!validWeeks(weeks)) throw new Error('--weeks must be an integer from 1 to 52');
  end = end || localDay(new Date());
  const start = heatmapStart(end, weeks);
  const last = shiftDay(start, weeks * 7 - 1);
  const { list, unpriced } = aggregate(rows.filter(r => {
    const day = rowDay(r);
    return day >= start && day <= end;
  }), 'day', prices);
  const groups = new Map(list.map(g => [g.key, g]));
  const max = Math.max(0, ...list.map(total));
  const days = Array.from({ length: weeks * 7 }, (_, i) => {
    const day = shiftDay(start, i);
    const g = groups.get(day);
    const value = g ? total(g) : 0;
    return { day, total: value, cost: prices ? (g?.cost ?? 0) : null, level: activityLevel(value, max) };
  });
  const best = max && days.find(d => d.total === max);
  return {
    weeks, start, end, last, days, max, total: list.reduce((sum, g) => sum + total(g), 0),
    activeDays: days.filter(d => d.total > 0).length, ...streaks(days, end),
    bestDay: best ? { day: best.day, total: max } : null,
    cost: prices ? list.reduce((sum, g) => sum + g.cost, 0) : null, unpriced,
  };
}

function monthLabels(mondays) {
  return mondays.map(({ day }, i) => {
    if (i && monthKey(day) === monthKey(mondays[i - 1].day)) return '   ';
    return months[Number(day.slice(5, 7)) - 1];
  }).join('').trimEnd();
}

function cell(level, color) {
  return color ? `\x1b[48;5;${colors[level]}m  \x1b[0m` : blocks[level];
}

function renderHeatmap(data, { color = true } = {}) {
  const isDay = day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day);
  if (!validWeeks(data?.weeks) || !Array.isArray(data.days) || data.days.length !== data.weeks * 7 ||
      !Array.from(data.days).every(d => isDay(d?.day) && Number.isInteger(d.level) && d.level >= 0 && d.level <= 4) ||
      ![data.total, data.activeDays, data.currentStreak, data.longestStreak].every(Number.isFinite) ||
      (data.bestDay && (!isDay(data.bestDay.day) || !Number.isFinite(data.bestDay.total)))) {
    return 'Total: 0 tokens · Active days: 0/0\nCurrent streak: 0 days · Longest streak: 0 days\nBest day: -\n';
  }
  const { days, bestDay, cost } = data;
  const mondays = days.filter((_, i) => i % 7 === 0);
  const lines = ['    ' + monthLabels(mondays)];
  ['Mon', '   ', 'Wed', '   ', 'Fri', '   ', '   '].forEach((label, i) => {
    lines.push(label + ' ' + mondays.map((_, w) => cell(days[w * 7 + i].level, color)).join(' '));
  });
  lines.push('', 'Less ' + blocks.map((_, i) => cell(i, color)).join(' ') + ' More', '',
    `Total: ${fmt(data.total)} tokens · Active days: ${data.activeDays}/${days.length}`,
    `Current streak: ${data.currentStreak} days · Longest streak: ${data.longestStreak} days`,
    `Best day: ${bestDay ? bestDay.day + ' (' + fmt(bestDay.total) + ' tokens)' : '-'}`);
  if (Number.isFinite(cost)) {
    const missing = Array.isArray(data.unpriced) ? data.unpriced.length : 0;
    lines.push(`Estimated cost: $${cost.toFixed(2)}` + (missing ? ` (unpriced: ${missing})` : ''));
  }
  return lines.join('\n') + '\n';
}

const terminalText = value => String(value).replace(/[\x00-\x1f\x7f-\x9f]/g, '');

async function main() {
  let o;
  try { o = parseArgs(process.argv.slice(2)); } catch (e) { console.error(`agentspend: ${e.message}\n\n${HELP}`); process.exit(2); }
  if (o.help) { console.log(HELP); return; }
  const prices = loadPrices(o.prices);
  const claudeDir = o.claudeDir || path.join(os.homedir(), '.claude', 'projects');
  const codexDir = o.codexDir || path.join(os.homedir(), '.codex', 'sessions');

  const ranges = o.compare && {
    current: { from: o.since, to: o.until },
    previous: { from: shiftDay(o.since, -windowDays(o.since, o.until)), to: shiftDay(o.since, -1) },
  };
  const end = o.until || localDay(new Date());
  const since = o.heatmap ? heatmapStart(end, o.weeks) : ranges?.previous.from ?? o.since;
  const rows = [], previous = [];
  function collect(records) {
    if (o.heatmap) {
      for (const row of records) rows.push(row);
      return;
    }
    for (const row of records) {
      const day = rowDay(row);
      if ((since && day < since) || (o.until && day > o.until)) continue;
      if (ranges && day < o.since) previous.push(row);
      else rows.push(row);
    }
  }
  if (o.tool !== 'codex') collect(await readClaude(claudeDir, since));
  if (o.tool !== 'claude') collect(await readCodex(codexDir, since));

  if (o.heatmap) {
    const data = heatmap(rows, { weeks: o.weeks, end, prices });
    if (!data.total) {
      console.log(`No usage found in the last ${o.weeks} weeks. Checked:\n  ${terminalText(claudeDir)}\n  ${terminalText(codexDir)}`);
      return;
    }
    const useColor = o.color !== false && !process.env.NO_COLOR && !!process.stdout.isTTY;
    console.log(renderHeatmap(data, { color: useColor }).trimEnd());
    if (data.unpriced.length) console.log(`No price for: ${data.unpriced.map(terminalText).join(', ')} (counted as $0)`);
    return;
  }

  const { list, unpriced } = aggregate(rows, o.by, prices);
  const comparison = ranges ? compareUsage(rows, previous, prices, ranges) : undefined;
  if (o.csv) return printCsv(list, !!prices);
  if (o.json) {
    console.log(JSON.stringify({ by: o.by, rows: list.map((g) => ({ ...g, total: total(g), cost: prices ? g.cost : null })), unpricedModels: unpriced, comparison }, null, 2));
    return;
  }
  if (!list.length && !comparison) { console.log('No usage found. Checked:\n  ' + claudeDir + '\n  ' + codexDir); return; }
  printTable(list, o.by, !!prices);
  if (comparison) printComparison(comparison);
  if (unpriced.length) console.log(`\nNo price for: ${unpriced.join(', ')} (counted as $0)`);
}

if (require.main === module) {
  main().catch((e) => { console.error(`agentspend: ${e.message}`); process.exit(1); });
}

module.exports = { parseArgs, readClaude, readCodex, aggregate, costOf, localDay, shiftDay, windowDays, compareUsage, heatmap, renderHeatmap };
