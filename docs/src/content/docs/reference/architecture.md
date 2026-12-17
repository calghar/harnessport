---
title: Architecture
description: The source files behind a conversion and the two places the safety rules are enforced.
sidebar:
  order: 9
---

| Path | Role |
|------|------|
| `src/schema.ts` | Canonical intermediate format + fidelity items |
| `src/utils.ts` | Frontmatter, file helpers, the single write path |
| `src/compare.ts` | Semantic diff behind `verify` and `check` |
| `src/matrix.ts` | Converter registry + support matrix rendering |
| `src/index.ts` | CLI entry (Commander.js) |
| `src/converters/` | `types.ts` (converter interface: capabilities, detect, import, export) and the harness converters: `claude`, `opencode`, `cursor`, `copilot`, `codex`, `antigravity`, plus Devin split across `devin.ts`, `devin-mcp.ts`, `devin-permissions.ts`, `devin-hooks.ts` and `devin-compat.ts` |
| `scripts/sync-readme.ts` | Regenerates the support matrix |

## Single enforcement points

- Every write goes through `writeIfNotDry` in `utils.ts`, so the
  [never-overwrite](../../concepts/never-overwrite/) rule has one enforcement point.
- Every permission decision goes through `permissionStatus` in the same file, so the
  [never-weaken](../../concepts/permissions/) rule has one too.

## One declaration, several renderings

`harnessport list` and the [support matrix](../support-matrix/) both render from each converter's
`capabilities` declaration, so the CLI and the documentation cannot disagree.
`scripts/sync-readme.ts` regenerates the matrix in `README.md` and in this site. See the
[contribution guide](../../contribution-guide/).

## Converter output

Copilot round trips preserve imported hook JSON basenames and grouping. Hooks from other sources use
`.github/hooks/hooks.json`.

## What's next

- [Contribution guide](../../contribution-guide/).
