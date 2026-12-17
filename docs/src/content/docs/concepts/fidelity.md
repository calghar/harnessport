---
title: Fidelity
description: The four fidelity statuses and how hooks affect them.
sidebar:
  order: 2
---

Every item in a conversion carries one of four statuses.

| Status | Meaning |
|--------|---------|
| <span class="status-exact">`exact`</span> | Represented fully, nothing dropped |
| <span class="status-lossy">`lossy`</span> | Written, but with detail the target cannot hold dropped |
| <span class="status-dropped">`dropped`</span> | Not written, because the target has no equivalent concept |
| <span class="status-blocked">`blocked`</span> | Refused, because writing it would misrepresent the source |

`convert` prints a summary line and lists the `blocked`, `lossy` and `dropped` items with a reason:

```
Fidelity: 9 exact, 2 lossy, 1 dropped, 0 blocked
```

## Exit code

`lossy` and `dropped` items are ordinary and `convert` exits `0`. One or more `blocked` items make
it exit `2`. The rest of the conversion still completes, so the files are written along with an
account of what did not carry. See [Exit codes](../../reference/exit-codes/).

## Hook fidelity

A guardrail is a hook on `PreToolUse`, `PermissionRequest` or `UserPromptSubmit`.

- A target that cannot write or enforce a guardrail reports it `blocked`, and `convert` exits `2`.
- Cursor and Antigravity also report a fail-closed `PreCompact` hook `blocked`, because neither can
  make it block.
- Any other hook the target cannot write is `dropped`, and the exit code is unchanged.

Per-harness hook mappings are on the [Cursor](../../reference/hooks-cursor/),
[Antigravity](../../reference/hooks-antigravity/), [Devin](../../reference/hooks-devin/) and
[Copilot and Codex](../../reference/hooks-copilot-codex/) pages.

## Checking the report

The report itself can be wrong. [`verify`](../../getting-started/verify/) converts into a temporary
directory, reads the result back and exits `2` when something disappears that the report called
`exact`.

## What's next

- [Never overwrite](../never-overwrite/): why a conversion blocks on an existing file.
