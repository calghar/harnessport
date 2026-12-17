---
title: Overview
description: What harnessport converts, how the canonical model works, and how fidelity is reported.
sidebar:
  order: 1
---

harnessport is a command-line tool that converts the configuration of one AI coding harness into the
configuration of another. It handles rules, agents, skills, commands, MCP servers, permissions,
hooks and formatters.

![harnessport overview: the CLI imports a source harness into the canonical model and exports it to a target harness, reporting each item's fidelity](../../assets/diagrams/overview.png)

## The seven harnesses

| Harness | Name in `--from` and `--to` |
|---------|------------------------------|
| Claude Code | `claude` |
| OpenCode | `opencode` |
| Cursor | `cursor` |
| Copilot | `copilot` |
| Codex CLI | `codex` |
| Antigravity CLI | `antigravity` |
| Devin CLI | `devin` |

One converter serves the Antigravity CLI, App and IDE, which share the `.agents/` layout.

## How a conversion works

harnessport imports the source tool's config files into a canonical intermediate format, then
exports that format to the target tool's file structure. Every item is classified as it crosses.
The [canonical model](../concepts/canonical-model/) page lists what the format holds.

The [architecture](../reference/architecture/) page maps the source files behind each step.

## What crosses

Each harness supports a different subset of the eight features. The
[support matrix](../reference/support-matrix/) shows which features cross for each harness. It is
generated from each converter's own declaration, and `harnessport list` prints the same table in the
terminal.

## How fidelity is reported

A feature that does not map cleanly is reported with its reason. Each item has one of four statuses:

| Status | Meaning |
|--------|---------|
| <span class="status-exact">exact</span> | Represented fully, nothing dropped |
| <span class="status-lossy">lossy</span> | Written, but with detail the target cannot hold dropped |
| <span class="status-dropped">dropped</span> | Not written, because the target has no equivalent concept |
| <span class="status-blocked">blocked</span> | Refused, because writing it would misrepresent the source |

[Fidelity](../concepts/fidelity/) covers the statuses and the exit code they produce.

## What's next

- [Install harnessport](../getting-started/install/) and run a first conversion.
- Read the [canonical model](../concepts/canonical-model/) to see what a conversion carries.
