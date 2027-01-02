# agentspend

**コーディングエージェントのトークン使用量を、日付・プロジェクト・モデル別に表示します。**

**Claude Code** と **OpenAI Codex CLI** に対応。PC にすでにあるログだけを読みます。ログイン不要、通信なし、依存関係なし。

[English](../README.md) · [한국어](README.ko.md) · [中文](README.zh.md) · **日本語**

[![GitHub stars](https://img.shields.io/github/stars/lsszz2100/agentspend?style=social)](https://github.com/lsszz2100/agentspend/stargazers)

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
agentspend --by week
agentspend --days 7 --compare
agentspend --heatmap
agentspend --heatmap --weeks 8
agentspend --by model --csv > usage.csv
agentspend --by project         # プロジェクト別
agentspend --by model           # モデル別
agentspend --by tool            # Claude Code と Codex の比較
agentspend --json               # スクリプト・ダッシュボード用
agentspend --prices prices.json # 費用列を追加
```

## アクティビティヒートマップ

月曜日から始まる1週間を1列で表示します。各日のトークン使用量を、最も多い日との比率に応じて色や濃淡で示します。集計期間内の利用日数、現在と最長の連続利用日数、使用量が最多の日も確認できます。

`--weeks N` で週数（1〜52、既定は12）、`--until YYYY-MM-DD` で最終週の基準日（既定は現地時間の今日）を指定します。基準日より後のマスは空欄で、現在の連続記録には影響しません。`--tool claude` または `--tool codex` でツールを絞り込み、`--prices FILE` で推定費用を表示できます。

端末では ANSI カラーを使います。パイプ出力時や `--no-color` または `NO_COLOR=1` の指定時は文字ブロックで表示します。`--heatmap` は `--by`、`--since`、`--days`、`--compare`、`--csv`、`--json` と併用できません。

## 週別・月別の集計、期間比較、CSV 出力

`--by week` は各週の月曜日の日付（`YYYY-MM-DD`）、`--by month` は年月（`YYYY-MM`）を表示します。どちらもローカルの日付で古い順に並びます。

`--compare` に `--days N`（今日を含む）または `--since` と `--until`（両端を含む）を指定すると、合計とツール別のトークン数を同じ日数の直前の期間と比較できます。JSON には `comparison` フィールドが加わります。

`--csv` はグループごとに1行出力します。`--prices` を指定すると、小数点以下4桁の `cost_usd` 列が加わります。`--json` や `--compare` とは併用できません。

## 費用

モデル価格は頻繁に変わるため、価格は内蔵していません。`prices.example.json` をコピーし、提供元の現在価格（100 万トークンあたりの USD）を入れて `--prices` で渡してください。価格のないモデルは別に表示します。

## プライバシー

- 上記 2 つのフォルダだけを読み、ログ内のプロンプトやコードは出力・保存しません。
- ネットワーク通信もテレメトリもありません。

## 開発

`npm test` で38件のテストを実行します。

⭐ agentspend がトークンの行き先を教えてくれたら、リポジトリに [Star](https://github.com/lsszz2100/agentspend/stargazers) をお願いします。Issue やアイデアも歓迎です。

## ライセンス

MIT
