## Why

Google's Antigravity CLI (`agy`) replaced Gemini CLI on 2026-05-19. Its project config lives in `.agents/` and differs from every harness harnessport supports, so no conversion path reaches it.

This proposal describes harnessport at `764287f` (v0.4.3) on branch `feat/antigravity-cli`, read on 2026-11-29. Antigravity facts come from five research reports (official docs, blogs, Reddit and Hacker News, GitHub issues and source, hook payload contract) gathered the same day. Each claim carries a confidence label in `design.md`.

## What Changes

- **ADDED** converter `antigravity` (label `Antigravity CLI`), accepted by `--from` and `--to`, listed by `list`, detected by `detect` and `check`.
- **ADDED** import and export of rules, skills, commands (as skills), agents, MCP servers, hooks, formatters and permissions.
- **ADDED** Node wrappers in `.agents/hooks/` that translate Antigravity hook payloads to the Claude contract and back, and a permission guard wrapper that enforces `deny` and `ask` rules.
- **MODIFIED** target set from five to six harnesses; conversion paths from 20 to 30.
- No existing export changes. No change is **BREAKING**.

## Non-goals

- Writing `~/.gemini/antigravity-cli/settings.json`, the native permission file. It is user-level.
- Plugins (`.agents/plugins.json`, `plugin.json`) and `.antigravityignore`.
- Rule manifests (`rules.json`, `skills.json`, `agents.json`). A rule or skill reachable only through a manifest is not imported.
- A separate IDE target. The IDE shares `.agents/`.

## Capabilities

### New Capabilities

- `antigravity-target`: detection, file layout, per-feature mapping, hook wrapper contract, permission guard and fidelity reporting for Antigravity.

### Modified Capabilities

None in `openspec/specs/`. The target-set requirement lives only in `features/target-set.feature`, whose source spec is absent in this checkout. That feature is edited in place (five becomes six).

## Blast radius

Measured with grep and Read on 2026-11-29. The LSP and graph tools were not run.

| Surface | Measured | Effect |
|---|---|---|
| `src/matrix.ts` | `ALL_CONVERTERS` array, 5 entries | one import, one entry |
| `src/converters/` | 5 converters, each exports one `Converter` | two new files, `antigravity.ts` and `antigravity-hooks.ts` |
| `src/converters/formatter-runner.ts` | `formatRunnerSource(fileField)`, 1 caller (`cursor.ts:714`) | path expression becomes a parameter that Cursor keeps passing unchanged |
| `src/utils.ts`, `src/converters/types.ts` | comments reading "four of the six targets" | restated |
| `tests/` | `matrix`, `verify-check`, `fidelity`, `capabilities` hold per-harness maps; `PAIRS` length 20 | one entry each; 20 becomes 30 |
| `tests/fixtures/` | 7 fixture dirs | one new, `antigravity-project` |
| `features/` and `package.json` `bdd` | 9 feature files in `bdd`; 3 features count targets | one new feature, three edited |
| `README.md`, `package.json`, `CHANGELOG.md`, `src/index.ts` | target lists, "20 conversion paths", matrix | edited |

About 15 files change. The 10-file threshold is exceeded and surfaced to the user in the plan that preceded this change.

Do-not-touch boundaries:
- `WRAPPER_TEMPLATE` and Cursor wrapper bytes in `cursor.ts`.
- Output of every existing converter for every existing fixture.

## Impact

- New on-disk outputs when exporting to `antigravity`: `AGENTS.md`, `.agents/rules/*.md`, `.agents/skills/*/SKILL.md`, `.agents/agents/*.md`, `.agents/mcp_config.json`, `.agents/hooks.json`, `.agents/hooks/*.mjs`.
- No new dependency. Wrappers use `node:` built-ins only and need `node` on `PATH`.
- Hooks do not fire under some `agy` auth modes (CLI issue #893). A permission guard that does not fire enforces nothing; every report says so.

## Process notes

- `openspec/schemas/` is absent in this checkout, so the change uses the default `spec-driven` schema.
- The grill-me gate ran as a conversation: the user decided that hooks get full wrapper support and that commands convert to skills.

## Requirements-analysis findings

Stage 1 on `specs/antigravity-target/spec.md`:

| Req | Status | Finding |
|---|---|---|
| Registration | KEPT | |
| Rules | REFINED | "scoped" was undefined; it now means a rule with `globs` or `description` |
| Skills and commands | REFINED | collision between a skill and a command of one name was undefined; the later one gets a numeric suffix and is reported `lossy` |
| Agents | REFINED | "agent fields" did not say which are dropped; `model` and `tools` are named |
| MCP | KEPT | |
| Hooks | REFINED | "translated" was untestable; the spec now names payload fields and output fields |
| Permission guard | ADDED | completeness gap: `allow`, `ask` and `deny` each needed a defined output |
| Unfired hooks | ADDED | absolute-claim gate: no requirement may say a rule is enforced without the caveat |
| Round trip | ADDED | `verify` must account for every loss on all 30 paths |

Stage 2:
- No conflict between requirements.
- GAP-1: Claude and Codex both write root `AGENTS.md`. Identical content is a no-op under `writeIfNotDry`; different content is `blocked`. Accepted, no new requirement.
- Boundary scenario, ACCEPTED: a Cursor source with `globs` and no `alwaysApply` exports to `trigger: glob`.
- Boundary scenario, ACCEPTED: a hook command containing a space and quotes survives the wrapper unchanged.
- Boundary scenario, REJECTED then fixed: a `PreToolUse` hook printing nothing must not emit `{}`, which `agy` reads as deny.

## Open questions

Each question has a default, marked, so implementation is not blocked. All defaults taken.

Q1. `UserPromptSubmit` guardrail.
- A) Keep (default): export through `PreInvocation`, reported `lossy` with enforcement UNVERIFIED until a live run shows a block; report `blocked` if the live run shows it does not block.
- B) Change to: always `blocked`.

Q2. Claude `ask` output.
- A) Keep (default): `force_ask`.
- B) Change to: `ask`.

Q3. Allow rules.
- A) Keep (default): emitted as `permissionOverrides` grants, `lossy` with the headless semantics UNVERIFIED.
- B) Change to: `dropped`.
