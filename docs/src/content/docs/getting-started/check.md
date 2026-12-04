---
title: Check for drift
description: Use check to find where the harness configs in one directory disagree.
sidebar:
  order: 4
---

`check` imports every harness configured in a directory and reports where they disagree. It writes
nothing, so it suits a pre-commit hook or a CI job.

Rules are compared by content, so the same text in `CLAUDE.md` and `AGENTS.md` is agreement rather
than divergence.

## Find which harnesses are configured

```sh
harnessport detect ./both
```

```
Detected: claude, cursor
```

`detect` exits `0` whether or not it finds a configuration. With none found it prints
`No harness configuration detected.`

## Run the check

The directory below holds a Claude Code project and a Cursor project side by side.

```sh
harnessport check ./both
```

```
Detected: claude, cursor

18 divergence(s)
  rule CLAUDE.md
    present in claude, absent from cursor
  agent backend
    present in claude, absent from cursor
  agent reviewer
    present in claude, absent from cursor
  skill testing
    present in claude, absent from cursor
  ...
  rule general.mdc
    present in cursor, absent from claude
  rule typescript.mdc
    present in cursor, absent from claude
  ...

18 divergence(s). Run "harnessport convert" to bring one into line with another.
```

The command exits `2`. The list is shortened here: the full output has 18 entries.

## Other outcomes

| Directory | Output | Exit |
|-----------|--------|------|
| One harness configured | `Only one harness found (claude); nothing to compare against.` | `0` |
| Harnesses agree | `The detected harnesses agree.` | `0` |
| No harness configured | `No harness configuration detected in ./empty` | `1` |

`--json` prints `detected` and `divergences` on stdout. The [exit codes](../../reference/exit-codes/)
page lists every code.

## What's next

- [Convert from Claude Code to Cursor](../../guides/claude-to-cursor/) end to end.
- [Run `check` in CI](../../guides/multi-harness-ci/).
