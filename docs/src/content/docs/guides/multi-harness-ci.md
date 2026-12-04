---
title: Multi-harness CI
description: Run check in CI and in a pre-commit hook to keep harness configs in step.
sidebar:
  order: 2
---

`check` is read-only and exits non-zero when the harness configs in a directory disagree, so it works
as a gate. The exit codes are `0` (agree, or only one harness found), `1` (no harness configuration
detected) and `2` (diverged).

## GitHub Actions

```yaml
name: harness-config
on: [pull_request]
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npx harnessport check .
```

A diverged configuration fails the job with exit `2`. The message ends with
`Run "harnessport convert" to bring one into line with another.`

## Pre-commit hook

Save as `.git/hooks/pre-commit` and make it executable:

```sh
#!/bin/sh
npx harnessport check .
```

The hook's exit status is the exit status of `check`, so exit `2` aborts the commit.

With a husky setup, put the same `npx harnessport check .` line in `.husky/pre-commit`.

A repository that configures one harness exits `0` with `Only one harness found`, so the hook is safe
to install before a second harness is added. A repository with none exits `1`.

## Machine-readable output

`--json` prints the report on stdout and moves the text to stderr:

```sh
npx harnessport check . --json
```

```json
{
  "detected": [
    "claude",
    "cursor"
  ],
  "divergences": [
    {
      "kind": "rule",
      "name": "CLAUDE.md",
      "presentIn": "claude",
      "absentFrom": "cursor"
    }
  ]
}
```

Only the first of the 18 divergences for the sample directory is shown.

## Bring one config into line

The report names which harness holds an item and which lacks it. `harnessport convert` copies the
item across. See [Claude Code to Cursor](../claude-to-cursor/).

## What's next

- [Round trips](../round-trips/): what survives converting back and forth.
