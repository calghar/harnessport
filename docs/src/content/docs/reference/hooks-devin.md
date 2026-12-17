---
title: Devin hooks
description: How hooks map to Devin events, and how generated wrappers translate payloads.
sidebar:
  order: 8
---

Devin runs hooks from `.devin/hooks.v1.json`. Claude-dialect hooks exported to Devin run through
generated Node wrappers in `.devin/hooks/`; the wrappers need `node` on `PATH`. A native
`devin`-dialect hook is written directly when it has no `args` and no `failClosed` requirement.
Otherwise it receives a pass-through wrapper.

A guardrail is a hook on `PreToolUse`, `PermissionRequest` or `UserPromptSubmit`. A target that
cannot write or enforce a guardrail reports it `blocked`, and `convert` exits `2`. Any other hook
the target cannot write is `dropped`, and the exit code is unchanged.

## Events

Claude-dialect hooks export to Devin on `PreToolUse`, `PostToolUse`, `PermissionRequest`,
`UserPromptSubmit`, `Stop`, `PreCompact`, `SessionStart` and `SessionEnd`. A non-tool event is
written without a matcher because Devin does not apply matchers there.

`devin`-dialect hooks also support `PostCompaction` and `SessionTitle`. Devin-only events are not
invented when another dialect is exported. A Copilot-dialect hook is reported rather than treated
as a Devin hook.

| Hook or detail | Status | Reason |
|----------------|--------|--------|
| `PreToolUse` or `PermissionRequest` wrapper | <span class="status-lossy">`lossy`</span> | Devin has no force-ask hook decision |
| `PostToolUse` | <span class="status-lossy">`lossy`</span> | Devin's `tool_response` shape is not Claude's tool response shape |
| `PreCompact` | <span class="status-lossy">`lossy`</span> | Devin supplies context-size fields rather than Claude's compaction fields |
| Matcher on a non-tool event | <span class="status-lossy">`lossy`</span> | Devin does not apply matchers there |
| Matcher targeting `Write` or `Edit` | <span class="status-lossy">`lossy`</span> | It also matches `apply_patch`, which does not preserve the write/edit distinction |
| `Notification`, `SubagentStart`, `SubagentStop` or `PostToolUseFailure` | <span class="status-dropped">`dropped`</span> | Devin has no such event for a Claude-dialect hook |

## Wrappers

A generated wrapper reads Devin JSON on stdin and runs the source command with Claude-shaped JSON.
It sets `CLAUDE_PROJECT_DIR` to the project directory and runs the command there. Wrapper metadata
preserves the source command, event, matcher, `args`, timeout and `failClosed`, so importing the
wrapper recovers the original hook.

The wrapper always exits `0`. Source exit `2` or a Claude permission decision of `deny` prints
`decision: "block"`; `allow` prints `decision: "approve"`; `ask` or no opinion prints nothing.
`hookSpecificOutput.additionalContext` and `hookSpecificOutput.updatedInput` pass through. A
failure or timeout in a `failClosed` source command prints `decision: "block"`. For a timed
fail-closed hook, the outer Devin timeout is one second longer than the source timeout.

Tool names translate as follows. MCP tool names pass unchanged.

| Devin tool | Claude Code tool |
|------------|------------------|
| `exec` | `Bash` |
| `read` | `Read` |
| `write` | `Write` |
| `edit` | `Edit` |
| `apply_patch` | `Edit` |
| `grep` | `Grep` |
| `glob` | `Glob` |
| `webfetch` | `WebFetch` |
| `web_search` | `WebSearch` |
| `notebook_read` | `NotebookRead` |
| `notebook_edit` | `NotebookEdit` |

## Import and formatters

Devin import reads `.devin/hooks.v1.json`, hooks under the `hooks` key of `.devin/config.json` and
`.devin/config.local.json`, and project Claude settings files when Claude compatibility import is
enabled. Legacy `.cognition` hook files are not imported. A hand-written Devin command hook imports
with dialect `devin`; a generated harnessport wrapper imports as its original hook. Identical
native entries import once, a matcher list imports as an alternation, and a hook of type `prompt`
is reported `dropped`.

A shell-free formatter exports as a `PostToolUse` command whose matcher covers `edit`, `write` and
`apply_patch`. The generated runner reads the edited path from `tool_input.file_path`. A formatter
whose command or glob contains shell syntax is reported `dropped`.

## What's next

- [Architecture](../architecture/): where the converters live in the source.
