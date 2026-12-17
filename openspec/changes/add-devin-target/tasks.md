## 1. Schema and shared utilities

- [x] 1.1 Widen `Hook.dialect` in `src/schema.ts` to include `"devin"` and update stale harness-count comments
- [x] 1.2 Move the recursive Markdown file listing helper from `claude.ts` into `src/utils.ts` without changing flat `listMdFiles` behavior
- [x] 1.3 Add any shared JSON merge helper needed for preserving unrelated keys in existing Devin JSON files

## 2. Converter skeleton and registration

- [x] 2.1 Create `src/converters/devin.ts` with the `Converter` object, capabilities, `permissionActions: ALL_ACTIONS`, detection, and feature wiring
- [x] 2.2 Register `devinConverter` in `ALL_CONVERTERS` in `src/matrix.ts`
- [x] 2.3 Update converter registry tests and hard-coded pair counts for seven harnesses and 42 ordered pairs

## 3. Rules, skills, commands, and agents

- [x] 3.1 Implement rules export to `.devin/rules/<name>.md` with activation precedence, `trigger: manual` for ordinary rules, loss reporting, and no root `AGENTS.md`
- [x] 3.2 Implement native rules import from `.devin/global_rules.md` and recursive `.devin/rules/**/*.md`, excluding `.cognition` rules
- [x] 3.3 Implement skills and commands export/import across `.devin`, `.cognition`, and `.agents`, including tool translation, numeric suffixes, duplicate reporting, and nested-skill exclusion
- [x] 3.4 Implement agents export/import for flat and directory layouts, precedence and collision handling, tool translation, built-in-name reporting, and unsupported-field loss reporting

## 4. Native and compatibility MCP

- [x] 4.1 Create `src/converters/devin-mcp.ts` and implement export to `.devin/mcp_config.json` with `transport`, `disabled`, `${env:VAR}` translation, and literal-`${env:VAR}` loss reporting
- [x] 4.2 Implement native MCP import with the four-file effective order, legacy config-key migration precedence, whole-server local replacement, SSE drops, and unknown-field loss reporting
- [x] 4.3 Implement compatibility MCP readers for `.mcp.json`, `.cursor/mcp.json`, Claude settings, `opencode.json`, and `.zed/settings.json`
- [x] 4.4 Implement cross-source first-definition-wins precedence with provider keys disabled sources removed and shadowed servers reported lossy
- [x] 4.5 Implement local-file secret filtering that omits sensitive fields, preserves safe sibling fields, and names keys but never values in reasons

## 5. Permissions

- [x] 5.1 Create `src/converters/devin-permissions.ts` and implement the import grammar for bare tools, `Exec`, `Read`, `Write`, `Fetch`, `mcp__*`, Write-pair expansion, and `**` normalization
- [x] 5.2 Implement project/project-local precedence with normalized shadow detection and loss reporting
- [x] 5.3 Implement safe export rendering, including Bash broadening, unsafe allow drops, blocked unmappable deny/ask rules, and documented forms only
- [x] 5.4 Implement scoped write pair combination, singleton Write/Edit handling, and safe `Write(*)` normalization to `Write(**)`
- [x] 5.5 Write permissions into `.devin/config.json` while preserving unrelated keys and reporting legacy `mcpServers` coexistence

## 6. Hooks and formatters

- [x] 6.1 Create `src/converters/devin-hooks.ts` with event maps, tool translation tables, hook JSON merging, and generated-wrapper filename allocation
- [x] 6.2 Implement Devin-dialect direct export and pass-through wrappers for hooks with `args` or `failClosed`
- [x] 6.3 Implement Claude-dialect translation wrappers with embedded metadata, exact translated matcher calculation, stdin/stdout payload translation, decision mapping, silence behavior, timeout handling, and exit-0 behavior
- [x] 6.4 Implement hook import, including wrapper metadata round trips, native dialect import, matcher-list alternation, dedupe, prompt-type drops, and enabled Claude-settings hooks
- [x] 6.5 Implement formatter export/import through the existing formatter runner using `tool_input.file_path` and the `edit|write|apply_patch` matcher
- [x] 6.6 Update Copilot and any other dialect-sensitive exporters to report dialect `devin` by name rather than treating it as Claude or Copilot

## 7. Compatibility providers

- [x] 7.1 Create `src/converters/devin-compat.ts` with per-key config resolution, `.cognition` fallback, and provider-enabled checks
- [x] 7.2 Implement agents-standard, Cursor, Windsurf, Claude, Copilot, Codex, and Kiro rules/skills readers with the spec exclusion list
- [x] 7.3 Implement compatibility hook readers and wire provider gating into MCP, rules, skills, and hooks import
- [x] 7.4 Implement duplicate-skill reporting across any loaded native or compatibility locations without provider-qualified canonical names

## 8. BDD step definitions

- [x] 8.1 Implement `features/step_definitions` support for importing Devin fixtures, exporting canonical inputs, executing wrappers, and reading JSON/frontmatter results
- [x] 8.2 Cover all generated `features/devin-target.feature` scenarios without weakening negative assertions
- [x] 8.3 Update `features/target-set.feature`, `features/conversion-matrix.feature`, and hard-coded feature prose for seven harnesses and 42 pairs
- [x] 8.4 Keep `config/scenario-name-baseline.txt` limited to pre-existing legacy titles and regenerate features with `openspec-bdd.py generate --all-changes`

## 9. Unit tests and fixtures

- [x] 9.1 Create `tests/fixtures/devin-project` covering rules, skills, agents, MCP, permissions, hooks, and formatters
- [x] 9.2 Write vitest units for rules, skills/commands/agents, MCP precedence and secrets, permissions grammar and export safety
- [x] 9.3 Write vitest units executing generated hook wrappers against fixed stdin payloads, including deny, silence, context passthrough, failure, and timeout cases
- [x] 9.4 Update capabilities, matrix, verify, and regression tests for seven harnesses and 42 pairs
- [x] 9.5 Confirm existing non-Devin fixture byte-identity tests pass unchanged

## 10. Documentation, diagram, logo, and changelog

- [x] 10.1 Update hand-written README and docs-site prose for Devin CLI and the seventh harness
- [x] 10.2 Add the official Devin logo and provenance row, update the overview SVG, and re-export the overview PNG
- [x] 10.3 Add or update hook/file-location/reference documentation for Devin behavior
- [x] 10.4 Regenerate generator-owned matrices with `npm run docs:matrix` only after converter registration
- [x] 10.5 Update the round-trip count and add the `CHANGELOG.md` `[Unreleased]` entry in the implementation commit

## 11. Verification

- [x] 11.1 Run the generated Devin cucumber feature until all scenarios pass
- [x] 11.2 Run `verify` across all 42 ordered pairs with no unaccounted loss
- [x] 11.3 Run the full `npm run check` gate through a gate runner and verify the gate log
- [x] 11.4 Run `openspec validate add-devin-target` and confirm all tasks are complete
- [x] 11.5 Audit propagation to comments, docs, fixtures, tests, feature files, and changelog before completion
