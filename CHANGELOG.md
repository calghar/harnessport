# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.6.0] - 2026-12-17

### Added

- Added the `devin` converter for Devin CLI, covering rules, skills, commands, agents, MCP servers, permissions, hooks and formatters under `.devin/`
- Added a canonical `devin` hook dialect and generated wrappers for Claude-dialect hooks exported to Devin CLI
- Added project-level compatibility imports for Cursor, Windsurf, Claude, Copilot, Codex, Kiro, OpenCode and Zed configuration read by Devin

### Changed

- Changed conversion verification and documentation from 30 ordered harness pairs to 42 with Devin CLI

### Fixed

- Fixed Copilot hook export treating unsupported dialects as Copilot; unsupported dialects are now reported by name
- Fixed Codex treating `devin`-dialect hooks as Claude-shaped; they are now dropped or blocked by name
- Fixed Cursor treating compact Bash prefix-colon permissions such as `Bash(rm:*)` as exact; unsafe forms are now dropped or blocked
- Fixed Antigravity MCP imports omitting the enabled state when `disabled` was absent; servers now import as `enabled: true`
- Fixed `verify` treating any same-named skill as a surviving command; that equivalence now applies only to Devin

### Security

- Restricted Devin local MCP overrides so sensitive `env`, `headers` and OAuth keys are omitted and reported without values

## [0.5.1] - 2026-12-04

### Added

- Added a docs site at `https://calghar.github.io/harnessport/`, built with Astro Starlight from `docs/` and deployed by `.github/workflows/docs.yml`
- Added the harnessport logo, wordmark lockups and favicon under `docs/src/assets/brand/`
- Added an overview diagram, `docs/src/assets/diagrams/overview.svg`, with a PNG export shown in the README
- Added official tool logos under `docs/src/assets/logos/`, with their sources recorded in `SOURCES.md`

### Changed

- Changed `README.md` to a short landing page with the logo, badges, overview diagram and support matrix; the detail moved to the docs site
- Changed `npm run docs:matrix` and `npm run docs:check` to cover the docs support-matrix page as well as `README.md`
- Changed the `package.json` `homepage` to the docs site
- Changed `prepublishOnly` to run `npm run build` before `npm run check`

### Fixed

- Fixed the hook docs listing a fail-closed `PreCompact` as `dropped` on Cursor and Antigravity; they now say it is `blocked` and `convert` exits `2`
- Fixed the Cursor hook docs giving "no `Notification` event" as the drop reason; they now give the Third-Party Imports reason `convert` prints
- Fixed the hook docs omitting the Cursor events beyond guardrails and the hooks Copilot and Codex refuse; each page now lists them

## [0.5.0] - 2026-11-29

### Added

- Added the `antigravity` converter for the Antigravity CLI, App and IDE: `convert --from antigravity` and `--to antigravity` read and write rules, agents, skills, commands and MCP servers under `.agents/`
- Added Antigravity hook export through `.agents/hooks.json` with Node wrappers in `.agents/hooks/`, plus a `PostToolUse` formatter hook
- Added a generated `PreToolUse` guard, `.agents/hooks/harnessport-permissions.mjs`, that enforces `deny`, `ask` and `allow` permissions for Antigravity

## [0.4.3] - 2026-11-12

### Fixed

- Fixed Copilot round trips collapsing purpose-named hook files into `hooks.json`; source basenames
  and grouping are now preserved

## [0.4.2] - 2026-11-12

### Changed

- Named generated Cursor hook wrappers after their source hook scripts, with deterministic suffixes
  for collisions

## [0.4.1] - 2026-11-11

### Changed

- Restructured the README into short sections and tables

## [0.4.0] - 2026-11-11

### Added

- Added `--log-model`, which records the Cursor main-agent model once per finished task in `.cursor/harnessport-model.jsonl`

## [0.3.0] - 2026-11-09

### Security

- Reported a guardrail hook (`PreToolUse`, `PermissionRequest`, `UserPromptSubmit`) that a target
  cannot write or enforce as `blocked`, which exits `2`
- Changed the Copilot hooks file to `{version: 1, hooks}` with `matcher` and `timeoutSec`, so
  conversions to Copilot made with 0.2.1 need a re-run
- Carried Claude `onFailure: "block"` as `failClosed`, and blocked a `failClosed` guardrail on
  targets that cannot fail closed

