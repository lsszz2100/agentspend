# agentspend

**코딩 에이전트가 토큰을 어디에 썼는지 날짜·프로젝트·모델별로 보여줍니다.**

**Claude Code**와 **OpenAI Codex CLI**를 지원합니다. 이미 내 PC에 있는 로그만 읽습니다. 로그인·네트워크 전송·의존성이 없습니다.

[English](../README.md) · **한국어** · [中文](README.zh.md) · [日本語](README.ja.md)

[![GitHub stars](https://img.shields.io/github/stars/lsszz2100/agentspend?style=social)](https://github.com/lsszz2100/agentspend/stargazers)

> 기준 문서는 영문 README입니다. 내용이 다르면 영문을 따릅니다.

## 설치

Node.js 18 이상이 필요합니다.

```bash
npx github:lsszz2100/agentspend          # 한 번 실행
npm i -g github:lsszz2100/agentspend     # 명령어로 설치
```

## 사용법

```bash
agentspend                      # 전체 기간, 하루 한 줄
agentspend --days 7             # 최근 7일
agentspend --by week
agentspend --days 7 --compare
agentspend --heatmap
agentspend --heatmap --weeks 8
agentspend --by model --csv > usage.csv
agentspend --by project         # 프로젝트별
agentspend --by model           # 모델별
agentspend --by tool            # Claude Code vs Codex
agentspend --json               # 스크립트·대시보드용
agentspend --prices prices.json # 비용 열 추가
```

## 활동 히트맵

한 열은 월요일부터 시작하는 한 주입니다. 블록의 색이나 농도는 최고 사용일 대비 일별 토큰 사용량을 나타냅니다. 표시 기간의 활성 일수, 현재·최장 연속 사용 일수, 최고 사용일을 요약합니다.

`--weeks N`(1~52주, 기본 12주)으로 기간을, `--until YYYY-MM-DD`(기본값은 현지 날짜로 오늘)로 마지막 주의 기준일을 정합니다. 기준일 이후 칸은 비워 두며 현재 연속 기록에 영향을 주지 않습니다. `--tool claude` 또는 `--tool codex`로 도구를 선택하고 `--prices FILE`로 예상 비용을 확인할 수 있습니다.

터미널에서는 ANSI 색상을 사용합니다. 파이프로 출력하거나 `--no-color` 또는 `NO_COLOR=1`을 지정하면 문자 블록을 사용합니다. `--heatmap`은 `--by`, `--since`, `--days`, `--compare`, `--csv`, `--json`과 함께 사용할 수 없습니다.

## 주·월별 집계, 기간 비교 및 CSV

`--by week`는 각 주의 월요일 날짜(`YYYY-MM-DD`), `--by month`는 연월(`YYYY-MM`)을 표시합니다. 로컬 날짜를 기준으로 오래된 순서대로 정렬합니다.

`--compare`에 `--days N`(오늘 포함) 또는 `--since`와 `--until`(양 끝 날짜 포함)을 지정하면 같은 길이의 직전 기간과 전체 및 도구별 토큰 수를 비교합니다. JSON에는 `comparison` 필드가 추가됩니다.

`--csv`는 그룹마다 한 행을 출력합니다. `--prices`를 지정하면 소수점 아래 네 자리의 `cost_usd` 열이 추가됩니다. `--json`, `--compare`와 함께 사용할 수 없습니다.

## 비용

모델 가격은 자주 바뀌므로 가격을 내장하지 않습니다. `prices.example.json`을 복사해 공급사의 현재 가격(100만 토큰당 USD)을 넣고 `--prices`로 넘기세요. 가격이 없는 모델은 따로 표시합니다.

## 개인정보

- 위 두 폴더만 읽고, 로그 안의 프롬프트·코드는 출력하거나 저장하지 않습니다.
- 네트워크 요청과 텔레메트리가 없습니다.

## 개발

`npm test`로 테스트 38개를 실행합니다.

⭐ agentspend가 토큰이 어디로 갔는지 보여 주었다면 저장소에 [Star](https://github.com/lsszz2100/agentspend/stargazers)를 눌러 주세요. 이슈와 아이디어는 언제나 환영합니다.

## 라이선스

MIT
