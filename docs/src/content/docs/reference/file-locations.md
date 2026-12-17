---
title: File locations
description: Where each harness keeps rules, agents, skills, commands, MCP servers and hooks.
sidebar:
  order: 4
---

The paths harnessport reads and writes for each harness. A `~` prefix marks a user-level file that
harnessport does not read or write. See the [support matrix](../support-matrix/) for the `user-level`
entries.

| Feature  | Claude Code | OpenCode | Cursor | Copilot | Codex CLI | Antigravity CLI | Devin CLI |
|----------|-------------|----------|--------|---------|-----------|-----------------|-----------|
| Rules | `CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md` | `AGENTS.md` | `.cursor/rules/*.mdc` | `.github/copilot-instructions.md`, `.github/instructions/*.instructions.md` | `AGENTS.md` | `AGENTS.md` (always-on; also reads `GEMINI.md`) | `.devin/global_rules.md` (import only), `.devin/rules/**/*.md` |
| File-scoped rules | `.claude/rules/*.md` (`paths:`) | - | `.cursor/rules/*.mdc` (`globs:`) | `.github/instructions/*.instructions.md` (`applyTo:`) | - | `.agents/rules/*.md` (`trigger: glob`, `globs:`) | `.devin/rules/**/*.md` (`trigger: glob`, `globs:`) |
| Agents | `.claude/agents/*.md` | `.opencode/agents/*.md` | `.cursor/agents/*.md` | `.github/agents/*.agent.md` | `~/.codex/config.toml` | `.agents/agents/*.md` | `.devin/agents/*.md`, `.devin/agents/*/AGENT.md` |
| Skills | `.claude/skills/*/SKILL.md` | `.opencode/skills/*/SKILL.md` | `.cursor/skills/*/SKILL.md` | `.github/skills/*/SKILL.md` | `.codex/skills/*/SKILL.md` | `.agents/skills/*/SKILL.md` | `.devin/skills/*/SKILL.md` |
| Commands | `.claude/commands/*.md` | `.opencode/commands/*.md` | `.cursor/commands/*.md` | `.github/prompts/*.prompt.md` | - | `.agents/skills/*/SKILL.md` (exported as skills; imports `.agents/workflows/*.md`) | `.devin/skills/*/SKILL.md` (exported as skills) |
| MCP | `.mcp.json` | `opencode.json` | `.cursor/mcp.json` | `.github/mcp.json` | `~/.codex/config.toml` | `.agents/mcp_config.json` | `.devin/mcp_config.json` |
| Hooks | `.claude/settings.json` | - | `.cursor/hooks.json` (Node wrappers) | `.github/hooks/*.json` (`version: 1`) | `.codex/hooks.json` | `.agents/hooks.json` (Node wrappers in `.agents/hooks/`) | `.devin/hooks.v1.json` (Node wrappers in `.devin/hooks/`) |

One converter serves the Antigravity CLI, App and IDE, which share the `.agents/` layout. Export
writes `AGENTS.md` and never `GEMINI.md`.

Devin export writes project files under `.devin/` only. Rules are written as flat files under
`.devin/rules/`; root `AGENTS.md` is never written. Devin import reads `.devin/global_rules.md` and
rules recursively under `.devin/rules/`.

Devin import also reads skill and agent layouts under legacy `.cognition/` and shared `.agents/`,
with `.devin` winning over `.cognition`, and `.cognition` over `.agents`. Directory agents use
`AGENT.md`, `AGENTS.md`, `agent.md` or `agents.md`. Legacy `.cognition` rules and hooks are not
read.

Devin compatibility import is controlled by `read_config_from`. Enabled providers add the
project-level files Devin reads for standard instruction files and for Cursor, Windsurf, Claude,
Copilot, Codex, Kiro, OpenCode and Zed. Native MCP import resolves `.devin/config.local.json`,
`.devin/mcp_config.local.json`, `.devin/config.json` and `.devin/mcp_config.json` in that order;
when `.devin/` is absent, the matching `.cognition` files hold those positions. Enabled
compatibility MCP sources then follow in first-definition-wins order: `.claude/settings.local.json`,
`.claude/settings.json`, `.mcp.json`, `.cursor/mcp.json`, `opencode.json`, then `.zed/settings.json`.

## Other files

| File | Written by |
|------|------------|
| `.cursor/cli.json` | `--to cursor`, for permissions (see [Permissions](../../concepts/permissions/)) |
| `.cursor/harnessport-model.jsonl` | The Cursor model-log hook that `--log-model` adds |
| `<path>.bak` | `--force`, holding the file that was replaced |
| `.agents/hooks/harnessport-permissions.mjs` | `--to antigravity`, the permission guard |
| `.devin/config.json` | `--to devin`, for permissions; unrelated keys are preserved |
| `.devin/hooks/*.mjs` | `--to devin`, generated hook wrappers and formatter runners |

## What's next

- [Hooks for Cursor](../hooks-cursor/).
