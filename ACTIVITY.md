# Activity log

English is the reference version. 한국어 요약은 각 항목 아래에 있습니다.

## 2026-12-23 — v0.1.0

- First release: daily / project / model / tool reports for Claude Code and Codex CLI logs.
- Optional cost column from a user-supplied price file (no built-in prices).
- Fast path for large histories: line pre-filter and file-date skipping (about 1 GB of logs in under a minute on a laptop).
- 6 tests on synthetic fixtures; no real logs in the repository.
- 한국어: 첫 공개. Claude Code·Codex 로그를 날짜·프로젝트·모델·도구별로 집계하는 CLI. 가격은 사용자가 파일로 지정.
