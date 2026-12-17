## Why

Devin CLI keeps project configuration in `.devin/` and root `AGENTS.md`, a layout no harnessport target reads or writes. Its skills, custom subagents, MCP config, permissions and hooks are close enough to convert, but the file names, activation frontmatter, permission syntax and hook tool names differ from every existing harness.

This proposal describes harnessport at `43acd76` (v0.5.1) on `main`, read on 2026-12-16. Devin facts come from the public documentation at docs.devin.ai and the locally installed Devin CLI 3000.17.20 documentation, cross-checked on the same day.

## What Changes

- **ADDED** converter `devin` (label `Devin CLI`), accepted by `--from` and `--to`, listed by `list`, detected by `detect` and `check`.
- **ADDED** import and export of rules, skills, commands (as skills), agents, MCP servers, permissions, hooks and formatters.
- **ADDED** import of the project-level Cursor, Windsurf, Claude, Copilot, Codex, Kiro, OpenCode and Zed configuration Devin reads, controlled by `read_config_from`.
- **ADDED** a canonical `devin` hook dialect and generated translation wrappers for Claude-dialect hooks exported to Devin.
- **ADDED** secret-key filtering when importing local MCP config: sensitive keys are omitted and reported, never copied.
- **MODIFIED** target set from six to seven harnesses; conversion paths from 30 to 42.
- **MODIFIED** documentation, support matrix, overview diagram and logo inventory for the new harness.
- **MODIFIED** Copilot hook export rejects dialects it does not implement rather than treating every non-Claude dialect as Copilot.
- No existing fixture output changes. No change is **BREAKING**.

## Non-goals

- User-level files under a home directory as export destinations. Project conversion writes committed project files only.
- Devin Cloud plugin manifests, remote plugin installation, enterprise team settings, cloud-sourced MCP config, and cloud-only hook behavior.
- Windsurf user-level channel directories under `~/.codeium/`; project `.windsurf/` and `.codeium/skills/` are in scope because Devin reads them.
- Lazy loading of rule files from nested workspace directories. Harnessport converts the project-root configuration, including files recursively inside the root `.devin/rules/`, `.cursor/rules/` and `.windsurf/rules/` directories, but not separate `.devin/` or `.windsurf/` configuration directories found below the root.
- Live validation against Devin Cloud or a model-backed session. Local CLI behavior may be validated where it does not require sign-in or model use.

## Capabilities

### New Capabilities

- `devin-target`: detection, file layout, per-feature mapping, hook wrapper contract, permission mapping and fidelity reporting for Devin CLI.

### Modified Capabilities

- `antigravity-target`: removes the stale Antigravity-specific 30-path matrix requirement, superseded by target-independent verification of all 42 ordered pairs. The target-set requirement lives only in `features/target-set.feature`, whose source spec is absent in this checkout; that feature is edited in place (six becomes seven).

## Impact

- New on-disk outputs when exporting to `devin`: `.devin/rules/*.md`, `.devin/skills/*/SKILL.md`, `.devin/agents/*.md`, `.devin/mcp_config.json`, `.devin/config.json`, `.devin/hooks.v1.json`, `.devin/hooks/*.mjs`.
- No new runtime dependency. Wrappers use `node:` built-ins only and need `node` on `PATH`.
- A Devin target adds 12 conversion paths involving Devin and raises the full ordered-pair count from 30 to 42.
- Documentation and diagram assets name seven harnesses. The official Devin symbol is available from https://devin.ai/brand.
