# agentspend

**コーディングエージェントのトークン使用量を、日付・プロジェクト・モデル別に表示します。**

**Claude Code** と **OpenAI Codex CLI** に対応。PC にすでにあるログだけを読みます。ログイン不要、通信なし、依存関係なし。

[English](../README.md) · [한국어](README.ko.md) · [中文](README.zh.md) · **日本語**

> 英語版 README が正本です。

## インストール

Node.js 18 以上が必要です。

```bash
npx github:lsszz2100/agentspend          # 一度だけ実行
npm i -g github:lsszz2100/agentspend     # コマンドとしてインストール
```

## 使い方

```bash
agentspend                      # 全期間、1 日 1 行
agentspend --days 7             # 直近 7 日
agentspend --by project         # プロジェクト別
agentspend --by model           # モデル別
agentspend --by tool            # Claude Code と Codex の比較
agentspend --json               # スクリプト・ダッシュボード用
agentspend --prices prices.json # 費用列を追加
```

## 費用

モデル価格は頻繁に変わるため、価格は内蔵していません。`prices.example.json` をコピーし、提供元の現在価格（100 万トークンあたりの USD）を入れて `--prices` で渡してください。価格のないモデルは別に表示します。

## プライバシー

- 上記 2 つのフォルダだけを読み、ログ内のプロンプトやコードは出力・保存しません。
- ネットワーク通信もテレメトリもありません。

## ライセンス

MIT
