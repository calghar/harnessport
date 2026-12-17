---
title: Support matrix
description: Which features harnessport converts for each harness.
sidebar:
  order: 3
---

Generated from each converter's own `capabilities` declaration, and a test asserts every cell. Run `npm run docs:matrix` to regenerate. `harnessport list` prints the same table in the terminal.

<!-- BEGIN:matrix -->

| Feature     | Claude Code | OpenCode | Cursor | Copilot | Codex CLI  | Antigravity CLI | Devin CLI |
|-------------|:-----------:|:--------:|:------:|:-------:|:----------:|:---------------:|:---------:|
| Rules       | yes         | yes      | yes    | yes     | yes        | yes             | yes       |
| Agents      | yes         | yes      | yes    | yes     | user-level | yes             | yes       |
| Skills      | yes         | yes      | yes    | yes     | yes        | yes             | yes       |
| Commands    | yes         | yes      | yes    | yes     | -          | yes             | yes       |
| MCP Servers | yes         | yes      | yes    | yes     | user-level | yes             | yes       |
| Permissions | yes         | yes      | yes    | -       | -          | yes             | yes       |
| Hooks       | yes         | -        | yes    | yes     | yes        | yes             | yes       |
| Formatters  | yes         | yes      | yes    | -       | -          | yes             | yes       |

- **yes** — imported and exported
- **user-level** — the harness stores this outside your repository, in a file harnessport does not read or write
- **-** — not converted; this harness has no equivalent concept

<!-- END:matrix -->