### Added

- Exported the Claude events `SessionStart`, `SessionEnd`, `Stop`, `SubagentStart`, `SubagentStop`, `PreCompact`, `UserPromptSubmit`, `PostToolUse` and `PostToolUseFailure` as wrapped Cursor hooks
- Mapped wrapper output for these events to Cursor's `continue`, `permission`, `additional_context` and `followup_message` contracts
- Reported a `PreCompact` guardrail as `blocked`, because Cursor's `preCompact` cannot block

- Exported hooks to Cursor as `.cursor/hooks.json` through Node wrappers
- Exported shell-free formatters to Cursor as an `afterFileEdit` hook, imported them back, and exported Claude `Bash` deny rules to `.cursor/cli.json`
- Imported generated Cursor hook wrappers back into canonical Claude hooks
- Mapped Cursor `Shell`, `Read`, `Write`, `WebFetch`, and `Mcp` permission tokens at project and user level
- Enforced Claude MCP `ask` permissions through Cursor `beforeMCPExecution` wrappers

### Changed

- Mapped a Claude `Agent` guardrail to Cursor `preToolUse` matcher `Subagent`, and renamed that tool to `Agent` so `tool_input.prompt` reaches the hook
- Compared canonical fields and permission actions during round-trip verification, not only item names
- Wrapped Cursor `Read` guardrails on `beforeReadFile`, with the read range recovered from the content line count
- Limited Cursor `Read` guardrails to reads that passed `preToolUse` first, so Cursor's own whole-file reads for edits are allowed
- Wrapped Cursor `Write`, `Edit` and `MultiEdit` guardrails on `preToolUse` instead of writing nothing
- Changed a matcher that mixes tokens such as `Bash|Read` to write one wrapper per Cursor event
- Changed Cursor Shell guardrails to register on `beforeShellExecution`, so an `ask` decision prompts the user instead of denying
- Changed the Claude formatter hook to read the edited path from stdin through
  `.claude/hooks/harnessport-format.mjs`, and kept importing the earlier `$FILEPATH` form
- Reported `PreToolUse` guardrails on OpenCode as `blocked` and exited `2`, instead of dropping them
  with a warning, because harnessport does not generate the OpenCode plugin that enforces them
- **Breaking:** Copilot project MCP servers are read from `.github/mcp.json`; `.copilot/mcp-config.json` is no longer read
- Allowed a Cursor hook that exits `0` with non-JSON output, and wrote that output to stderr instead of denying the call

### Fixed

- Fixed an import stopping on one file with invalid YAML frontmatter; the file is reported as `blocked` and the rest of the import continues
- Fixed Cursor hook-only and permission-only configuration detection
- Removed stale generated Cursor wrappers during forced conversion without removing foreign hooks
- Stopped counting safety backup files as conversion loss
- Reported unsupported Cursor agent, command, MCP enabled-state, and subagent-event fields as lossy
- Fixed the Cursor wrapper command for a home-directory target to use a quoted absolute path, so global hooks run from any project
- OpenCode `WebSearch` permissions were dropped or blocked; they are now written as the `websearch` key
- Copilot reasons said `preToolUse` hooks cannot block and the CLI has no permission-request event; both reasons are corrected
- Codex hook `timeout` was dropped on export; it is now carried, and unverified Codex claims are marked in the reason text

### Removed

- The Windsurf target. `--to windsurf` and `--from windsurf` now exit `1` with an unknown-harness
  error, and `list` and `detect` no longer name it. Existing `.windsurf/` files are not touched.

## [0.2.1] - 2026-07-26

### Fixed

- The reason given for a permission dropped on the way to OpenCode said OpenCode "has no
  project-level permission config". It has one; it has no `websearch` key. The report now names
  the missing key. Statuses and exit codes were correct throughout — only the explanation was
  wrong.

## [0.2.0] - 2026-07-26

### Changed

- Cursor Shell guardrails register on `beforeShellExecution` so an `ask` decision prompts the user instead of denying

### Security

- A permission `deny` or `ask` rule is never converted into an `allow` rule. Permission entries
  carry their action, and a target that cannot express it refuses the entry rather than emitting a
  weakened form. **Re-run any conversion of a config containing deny or ask rules made with
  0.1.x** — those rules were written into the target's allow list.
