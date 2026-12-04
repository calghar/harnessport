---
title: Troubleshooting
description: Known issues with Cursor hooks, Antigravity hooks and blocked conversions.
sidebar:
  order: 20
---

## Cursor runs a hook command twice

**Symptom.** A converted hook command runs twice in Cursor.

**Cause.** The command is also in `.claude/settings.json`, and Cursor's Third-Party Imports setting
is on.

**Remedy.** In the IDE, turn Third-Party Imports off to stop the second run. The Cursor CLI has no
opt-out, so there the command always runs twice. `convert` reports the affected formatter as `lossy`
with this reason:

```
formatter *.{js,ts,jsx,tsx}
  the formatter runs twice when `.claude/settings.json` also holds it and Third-Party Imports is on
```

## Antigravity hooks do not fire

**Symptom.** A generated Antigravity hook or the permission guard does nothing.

**Cause.** Hooks do not fire under every `agy` authentication mode (CLI issue #893). A guard that
does not fire enforces nothing. `convert` reports the permissions it routes through the guard as
`lossy` and names this issue.

**Remedy.** None in harnessport. The wrappers also need `node` on `PATH`, and `ask` rules are denied
in headless mode. See [Antigravity hooks](../reference/hooks-antigravity/).

## Convert exits 2 with a blocked file

**Symptom.** `convert` exits `2` and the report lists a `BLOCKED` rule:

```
BLOCKED
  rule blocked/AGENTS.md
    a different file already exists at this path; refusing to overwrite it. Re-run with --force to replace it, keeping a .bak copy
```

**Cause.** A different file already exists at the target path. The other files were still written.

**Remedy.** Choose a different `--target`, or re-run with `--force`. `--force` replaces the file and
saves the previous content to `<path>.bak`. An identical file is not blocked. See
[Never overwrite](../concepts/never-overwrite/).

## Convert exits 2 on a permission

**Symptom.** `convert` exits `2` and a `permission` item is `BLOCKED`.

**Cause.** The target cannot express a `deny` or `ask` rule without turning it into an `allow`. No
flag overrides this. See [Permissions](../concepts/permissions/).

**Remedy.** Write the rule by hand in the target harness. The other items are already written.

## Convert exits 1

**Symptom.** `convert` exits `1` before writing.

**Cause.** One of: an unknown harness name, identical `--from` and `--to`, `--log-model` with a target
other than `cursor`, or no source configuration in the source directory.

**Remedy.** Run `harnessport detect <dir>` to see which harnesses the directory holds. See
[Exit codes](../reference/exit-codes/).
