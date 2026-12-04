---
title: Verify the report
description: Use verify to confirm that the fidelity report is honest.
sidebar:
  order: 3
---

`verify` converts a directory into a temporary directory, reads the result back, and splits loss into
what the conversion admitted and what it did not. It never writes into the directory it is given.

## Run it

```sh
harnessport verify ./my-project --from claude --to cursor
```

```
Verified claude -> cursor via /var/folders/f2/5cc8txnd5k7gc3kfznh8tpn80000gp/T/harnessport-verify-fE6po1

5 accounted for, 0 unaccounted for

  ACCOUNTED FOR (reported by the conversion)
    agent backend
    command check
    mcp github
    mcp search
    permission WebSearch(*)

Every loss was accounted for.
```

The temporary directory differs on every run. The command exits `0`.

## Read the result

Most conversions lose something. `verify` exits `2` only when something disappears that the report
called `exact`, which means the report is wrong. The test suite runs the same comparison over all 30
conversion paths.

| Section | Meaning |
|---------|---------|
| `ACCOUNTED FOR` | Loss the conversion reported |
| `UNACCOUNTED FOR` | Loss that occurred while the conversion reported the item as `exact` |

An `UNACCOUNTED FOR` entry is a defect in the conversion, not in the configuration being converted.

## JSON output

`--json` prints the same split on stdout:

```json
{
  "from": "claude",
  "to": "cursor",
  "accounted": [
    { "kind": "agent", "name": "backend" },
    { "kind": "command", "name": "check" },
    { "kind": "mcp", "name": "github" },
    { "kind": "mcp", "name": "search" },
    { "kind": "permission", "name": "WebSearch(*)" }
  ],
  "unaccounted": []
}
```

The command prints each entry on several lines. They are joined here to save space.

## What's next

- [Check for drift](../check/) between the harness configs in one directory.
