---
title: CLI reference
description: Every harnessport command, argument and flag.
sidebar:
  order: 1
---

```
harnessport [options] [command]
```

| Global flag | Effect |
|-------------|--------|
| `-V`, `--version` | Print the version |
| `-h`, `--help` | Print help for the program or a command |

The harness names accepted by `--from` and `--to` are `claude`, `opencode`, `cursor`, `copilot`,
`codex`, `antigravity` and `devin`.

## convert

Convert harness configuration from one tool to another.

```
harnessport convert --from <tool> --to <tool> [--source <dir>] [--target <dir>] [--dry-run] [--json] [--force] [--log-model]
```

| Flag | Effect |
|------|--------|
| `--from <tool>` | Source harness (required) |
| `--to <tool>` | Target harness (required) |
| `--source <dir>` | Source directory, default `.` |
| `--target <dir>` | Target directory, defaults to the source directory |
| `--dry-run` | Show what would be created without writing files |
| `--json` | Emit the fidelity report as JSON on stdout |
| `--force` | Overwrite existing files, saving each previous file to `<path>.bak` |
| `--log-model` | Cursor only. Log the active model once per finished task |

With `--to cursor`, `--log-model` adds a `stop` wrapper that appends the active model to
`.cursor/harnessport-model.jsonl` once per finished task. Add that file to `.gitignore`. With any
other target, `--log-model` exits `1` with `--log-model requires --to cursor.`

A different file at a target path is left alone and reported `blocked`. See
[Never overwrite](../../concepts/never-overwrite/).

`convert` exits `1` when:

- a harness name is unknown (`Unknown source: "foo"`, followed by the list of available names)
- `--from` and `--to` name the same harness (`Source and target must be different.`)
- no configuration for `--from` is found in the source directory

It exits `2` when one or more items are `blocked`. See [Exit codes](../exit-codes/).

## verify

Round-trip a directory through a tool pair and report loss the conversion did not account for.

```
harnessport verify [dir] --from <tool> --to <tool> [--json]
```

| Argument or flag | Effect |
|------------------|--------|
| `[dir]` | Directory to verify, default `.` |
| `--from <tool>` | Source harness (required) |
| `--to <tool>` | Target harness (required) |
| `--json` | Emit the drift report as JSON on stdout |

`verify` converts into a temporary directory and never writes into `[dir]`. It exits `2` only when
something disappears that the report called `exact`. See
[Verify the report](../../getting-started/verify/).

## check

Report where the harness configs in one directory disagree. Read-only, and intended for CI.

```
harnessport check [dir] [--json]
```

| Argument or flag | Effect |
|------------------|--------|
| `[dir]` | Directory to check, default `.` |
| `--json` | Emit the divergence report as JSON on stdout |

See [Check for drift](../../getting-started/check/).

## detect

Auto-detect which harness is configured in a directory.

```
harnessport detect [dir]
```

| Argument | Effect |
|----------|--------|
| `[dir]` | Directory to scan, default `.` |

It prints `Detected: claude, opencode` for the harnesses found, or
`No harness configuration detected.` when there are none. Both cases exit `0`.

## list

Show the feature support matrix across harnesses.

```
harnessport list
```

`list` takes no arguments or flags. It prints the same table as the
[support matrix](../support-matrix/), with `✓` for `yes`, `~` for `user-level` and `-` for no
equivalent concept.

## Output streams

Use `--json` as the stable surface for scripting. With `--json`, human-readable output goes to
stderr so stdout stays parseable. This applies to `convert`, `verify` and `check`.

## What's next

- [Exit codes](../exit-codes/) for each command.