- Permission tool names convert in a form the target matches. OpenCode's config keys are lowercase,
  and importing them verbatim wrote `bash(git push *)` into `.claude/settings.local.json`, where
  Claude Code matches `Bash`. **An `ask` or `deny` rule converted from OpenCode never fired, so the
  command ran unprompted.** Re-run those conversions; the existing file is refused as a conflict,
  so use `--force`, which keeps a `.bak`.
- Converting no longer overwrites existing files. A target file that exists with different content
  is refused and reported, and the run exits `2`. **Conversions run with 0.1.x into a directory
  that already held configuration destroyed those files, unrecoverably.** Use `--force` to
  overwrite deliberately, which saves the previous content to `<path>.bak` first.
- Claude permissions are read from both `.claude/settings.json` and `.claude/settings.local.json`,
  and from the `allow`, `ask`, and `deny` keys. Only the local file's `allow` list was read before,
  so every deny rule was discarded on export.
- A `WebSearch` permission bound for OpenCode is reported `dropped`, or `blocked` for `ask` and
  `deny`. OpenCode has no `websearch` permission key, so the entry was filtered out of the emitted
  config while the run reported it converted. A `WebSearch` deny now exits `2`.
- Frontmatter parsing no longer depends on `js-yaml` 3.x, which is affected by a
  quadratic-complexity denial of service via YAML merge keys
  ([GHSA-h67p-54hq-rp68](https://github.com/advisories/GHSA-h67p-54hq-rp68),
  [GHSA-52cp-r559-cp3m](https://github.com/advisories/GHSA-52cp-r559-cp3m)). The parser reads
  frontmatter from files in the repository being converted, so this was reachable from untrusted
  input. The runtime dependency audit is clean.

### Added

- Per-item fidelity reporting. Every rule, agent, skill, command, MCP server, permission, hook, and
  formatter is classified `exact`, `lossy`, `dropped`, or `blocked`, with a reason.
- `convert --json` writes the fidelity report to stdout as JSON; human-readable output moves to
  stderr so stdout stays parseable.
- `convert` exits `2` when any item is `blocked`. It exits `0` for `lossy` and `dropped` items,
  which are ordinary. Existing exit `1` conditions are unchanged.
- `convert --force` overwrites conflicting files, keeping a `.bak` copy of each.
- `harnessport verify <dir> --from X --to Y` round-trips a directory through a tool pair and
  reports what did not survive, separating loss the conversion accounted for from loss it did not.
  Exits `2` only on unaccounted loss. It converts into a temporary directory and never writes into
  the directory it inspects.
- `harnessport check <dir>` imports every harness configured in a directory and reports where they
  disagree, naming which harness has each item and which does not. Exits `2` on divergence, `0`
  when they agree or when only one harness is present. Read-only, for pre-commit and CI.
- `--json` on both new commands, matching `convert`: machine-readable on stdout, human-readable on
  stderr.
- File-scoped rules survive conversion. Claude Code's `.claude/rules/*.md` with `paths:`
  frontmatter maps to and from Cursor's `globs:` and Copilot's `applyTo:`, so
  `cursor → claude → cursor` returns the original scoping. Scoped rules were previously merged into
  one always-on `CLAUDE.md` with their globs discarded; re-run those conversions to recover it.
- The Claude importer reads `./CLAUDE.md`, `./.claude/CLAUDE.md`, `./CLAUDE.local.md`, and
  `.claude/rules/**/*.md`. It read only `.claude/CLAUDE.md` before, so a repository using the root
  `CLAUDE.md` convention reported "no claude configuration found" and exited `1`.
- Detection recognises a repository whose only Claude configuration is `.claude/skills/`,
  `.claude/agents/`, `.claude/commands/`, or `.claude/rules/`.
- Each converter declares a `capabilities` record — `full`, `user-level`, or `none` per feature —
  and `harnessport list` and the README support matrix both render from it.
- `npm run docs:matrix` regenerates the README matrix; `npm run docs:check` fails on drift and runs
  as part of `npm run check`.
- All 30 ordered conversion paths are tested against real files, with a source fixture per harness.
- CI workflow running `npm run check` and `npm run build` on push and pull request across Node 18,
  20, and 22.
- This changelog.

### Changed

- **Breaking:** `ExportResult.warnings` and `HarnessConfig.warnings` are replaced by
  `items: FidelityItem[]`. Scripts parsing the `⚠` lines should use `--json`.
- **Breaking:** `PermissionEntry` carries a required `action` field.
- **Breaking:** `Converter.export` takes `options?: { dryRun?, force? }` in place of
  `dryRun?: boolean`.
- **Breaking:** `Converter` carries required `capabilities` and `label` fields.
- `harnessport list` sizes columns to their contents, and its legend names three states rather than
  lumping "partial" and "user-level" together. It remains human-readable output; `convert --json`
  is the surface for scripts.
- Frontmatter parsing and serialization use `yaml` instead of `gray-matter`. Emitted YAML is quoted
  only where the specification requires it; all values parse back unchanged.

### Fixed

- `harnessport list` reported Cursor agents, skills, and commands, and Copilot agents, skills,
  commands, MCP servers, and hooks, as unavailable. All eight are implemented and now read `✓`.
- The support matrix marked a feature `partial` where harnessport converts nothing at all. Windsurf
  MCP servers and Codex agents read `user-level`, naming the reason: they live outside the
  repository, in a file that is not read. Codex permissions read `-`, since its `approval_policy`
  and `sandbox_mode` are a sandbox mode rather than a tool-and-pattern permission list.
- Two inputs whose names differ only by case or separator (`Testing` and `testing`, `code review`
  and `code-review`) no longer collapse onto one output file, silently discarding the first. The
  same applied to Copilot rules with no source filename, which all collided onto
  `rule.instructions.md`.
- Formatter names derive from the command actually being run. `black`, `isort`, `autopep8`, and
  `yapf` all emitted the key `ruff`, so a project using two of them lost one, and the surviving
  entry named a tool its command did not invoke.
- A malformed or unreadable config file is reported as `blocked` rather than being
  indistinguishable from an absent one. A syntax error in `.mcp.json` previously printed
  `MCP Servers: 0` and exited `0`.
- The Windsurf and Codex exporters reported that agent instructions had been "merged into rules"
  and "merged into AGENTS.md". Neither wrote agent content anywhere. They report agents as
  `dropped`, naming each one.
- A hook exported to OpenCode is reported `dropped` rather than `lossy`. Nothing is written for it,
  and `lossy` claimed the content had reached the target with a detail removed.
- A formatter exported to Claude Code is reported `lossy` when its glob cannot survive. Claude Code
  runs a formatter as a `PostToolUse` hook, whose matcher selects tool names rather than file
  paths, so the glob is re-derived from the command: `*.ts` with an unrecognised command became
  `*`, running the formatter over every file in the repository.
- The Claude exporter reported no loss at all. It reports rule scoping dropped when rules are
  merged into a single `CLAUDE.md`, and per-agent fields Claude Code cannot express.
- `--version` reports the packaged version instead of a hardcoded `0.1.0`.
- Test files are type-checked. `tsconfig.json` excluded `tests`, which hid a call passing the
  pre-0.2.0 boolean third argument to `Converter.export`.

### Removed

- `zod` dependency. The schema was only ever used to infer types, never to validate at runtime; it
  is now plain TypeScript.
- `gray-matter` dependency. Runtime dependencies are `commander` and `yaml`.

## [0.1.2] - 2026-04-29

### Added

- Initial release. Converts rules, agents, skills, commands, MCP servers, permissions, hooks, and
  formatters between Claude Code, OpenCode, Cursor, Windsurf, GitHub Copilot, and Codex CLI.
- `convert`, `detect`, and `list` commands, with `--dry-run` on `convert`.

[Unreleased]: https://github.com/calghar/harnessport/compare/v0.6.0...HEAD
[0.6.0]: https://github.com/calghar/harnessport/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/calghar/harnessport/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/calghar/harnessport/compare/v0.4.3...v0.5.0
[0.4.3]: https://github.com/calghar/harnessport/compare/v0.4.2...v0.4.3
[0.4.2]: https://github.com/calghar/harnessport/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/calghar/harnessport/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/calghar/harnessport/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/calghar/harnessport/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/calghar/harnessport/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/calghar/harnessport/compare/v0.1.2...v0.2.0
[0.1.2]: https://github.com/calghar/harnessport/releases/tag/v0.1.2
