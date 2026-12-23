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

  --by <day|project|model|tool>  group rows (default: day)
  --since <YYYY-MM-DD>           only count usage on/after this date
  --until <YYYY-MM-DD>           only count usage on/before this date
  --days <n>                     shortcut for --since n days ago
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
  const o = { by: 'day', json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    switch (a) {
      case '--by': o.by = next(); break;
      case '--since': o.since = next(); break;
      case '--until': o.until = next(); break;
      case '--days': {
        const n = Number(next());
        if (!Number.isInteger(n) || n < 1) throw new Error('--days must be a positive integer');
        const d = new Date(); d.setDate(d.getDate() - (n - 1));
        o.since = localDay(d);
        break;
      }
      case '--tool': o.tool = next(); break;
      case '--prices': o.prices = next(); break;
      case '--json': o.json = true; break;
      case '--claude-dir': o.claudeDir = next(); break;
      case '--codex-dir': o.codexDir = next(); break;
      case '-h': case '--help': o.help = true; break;
      default: throw new Error(`unknown option: ${a}`);
    }
  }
  if (!['day', 'project', 'model', 'tool'].includes(o.by)) throw new Error('--by must be day, project, model or tool');
  if (o.tool && !['claude', 'codex'].includes(o.tool)) throw new Error('--tool must be claude or codex');
  for (const k of ['since', 'until']) {
    if (o[k] && !/^\d{4}-\d{2}-\d{2}$/.test(o[k])) throw new Error(`--${k} must be YYYY-MM-DD`);
  }
  return o;
}

function localDay(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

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

const emptyUsage =() => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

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
        input: u.input_tokens || 0,
        output: u.output_tokens || 0,
        cacheRead: u.cache_read_input_tokens || 0,
        cacheWrite: u.cache_creation_input_tokens || 0,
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
        cached: t.cached_input_tokens || 0,
        input: t.input_tokens || 0,
        output: t.output_tokens || 0,
        cacheWrite: t.cache_write_input_tokens || 0,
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
      if (p[k] != null && (typeof p[k] !== 'number' || p[k] < 0)) throw new Error(`prices: ${model}.${k} must be a non-negative number`);
    }
  }
  return raw;
}

function costOf(r, prices) {
  if (!prices) return null;
  const p = prices[r.model];
  if (!p) return null;
  return (r.input * (p.input || 0) + r.output * (p.output || 0) +
    r.cacheRead * (p.cacheRead ?? p.input ?? 0) + r.cacheWrite * (p.cacheWrite ?? p.input ?? 0)) / 1e6;
}

function aggregate(rows, by, prices) {
  const groups = new Map();
  const unpriced = new Set();
  for (const r of rows) {
    const key = by === 'day' ? localDay(new Date(r.ts)) : r[by];
    const g = groups.get(key) || { key, ...emptyUsage(), cost: 0, calls: 0 };
    g.input += r.input; g.output += r.output; g.cacheRead += r.cacheRead; g.cacheWrite += r.cacheWrite;
    g.calls += 1;
    const c = costOf(r, prices);
    if (c == null) { if (prices) unpriced.add(r.model); } else g.cost += c;
    groups.set(key, g);
  }
  const list = [...groups.values()];
  if (by === 'day') list.sort((a, b) => a.key.localeCompare(b.key));
  else list.sort((a, b) => total(b) - total(a));
  return { list, unpriced: [...unpriced] };
}

const total = (g) => g.input + g.output + g.cacheRead + g.cacheWrite;
const fmt = (n) => n.toLocaleString('en-US');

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

async function main() {
  let o;
  try { o = parseArgs(process.argv.slice(2)); } catch (e) { console.error(`agentspend: ${e.message}\n\n${HELP}`); process.exit(2); }
  if (o.help) { console.log(HELP); return; }
  const prices = loadPrices(o.prices);
  const claudeDir = o.claudeDir || path.join(os.homedir(), '.claude', 'projects');
  const codexDir = o.codexDir || path.join(os.homedir(), '.codex', 'sessions');

  let rows = [];
  if (o.tool !== 'codex') rows = rows.concat(await readClaude(claudeDir, o.since));
  if (o.tool !== 'claude') rows = rows.concat(await readCodex(codexDir, o.since));
  rows = rows.filter((r) => {
    const d = localDay(new Date(r.ts));
    return (!o.since || d >= o.since) && (!o.until || d <= o.until);
  });

  const { list, unpriced } = aggregate(rows, o.by, prices);
  if (o.json) {
    console.log(JSON.stringify({ by: o.by, rows: list.map((g) => ({ ...g, total: total(g), cost: prices ? g.cost : null })), unpricedModels: unpriced }, null, 2));
    return;
  }
  if (!list.length) { console.log('No usage found. Checked:\n  ' + claudeDir + '\n  ' + codexDir); return; }
  printTable(list, o.by, !!prices);
  if (unpriced.length) console.log(`\nNo price for: ${unpriced.join(', ')} (counted as $0)`);
}

if (require.main === module) {
  main().catch((e) => { console.error(`agentspend: ${e.message}`); process.exit(1); });
}

module.exports = { parseArgs, readClaude, readCodex, aggregate, costOf, localDay };
