# agentspend

**按日期、项目、模型查看编程智能体的 Token 用量。**

支持 **Claude Code** 和 **OpenAI Codex CLI**。只读取本机已有的日志：无需登录、不联网、零依赖。

[English](../README.md) · [한국어](README.ko.md) · **中文** · [日本語](README.ja.md)

[![GitHub stars](https://img.shields.io/github/stars/lsszz2100/agentspend?style=social)](https://github.com/lsszz2100/agentspend/stargazers)

> 以英文 README 为准。

## 安装

需要 Node.js 18 及以上。

```bash
npx github:lsszz2100/agentspend          # 运行一次
npm i -g github:lsszz2100/agentspend     # 安装为命令
```

## 用法

```bash
agentspend                      # 全部历史，每天一行
agentspend --days 7             # 最近 7 天
agentspend --by week
agentspend --days 7 --compare
agentspend --heatmap
agentspend --heatmap --weeks 8
agentspend --by model --csv > usage.csv
agentspend --by project         # 按项目
agentspend --by model           # 按模型
agentspend --by tool            # Claude Code 对比 Codex
agentspend --json               # 供脚本和仪表盘使用
agentspend --prices prices.json # 显示费用列
```

## 活动热力图

每列代表从周一开始的一周。色块按每日令牌用量占单日峰值的比例分级。摘要显示统计期内的活跃天数、当前和最长连续使用天数以及用量最高的日期。

用 `--weeks N` 指定周数（1 至 52，默认 12），用 `--until YYYY-MM-DD` 指定最后一周的截止日（默认为本地当天）。截止日之后的格子留空，不会中断当前连续记录。用 `--tool claude` 或 `--tool codex` 筛选工具，用 `--prices FILE` 查看预估费用。

终端默认使用 ANSI 颜色。通过管道输出或指定 `--no-color` 或 `NO_COLOR=1` 时使用字符方块。`--heatmap` 不能与 `--by`、`--since`、`--days`、`--compare`、`--csv` 或 `--json` 同时使用。

## 按周或月分组、时段对比与 CSV 导出

`--by week` 以每周一的日期（`YYYY-MM-DD`）为标识，`--by month` 使用年月（`YYYY-MM`）。两者均按本地日期从早到晚排列。

将 `--compare` 与 `--days N`（含今天）或 `--since` 和 `--until`（含首尾两天）一起使用，即可与紧邻的上一等长时段对比总用量和各工具的用量。JSON 会增加 `comparison` 字段。

`--csv` 每组输出一行。指定 `--prices` 时会增加保留四位小数的 `cost_usd` 列。CSV 不能与 `--json` 或 `--compare` 同时使用。

## 费用

模型价格经常变动，因此不内置价格。复制 `prices.example.json`，填入服务商当前价格（每 100 万 Token 的美元价格），再用 `--prices` 传入。没有价格的模型会单独列出。

## 隐私

- 只读取上述两个目录，不会输出或保存日志中的提示词和代码。
- 不发起网络请求，没有遥测。

## 开发

运行 `npm test` 执行 38 项测试。

⭐ 如果 agentspend 让你看清了 token 的去向，欢迎给仓库点个 [Star](https://github.com/lsszz2100/agentspend/stargazers)，也欢迎 Issue 和建议。

## 许可证

MIT
