---
title: Canonical model
description: The intermediate format every conversion passes through.
sidebar:
  order: 1
---

harnessport imports the source tool's config files into a canonical intermediate format, then
exports that format to the target tool's file structure.

## What the format holds

The format holds eight kinds of item:

- rules
- agents
- skills
- commands
- MCP servers
- permissions
- hooks
- formatters

Each kind has a field in the format that every converter reads and writes. A file-scoped rule, for
example, has one canonical scope field. Cursor's `globs:`, Copilot's `applyTo:` and Claude Code's
`paths:` all map to it. See [File-scoped rules](../file-scoped-rules/).

## Classification

Every item is classified as it crosses. A feature that does not map cleanly is reported with its
reason. The four statuses are described in [Fidelity](../fidelity/).

## One declaration per converter

Each converter declares its own `capabilities`. `harnessport list` and the
[support matrix](../../reference/support-matrix/) both render from that declaration, so the CLI and
the documentation cannot disagree. A test asserts every cell of the matrix.

## One converter for the Antigravity family

One converter serves the Antigravity CLI, App and IDE, which share the `.agents/` layout. Export
writes `AGENTS.md` and never `GEMINI.md`.

## What's next

- [Fidelity](../fidelity/): the four statuses and the exit code they set.
