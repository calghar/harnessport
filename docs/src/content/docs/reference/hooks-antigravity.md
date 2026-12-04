---
title: Antigravity hooks
description: How Claude Code hooks map to Antigravity events, and how the permission guard works.
sidebar:
  order: 6
---

Antigravity runs hooks through Node wrappers registered in `.agents/hooks.json`.

## Event mapping

| Claude Code hook | Antigravity event | Status | Notes |
|------------------|-------------------|--------|-------|
| `PreToolUse` | `PreToolUse` | <span class="status-exact">`exact`</span> | `lossy` when the matcher maps to more than one Antigravity tool name or names an MCP tool. `blocked` when a matcher token has no verified Antigravity tool |
| `PostToolUse` | `PostToolUse` | <span class="status-lossy">`lossy`</span> | The payload has no tool output and the hook cannot inject context |
| `PostToolUseFailure` | `PostToolUse` | <span class="status-lossy">`lossy`</span> | The failure arrives as the `error` string only |
| `Stop` | `Stop` | <span class="status-lossy">`lossy`</span> | Also fires when the agent is not idle |
| `SessionStart` | `SessionStart` | <span class="status-lossy">`lossy`</span> | Fires once per conversation, with no `source` field |
| `SubagentStart` | `PreToolUse`, tool `invoke_subagent` | <span class="status-lossy">`lossy`</span> | Runs before the spawn only |
| `UserPromptSubmit` | `PreInvocation` | <span class="status-lossy">`lossy`</span> | Runs per model call, and the wrapper acts on the first only |
| `SubagentStop`, `SessionEnd`, `PreCompact`, `Notification` | None | <span class="status-dropped">`dropped`</span> | Antigravity has no such event. A fail-closed `PreCompact` is `blocked` |
| `PermissionRequest` | None | <span class="status-blocked">`blocked`</span> | Antigravity has no such event, and this hook is a guardrail |

On `PostToolUse` and `PostToolUseFailure`, a matcher token with no verified Antigravity tool makes the
hook `dropped`.

## Wrappers and permissions

- Wrappers live in `.agents/hooks/` and need `node` on `PATH`.
- Antigravity has no repo-level permission file. A generated `PreToolUse` guard wrapper,
  `.agents/hooks/harnessport-permissions.mjs`, enforces permissions. It evaluates `deny` rules first,
  then `ask`, then `allow`.
- `ask` is denied in headless mode.
- Formatters run as a `PostToolUse` hook.
- A hand-written native `agy` hook imports as `dropped`. Only wrappers harnessport generated import
  back.

## Hooks may not fire

Hooks do not fire under every `agy` authentication mode (CLI issue #893), and a guard that does not
fire enforces nothing. See [Troubleshooting](../../troubleshooting/#antigravity-hooks-do-not-fire).

## What's next

- [Copilot and Codex hooks](../hooks-copilot-codex/).
