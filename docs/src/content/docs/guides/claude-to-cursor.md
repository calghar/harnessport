---
title: Claude Code to Cursor
description: Convert a Claude Code project to Cursor, review the report and verify the result.
sidebar:
  order: 1
---

This guide converts a Claude Code project to Cursor. The output below comes from the repository's
`tests/fixtures/sample-project`, copied to `./my-project`.

## 1. Confirm the source

```sh
harnessport detect ./my-project
```

```
Detected: claude
```

## 2. Preview

```sh
harnessport convert --from claude --to cursor --source ./my-project --dry-run
```

`--dry-run` lists the files that would be written and prints the fidelity report. See
[First conversion](../../getting-started/first-conversion/) for the output.

## 3. Convert

```sh
harnessport convert --from claude --to cursor --source ./my-project --target ./cursor-out
```

```
Wrote 9 file(s):
  cursor-out/.cursor/hooks/harnessport-format.mjs
  cursor-out/.cursor/hooks.json
  cursor-out/.cursor/cli.json
  cursor-out/.cursor/rules/claude.mdc
  cursor-out/.cursor/commands/check.md
  cursor-out/.cursor/agents/backend.md
  cursor-out/.cursor/agents/reviewer.md
  cursor-out/.cursor/skills/testing/SKILL.md
  cursor-out/.cursor/mcp.json

Fidelity: 6 exact, 5 lossy, 1 dropped, 0 blocked

  LOSSY
    agent backend
      Cursor agent files cannot hold: skills, tools
    command check
      Cursor command files cannot hold: description, allowedTools
    mcp github
      Cursor stores enabled state outside mcp.json
    mcp search
      Cursor stores enabled state outside mcp.json
    formatter *.{js,ts,jsx,tsx}
      the formatter runs twice when `.claude/settings.json` also holds it and Third-Party Imports is on

  DROPPED
    permission WebSearch(*)
      Cursor has no documented permission token for this Claude tool or pattern, so this allow rule was dropped
```

The Claude Code formatter hook becomes a Node wrapper registered in `.cursor/hooks.json`:

```json
{
  "version": 1,
  "hooks": {
    "afterFileEdit": [
      {
        "command": "node .cursor/hooks/harnessport-format.mjs \"*.{js,ts,jsx,tsx}\" prettier --write"
      }
    ]
  }
}
```

The allow rules become tokens in `.cursor/cli.json`:

```json
{
  "permissions": {
    "allow": [
      "WebFetch(domain:github.com)",
      "Shell(npm:run:*)",
      "Shell(git:add *)"
    ],
    "deny": []
  }
}
```

## 4. Verify

```sh
harnessport verify ./my-project --from claude --to cursor
```

`verify` exits `0` when every loss above was reported. See [Verify the report](../../getting-started/verify/).

## Log the active model

`--log-model` adds a `stop` wrapper that appends the active model to `.cursor/harnessport-model.jsonl`
once per finished task. It is valid only with `--to cursor`. Add that file to `.gitignore`.

```sh
harnessport convert --from claude --to cursor --source ./my-project --target ./cursor-log --log-model
```

The command writes one more file, `.cursor/hooks/harnessport-model-log.mjs`, and registers it under
`stop` in `.cursor/hooks.json`.

## Hooks that run twice

A hook command runs twice when `.claude/settings.json` also holds it and Cursor's Third-Party Imports
is on. See [Troubleshooting](../../troubleshooting/#cursor-runs-a-hook-command-twice).

## What's next

- [Run `check` in CI](../multi-harness-ci/) to keep both configs in step.
- [Round trips](../round-trips/): converting back and forth.
