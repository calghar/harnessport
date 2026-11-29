## 1. BDD barrier

- [x] 1.1 Generate `features/antigravity-target.feature` with `openspec-bdd.py generate --change add-antigravity-target`, restore every other deleted feature from HEAD, add the new feature to the `bdd` script, run `npm run bdd`, and record the red counts here.
  Red: 156 scenarios, 43 undefined, 113 passed. Green: 156 passed (43 in `antigravity-target.feature`).

## 2. Wiring

- [x] 2.1 Register `antigravityConverter` in `src/matrix.ts`; add `antigravity` to the fixture and target maps in `tests/matrix.test.ts`, `tests/verify-check.test.ts`, `tests/fidelity.test.ts` and `tests/capabilities.test.ts`; `PAIRS` length becomes 30.
- [x] 2.2 Create `tests/fixtures/antigravity-project` holding one of each feature.

## 3. Core converter

- [x] 3.1 `src/converters/antigravity.ts`: detect, rules, skills, commands, agents, MCP (design 2 to 5).
- [x] 3.2 `tests/antigravity-core.test.ts` covering every scenario in the rules, skills, agents and MCP requirements.

## 4. Hooks, formatters, permissions

- [x] 4.1 `src/converters/antigravity-hooks.ts` with the interface in design 1 (design 6 to 11).
- [x] 4.2 Parametrise `formatRunnerSource`; `tests/` asserts Cursor runner bytes are unchanged.
- [x] 4.3 `tests/antigravity-hooks.test.ts` running the generated wrappers with `node` against payloads from the spec scenarios.

## 5. Features

- [x] 5.1 Step definitions for `antigravity-target.feature` under `features/step_definitions/`.
- [x] 5.2 Edit `features/target-set.feature`, `features/conversion-matrix.feature` and `features/capability-declaration.feature` (five becomes six, 20 becomes 30).

## 6. Live check

- [ ] 6.1 With consent, install `agy`; verify hooks.json and mcp_config.json load, a guard denies, both file-tool spellings fire, `PreInvocation` blocks. Record results in design.md under Risks.
  Done on `agy` 1.5.19 (design.md Risks). Not measured: `view_file`, `write_*`, `edit_*` names, `ask`/`allow` outputs, `serverUrl` servers, other auth modes.

## 7. Docs

- [x] 7.1 `README.md`, `package.json`, `src/index.ts`, stale comments, `CHANGELOG.md` (`[Unreleased]`). Run `npm run docs:matrix` and `npm run docs:check`.

## 8. Gate

- [x] 8.1 `npm run check` green; `openspec validate --all --strict` exits 0.
