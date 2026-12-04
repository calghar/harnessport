---
title: Exit codes
description: What exit codes 0, 1 and 2 mean for convert, verify and check.
sidebar:
  order: 2
---

| Code | `convert` | `verify` | `check` |
|------|-----------|----------|---------|
| `0` | Converted. Items may be `lossy` or `dropped`, and both are ordinary. | Every loss was accounted for. | The detected harnesses agree, or only one was found. |
| `1` | Could not run: unknown harness name, identical source and target, or no source config found. | Same. | No harness configuration detected. |
| `2` | One or more items were `blocked`: a refused overwrite, a permission that cannot be expressed without weakening it, or a malformed source file. Other files were still written. | Something was lost that the report called `exact`. | The detected harnesses have diverged. |

`detect` and `list` exit `0`. `detect` exits `0` even when it finds no configuration.

A guardrail hook that the target cannot write or enforce is `blocked`, so `convert` exits `2`. Cursor
and Antigravity also block a fail-closed `PreCompact` hook. Any other hook the target cannot write is
`dropped` and the exit code is unchanged. See
[Fidelity](../../concepts/fidelity/).

## What's next

- [File locations](../file-locations/): where each harness keeps its files.
