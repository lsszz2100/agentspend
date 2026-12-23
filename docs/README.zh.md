# agentspend

**按日期、项目、模型查看编程智能体的 Token 用量。**

支持 **Claude Code** 和 **OpenAI Codex CLI**。只读取本机已有的日志：无需登录、不联网、零依赖。

[English](../README.md) · [한국어](README.ko.md) · **中文** · [日本語](README.ja.md)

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
agentspend --by project         # 按项目
agentspend --by model           # 按模型
agentspend --by tool            # Claude Code 对比 Codex
agentspend --json               # 供脚本和仪表盘使用
agentspend --prices prices.json # 显示费用列
```

## 费用

模型价格经常变动，因此不内置价格。复制 `prices.example.json`，填入服务商当前价格（每 100 万 Token 的美元价格），再用 `--prices` 传入。没有价格的模型会单独列出。

## 隐私

- 只读取上述两个目录，不会输出或保存日志中的提示词和代码。
- 不发起网络请求，没有遥测。

## 许可证

MIT
