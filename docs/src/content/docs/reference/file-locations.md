---
title: File locations
description: Where each harness keeps rules, agents, skills, commands, MCP servers and hooks.
sidebar:
  order: 4
---

The paths harnessport reads and writes for each harness. A `~` prefix marks a user-level file that
harnessport does not read or write. See the [support matrix](../support-matrix/) for the `user-level`
entries.

| Feature  | Claude Code | OpenCode | Cursor | Copilot | Codex CLI | Antigravity CLI |
|----------|-------------|----------|--------|---------|-----------|-----------------|
| Rules | `CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md` | `AGENTS.md` | `.cursor/rules/*.mdc` | `.github/copilot-instructions.md`, `.github/instructions/*.instructions.md` | `AGENTS.md` | `AGENTS.md` (always-on; also reads `GEMINI.md`) |
| File-scoped rules | `.claude/rules/*.md` (`paths:`) | - | `.cursor/rules/*.mdc` (`globs:`) | `.github/instructions/*.instructions.md` (`applyTo:`) | - | `.agents/rules/*.md` (`trigger: glob`, `globs:`) |
| Agents | `.claude/agents/*.md` | `.opencode/agents/*.md` | `.cursor/agents/*.md` | `.github/agents/*.agent.md` | `~/.codex/config.toml` | `.agents/agents/*.md` |
| Skills | `.claude/skills/*/SKILL.md` | `.opencode/skills/*/SKILL.md` | `.cursor/skills/*/SKILL.md` | `.github/skills/*/SKILL.md` | `.codex/skills/*/SKILL.md` | `.agents/skills/*/SKILL.md` |
| Commands | `.claude/commands/*.md` | `.opencode/commands/*.md` | `.cursor/commands/*.md` | `.github/prompts/*.prompt.md` | - | `.agents/skills/*/SKILL.md` (exported as skills; imports `.agents/workflows/*.md`) |
| MCP | `.mcp.json` | `opencode.json` | `.cursor/mcp.json` | `.github/mcp.json` | `~/.codex/config.toml` | `.agents/mcp_config.json` |
| Hooks | `.claude/settings.json` | - | `.cursor/hooks.json` (Node wrappers) | `.github/hooks/*.json` (`version: 1`) | `.codex/hooks.json` | `.agents/hooks.json` (Node wrappers in `.agents/hooks/`) |

One converter serves the Antigravity CLI, App and IDE, which share the `.agents/` layout. Export
writes `AGENTS.md` and never `GEMINI.md`.

## Other files

| File | Written by |
|------|------------|
| `.cursor/cli.json` | `--to cursor`, for permissions (see [Permissions](../../concepts/permissions/)) |
| `.cursor/harnessport-model.jsonl` | The Cursor model-log hook that `--log-model` adds |
| `<path>.bak` | `--force`, holding the file that was replaced |
| `.agents/hooks/harnessport-permissions.mjs` | `--to antigravity`, the permission guard |

## What's next

- [Hooks for Cursor](../hooks-cursor/).
