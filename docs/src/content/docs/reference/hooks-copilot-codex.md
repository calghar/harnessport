---
title: Copilot and Codex hooks
description: Where Copilot and Codex CLI keep hooks, and how round trips treat them.
sidebar:
  order: 7
---

Both harnesses support hooks in the [support matrix](../support-matrix/). This page holds their file
locations, the hooks each one refuses, and the one round-trip rule on record.

## Copilot

- Hooks live in `.github/hooks/*.json`, written with `version: 1`.
- Copilot round trips preserve imported hook JSON basenames and grouping. Hooks from other sources
  use `.github/hooks/hooks.json`.
- `PreToolUse` is `lossy`: Copilot reads a top-level `permissionDecision`, not the nested
  `hookSpecificOutput`, so a Claude JSON deny is not enforced. Exit `0` with no output counts as allow.
- `PostToolUse` matcher names are replaced with Copilot runtime tool names, which makes the hook
  `lossy`. A token with no runtime name is not written.
- A fail-closed hook on any other event is `lossy`, because Copilot runs it fail-open.
- These hooks are not written:
  - A hook with exec-form `args`, because a Copilot hook holds one shell string in `bash`.
  - `UserPromptSubmit`, because Copilot drops the output of config-file `userPromptSubmitted` hooks.
  - `PermissionRequest`, because harnessport does not map the CLI `permissionRequest` event and
    Copilot cloud has no such event.
  - A fail-closed `PreToolUse`, because a timeout fails open.

## Codex CLI

- Hooks live in `.codex/hooks.json`.
- Codex hooks keep the Claude shape, and `Bash` is the only matcher written.
- A hook with a `timeout` is `lossy`, because the unit of the handler `timeout` field is unverified.
- These hooks are not written:
  - A hook whose matcher names any tool other than `Bash`.
  - A fail-closed hook, because the Codex handler schema has no fail-closed field.
  - A hook with exec-form `args`.

## Guardrails and exit codes

A guardrail is a hook on `PreToolUse`, `PermissionRequest` or `UserPromptSubmit`. A target that cannot
write or enforce a guardrail reports it `blocked`, and `convert` exits `2`. Any other hook the target
does not write is `dropped`, and the exit code is unchanged. See [Fidelity](../../concepts/fidelity/).

## What's next

- [Architecture](../architecture/): where the converters live in the source.
