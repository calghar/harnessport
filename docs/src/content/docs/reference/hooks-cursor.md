---
title: Cursor hooks
description: How Claude Code hooks map to Cursor events, and how the Read guardrail works.
sidebar:
  order: 5
---

Cursor runs hooks through Node wrappers registered in `.cursor/hooks.json`.

A guardrail is a hook on `PreToolUse`, `PermissionRequest` or `UserPromptSubmit`. A target that
cannot write or enforce a guardrail reports it `blocked`, and `convert` exits `2`. A fail-closed
`PreCompact` hook is also `blocked`. Any other hook the target cannot write is `dropped`, and the exit
code is unchanged.

## Event mapping

| Claude Code hook | Cursor event | Status | Notes |
|------------------|--------------|--------|-------|
| `PreToolUse`, matcher `Bash` | `beforeShellExecution` | <span class="status-exact">`exact`</span> | |
| `PreToolUse`, matcher `Read` | `beforeReadFile` | <span class="status-lossy">`lossy`</span> | See [The `Read` guardrail](#the-read-guardrail) |
| `PreToolUse`, matcher `Agent` | `preToolUse`, matcher `Subagent` | <span class="status-exact">`exact`</span> | The wrapper renames that tool to `Agent` so the brief in `tool_input.prompt` reaches the hook |
| `PreToolUse`, matcher `Write` or `Grep` | `preToolUse` | <span class="status-exact">`exact`</span> | |
| `PreToolUse`, matcher `Edit` or `MultiEdit` | `preToolUse`, matcher `Write` | <span class="status-lossy">`lossy`</span> | Cursor `Write` covers both creates and edits |
| `PreToolUse`, no matcher or `*` | `preToolUse` | <span class="status-lossy">`lossy`</span> | Cursor tool names other than `Shell` and `Subagent` reach the script unrenamed |
| `PreToolUse`, any other matcher token | None | <span class="status-blocked">`blocked`</span> | Cursor has no mapping for the token |
| `SessionStart` | `sessionStart` | <span class="status-lossy">`lossy`</span> | Accepts only `additional_context` and `env` from the hook |
| `SessionEnd` | `sessionEnd` | <span class="status-exact">`exact`</span> | |
| `Stop` | `stop` | <span class="status-lossy">`lossy`</span> | A block becomes a `followup_message`, capped by `loop_limit` (default 5) |
| `SubagentStart` | `subagentStart` | <span class="status-lossy">`lossy`</span> | One observed Cursor CLI spawn emitted `preToolUse` for `Subagent` but not `subagentStart` |
| `SubagentStop` | `subagentStop` | <span class="status-lossy">`lossy`</span> | `followup_message` applies on `completed` only and is capped by `loop_limit` |
| `PreCompact` | `preCompact` | <span class="status-lossy">`lossy`</span> | An observer that cannot block. A fail-closed `PreCompact` is `blocked` |
| `UserPromptSubmit` | `beforeSubmitPrompt` | <span class="status-lossy">`lossy`</span> | Cannot add context to the prompt |
| `PostToolUse` | `postToolUse` | <span class="status-lossy">`lossy`</span> | Cannot block the tool result |
| `PostToolUseFailure` | `postToolUseFailure` | <span class="status-lossy">`lossy`</span> | Cannot block |
| `PermissionRequest` | None | <span class="status-blocked">`blocked`</span> | Cursor has no `PermissionRequest` event with a verified block contract |
| `Notification` and every other event | None | <span class="status-dropped">`dropped`</span> | Cursor runs the hook only if `.claude/settings.json` holds it and Third-Party Imports is on |

On `PostToolUse` and `PostToolUseFailure`, a matcher token Cursor cannot map makes the hook `dropped`.

## The `Read` guardrail

The `Read` guardrail works in two parts:

- A `preToolUse` wrapper marks each agent read by `tool_use_id`.
- A `beforeReadFile` wrapper runs the hook on marked reads only, so Cursor's own whole-file reads for
  edits pass. It recovers the `Read` range from the content line count.

A read whose `preToolUse` never ran is allowed. That event order is unverified.

## Hooks that run twice

A hook command runs twice when `.claude/settings.json` also holds it and Cursor's Third-Party Imports
is on. In the IDE, turning that setting off stops the second run. The Cursor CLI has no opt-out, so
there the command always runs twice. See
[Troubleshooting](../../troubleshooting/#cursor-runs-a-hook-command-twice).

## Model log

`--log-model` registers a `stop` wrapper, `.cursor/hooks/harnessport-model-log.mjs`, that appends the
active model to `.cursor/harnessport-model.jsonl` once per finished task.

## What's next

- [Antigravity hooks](../hooks-antigravity/).
