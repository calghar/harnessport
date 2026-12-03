---
title: Round trips
description: What survives converting a configuration to another harness and back.
sidebar:
  order: 3
---

A round trip converts a configuration to another harness and back. `verify` automates it: it
converts into a temporary directory and reads the result back.

## What the tool guarantees

- A scoped rule keeps its scope. `cursor → claude → cursor` returns the same `globs:` value. See
  [File-scoped rules](../../concepts/file-scoped-rules/).
- Copilot round trips preserve imported hook JSON basenames and grouping. Hooks from other sources
  use `.github/hooks/hooks.json`.
- Re-running a conversion is idempotent. Identical content is a no-op.
- Most conversions lose something. `verify` fails only when the report called an item `exact` and the
  item disappeared. The test suite runs that comparison over all 30 conversion paths.

## Example: Cursor to Claude Code and back

```sh
harnessport convert --from cursor --to claude --source ./cursor-project --target ./claude-out
harnessport convert --from claude --to cursor --source ./claude-out --target ./cursor-back
```

The first command reports `Fidelity: 6 exact, 0 lossy, 0 dropped, 0 blocked`. The second reports:

```
Fidelity: 5 exact, 1 lossy, 0 dropped, 0 blocked

  LOSSY
    mcp linear
      Cursor stores enabled state outside mcp.json
```

Both commands exit `0`.

## Confirm the two sides agree

Copy the original `.cursor` directory into `claude-out`, so that it holds both harnesses, and run
`check`:

```sh
harnessport check ./claude-out
```

```
Detected: claude, cursor

The detected harnesses agree.
```

The command exits `0`.

## What's next

- [Troubleshooting](../../troubleshooting/): known issues with hooks and existing files.
