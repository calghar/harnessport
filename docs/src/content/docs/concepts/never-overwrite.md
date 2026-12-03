---
title: Never overwrite
description: How harnessport treats files that already exist at a target path.
sidebar:
  order: 3
---

A different file at a target path is left alone and reported `blocked`. The conversion still
completes and exits `2`.

- Identical content is a no-op, so re-running a conversion is idempotent.
- `--force` replaces the file and saves the previous content to `<path>.bak`.

Every write goes through `writeIfNotDry` in `src/utils.ts`, so the rule has one enforcement point.

## Example

The target directory below already holds an `AGENTS.md` with other content.

```sh
harnessport convert --from claude --to opencode --source ./my-project --target ./blocked
```

```
Fidelity: 9 exact, 2 lossy, 1 dropped, 1 blocked

  BLOCKED
    rule blocked/AGENTS.md
      a different file already exists at this path; refusing to overwrite it. Re-run with --force to replace it, keeping a .bak copy

  LOSSY
    command check
      OpenCode commands have no allowed-tools field; the original list was kept as an HTML comment
    agent backend
      agent skills and tools were remapped onto OpenCode permission fields

  DROPPED
    permission WebFetch(domain:github.com)
      OpenCode has no URL or domain patterns for "WebFetch", so this allow rule was dropped

1 item(s) blocked. Nothing was written in a weakened form.
```

The command exits `2`. The five other files were written. The import summary and file list are
omitted here.

## Force the overwrite

```sh
harnessport convert --from claude --to opencode --source ./my-project --target ./blocked --force
```

```
Fidelity: 9 exact, 2 lossy, 1 dropped, 0 blocked
```

The command exits `0` and `blocked/AGENTS.md.bak` holds the earlier content, `my own notes`.

## What's next

- [Permissions](../permissions/): the other rule with a single enforcement point.
