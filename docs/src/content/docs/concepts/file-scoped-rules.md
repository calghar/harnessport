---
title: File-scoped rules
description: How a rule keeps its file scope across harnesses.
sidebar:
  order: 5
---

A scoped rule keeps its scope across harnesses rather than becoming an always-on instruction.
Cursor's `globs:`, Copilot's `applyTo:` and Claude Code's `paths:` map to the same canonical field.
So `cursor → claude → cursor` returns what the scope started as.

## Example

`tests/fixtures/cursor-project/.cursor/rules/typescript.mdc` holds a scoped rule:

```
---
description: TypeScript conventions
globs: src/**/*.ts
alwaysApply: false
---

Use strict mode and no implicit any.
```

```sh
harnessport convert --from cursor --to claude --source ./cursor-project --target ./claude-out
```

The rule becomes `claude-out/.claude/rules/typescript.md`:

```
---
paths:
  - src/**/*.ts
---
Use strict mode and no implicit any.
```

Converting `claude-out` back to Cursor writes `cursor-back/.cursor/rules/typescript.mdc`:

```
---
description: ''
globs: src/**/*.ts
alwaysApply: false
---
Use strict mode and no implicit any.
```

The scope returns. The Claude Code form holds `paths:` only, so the Cursor `description` comes back
empty.

## Where each harness keeps scoped rules

| Harness | File and scope key |
|---------|--------------------|
| Claude Code | `.claude/rules/*.md` (`paths:`) |
| Cursor | `.cursor/rules/*.mdc` (`globs:`) |
| Copilot | `.github/instructions/*.instructions.md` (`applyTo:`) |
| Antigravity CLI | `.agents/rules/*.md` (`trigger: glob`, `globs:`) |
| Devin CLI | `.devin/rules/**/*.md` (`trigger: glob`, `globs:`) |
| OpenCode | none |
| Codex CLI | none |

The full table is in [File locations](../../reference/file-locations/).

## What's next

- [Convert from Claude Code to Cursor](../../guides/claude-to-cursor/).
