---
title: Permissions
description: Why harnessport never weakens a deny or ask rule, and how Cursor permissions map.
sidebar:
  order: 4
---

A `deny` or `ask` rule is never emitted as an `allow`, and no flag overrides this.

- If the target cannot express the rule, the entry is refused and reported rather than downgraded.
- The rest of the conversion still completes, so the files are written along with an account of what
  did not carry.

Every permission decision goes through `permissionStatus` in `src/utils.ts`, so the rule has one
enforcement point.

## Example

`tests/fixtures/claude-deny` holds `deny` rules for `Bash(curl *)` and `Read(./secrets/**)`. Converted
to Codex CLI, both are refused:

```
Fidelity: 1 exact, 0 lossy, 2 dropped, 4 blocked

  BLOCKED
    permission Bash(curl *)
      Codex CLI supports shell command `prefix_rule` rules, but this exporter writes none because the rules file path and project scope are UNVERIFIED; refusing to emit this "deny" rule as an allow
    permission Read(./secrets/**)
      Codex CLI supports shell command `prefix_rule` rules, but this exporter writes none because the rules file path and project scope are UNVERIFIED; refusing to emit this "deny" rule as an allow
```

The command exits `2`. The output is shortened to the first two blocked entries.

## Cursor permissions

- Documented `Shell`, `Read`, `Write`, `WebFetch` and `Mcp` allow and deny tokens are mapped.
- Claude MCP `ask` entries use `beforeMCPExecution` wrappers. Other `ask` entries are blocked.
- At user level, only the permission arrays in `~/.cursor/cli-config.json` are replaced. Other Cursor
  CLI settings are preserved.

## Antigravity permissions

Antigravity has no repo-level permission file. A generated `PreToolUse` guard wrapper enforces
permissions instead. See [Antigravity hooks](../../reference/hooks-antigravity/).

## What's next

- [File-scoped rules](../file-scoped-rules/): how a rule keeps its scope across harnesses.
