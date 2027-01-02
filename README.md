<div align="center">

# agentspend

**See where your coding agent's tokens went: by day, by project, by model.**

Works with **Claude Code** and **OpenAI Codex CLI**. Reads the logs already on your disk.
No sign-in, no network calls, no dependencies.

[![GitHub stars](https://img.shields.io/github/stars/lsszz2100/agentspend?style=social)](https://github.com/lsszz2100/agentspend/stargazers)

**English** · [한국어](docs/README.ko.md) · [中文](docs/README.zh.md) · [日本語](docs/README.ja.md)

</div>

---

```text
$ agentspend --since 2026-12-19 --until 2026-12-21

day              input     output   cache read  cache write        total
----------  ----------  ---------  -----------  -----------  -----------
2026-12-19     923,021    277,918   42,627,130    2,293,742   46,121,811
2026-12-20   4,362,517    251,858  124,289,700      806,948  129,711,023
2026-12-21   3,980,121     54,827   36,864,022      834,269   41,733,239
----------  ----------  ---------  -----------  -----------  -----------
TOTAL        9,265,659    584,603  203,780,852    3,934,959  217,566,073
```

## Why

Coding agents run for hours, and most of their tokens are **cache reads** you never see.
Subscription limits and API bills both depend on them. `agentspend` answers questions like:

- Which project burned most of this week's budget?
- How much of my usage is cache, and how much is fresh input?
- Is Claude Code or Codex doing more of my work?

## Install

Requires Node.js 18 or newer.

```bash
npx github:lsszz2100/agentspend          # run once
npm i -g github:lsszz2100/agentspend     # or install the command
```

Or clone this repo and run `node bin/agentspend.js`.

## Usage

```bash
agentspend                      # all history, one row per day
agentspend --days 7             # last 7 days
agentspend --by week
agentspend --days 7 --compare
agentspend --heatmap
agentspend --heatmap --weeks 8
agentspend --by model --csv > usage.csv
agentspend --by project         # which project used the most
agentspend --by model           # split by model
agentspend --by tool            # Claude Code vs Codex
agentspend --tool codex --since 2026-12-01 --until 2026-12-15
agentspend --json               # for scripts and dashboards
agentspend --prices prices.json # add a cost column
```

### Activity heatmap

Each column shows one week starting Monday. Block shading indicates daily token usage relative to the busiest day. The summary shows active days, current and longest streaks, and the busiest day within the displayed weeks.

Use `--weeks N` (1–52, default 12) and `--until YYYY-MM-DD` (default today, local time). The last column includes the selected date. Later days stay empty and do not break the current streak. Filter with `--tool claude` or `--tool codex` and add `--prices FILE` for estimated cost.

Terminals use ANSI colors. Piped output, `--no-color` and `NO_COLOR=1` use text blocks. You cannot combine `--heatmap` with `--by`, `--since`, `--days`, `--compare`, `--csv` or `--json`.

### Weekly and monthly groups, comparisons and CSV

`--by week` labels each week with its Monday (`YYYY-MM-DD`). `--by month` uses `YYYY-MM`. Both use local dates and sort from oldest to newest.

Use `--compare` with `--days N` (including today) or both `--since` and `--until` (inclusive). It compares total and per-tool tokens with the immediately preceding period of equal length. JSON adds a `comparison` field.

`--csv` writes one row per group. With `--prices`, it adds `cost_usd` with four decimal places. Use CSV separately from `--json` and `--compare`.

### Cost

Model prices change often, so `agentspend` ships **no built-in prices**.
Copy [`prices.example.json`](prices.example.json), fill in the current USD price per 1M tokens
from your provider, and pass it with `--prices`. Models without a price are listed so you know
what the cost column leaves out. If you pay a flat subscription, the token counts are the useful part.

## What it reads

| Tool | Location | How it counts |
| --- | --- | --- |
| Claude Code | `~/.claude/projects/**/*.jsonl` | `usage` of each assistant message. Streaming duplicates are counted once. |
| Codex CLI | `~/.codex/sessions/**/*.jsonl` | Differences between consecutive `token_count` totals, so each turn lands on the day it happened. Cached input is split out of input. |

Use `--claude-dir` / `--codex-dir` for other locations.

## Privacy

- Reads only the two folders above. Prompts and code inside the logs are never printed or stored.
- Makes no network requests; the source is one short file you can read.
- No telemetry.

## Development

```bash
npm test     # 38 tests, node's built-in test runner, synthetic fixtures only
```

Issues and pull requests are welcome, especially log formats for other agents
(Gemini CLI, Cursor, Aider…).

⭐ If agentspend showed you where your tokens go, [star the repository](https://github.com/lsszz2100/agentspend/stargazers) — issues and ideas are welcome.

## License

[MIT](LICENSE)
