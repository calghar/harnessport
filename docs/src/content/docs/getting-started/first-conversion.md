---
title: First conversion
description: Convert a Claude Code project to OpenCode and read the fidelity summary.
sidebar:
  order: 2
---

This page converts a Claude Code project to OpenCode. The commands below ran against the repository's
`tests/fixtures/sample-project`, copied to `./my-project`. The same steps apply to any directory
that holds a Claude Code configuration.

## Convert

```sh
harnessport convert --from claude --to opencode --source ./my-project --target ./out
```

```
Importing from claude...
  Rules: 1, Agents: 2, Skills: 1
  Commands: 1, MCP Servers: 2
  Permissions: 4, Hooks: 0, Formatters: 1

Exporting to opencode...

Wrote 6 file(s):
  out/AGENTS.md
  out/.opencode/agents/backend.md
  out/.opencode/agents/reviewer.md
  out/.opencode/skills/testing/SKILL.md
  out/.opencode/commands/check.md
  out/opencode.json

Fidelity: 9 exact, 2 lossy, 1 dropped, 0 blocked

  LOSSY
    command check
      OpenCode commands have no allowed-tools field; the original list was kept as an HTML comment
    agent backend
      agent skills and tools were remapped onto OpenCode permission fields

  DROPPED
    permission WebFetch(domain:github.com)
      OpenCode has no URL or domain patterns for "WebFetch", so this allow rule was dropped

Done!
```

The command exits `0`. Items reported `lossy` or `dropped` are ordinary and do not change the exit
code. Without `--target`, files are written into the source directory.

## Read the summary

The `Fidelity:` line counts the four statuses. Blocked, lossy and dropped items are listed below it
with a reason. The statuses are defined in [Fidelity](../../concepts/fidelity/).

## Preview first

`--dry-run` shows the files a conversion would create and writes nothing:

```sh
harnessport convert --from claude --to cursor --source ./my-project --dry-run
```

```
[DRY RUN] Exporting to cursor...

Would write 9 file(s):
  my-project/.cursor/hooks/harnessport-format.mjs
  my-project/.cursor/hooks.json
  my-project/.cursor/cli.json
  my-project/.cursor/rules/claude.mdc
  my-project/.cursor/commands/check.md
  my-project/.cursor/agents/backend.md
  my-project/.cursor/agents/reviewer.md
  my-project/.cursor/skills/testing/SKILL.md
  my-project/.cursor/mcp.json

Fidelity: 6 exact, 5 lossy, 1 dropped, 0 blocked
```

The import summary and the `LOSSY` and `DROPPED` lists are omitted here.

## Read the report as JSON

`--json` prints the fidelity report as JSON on stdout. Progress text goes to stderr, so stdout stays
parseable and `--json` is the stable surface for scripting.

```sh
harnessport convert --from claude --to opencode --source ./my-project --target ./out --json
```

```json
{
  "from": "claude",
  "to": "opencode",
  "dryRun": false,
  "filesWritten": [
    "out/AGENTS.md",
    "out/.opencode/agents/backend.md",
    "out/.opencode/agents/reviewer.md",
    "out/.opencode/skills/testing/SKILL.md",
    "out/.opencode/commands/check.md",
    "out/opencode.json"
  ],
  "items": [
    {
      "phase": "export",
      "kind": "permission",
      "name": "WebFetch(domain:github.com)",
      "status": "dropped",
      "reason": "OpenCode has no URL or domain patterns for \"WebFetch\", so this allow rule was dropped"
    }
  ]
}
```

The `items` array is shortened here to one entry. The command prints one entry per converted item.

## What's next

- [Verify the report](../verify/) to confirm that nothing was lost without being reported.
