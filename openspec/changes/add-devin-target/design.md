## Context

Harnessport converts project configuration through the canonical schema in `src/schema.ts`. Each target implements `Converter` and is registered in `ALL_CONVERTERS` in `src/matrix.ts`. Shared frontmatter, JSON, write-safety and fidelity helpers live in `src/utils.ts`.

The closest implementation precedents are:

- `src/converters/antigravity.ts` and `antigravity-hooks.ts` for a Devin-like `.agents` layout and generated hook wrappers.
- `src/converters/cursor.ts` for permission translation, JSON merging and wrapper execution tests.
- `src/converters/claude.ts` for hooks in settings files, commands, agents and formatter runner integration.

Devin CLI 3000.17.20 stores project configuration primarily in `.devin/`. Local verification established the behavior that shapes this design: project `.cognition` MCP config is a legacy fallback only when `.devin/` is absent; `.cognition` skills and agents load alongside `.devin`; `.cognition` rules do not load; project `read_config_from` keys win over the same keys in project-local config, while local config fills keys the project file does not set. Hook behavior is taken from the bundled v3000.17.20 documentation.

## Goals / Non-Goals

**Goals:**

- Register `devin` as the seventh target with import and export for all eight canonical features.
- Preserve existing files and unrelated keys in generated Devin JSON files.
- Represent Devin-specific loss explicitly through the existing fidelity report.
- Keep every non-Devin converter byte-compatible with existing fixture output.
- Verify all 42 ordered conversion pairs.

**Non-Goals:**

- User-level export destinations, Devin Cloud plugins, enterprise/team settings, cloud-only hooks, and model-backed validation.
- Importing user-level files into project conversion.
- A canonical schema redesign for provider-qualified skill names, SSE MCP servers, or manual rule activation.

## Decisions

### D1. Split the converter by feature risk

Create five modules:

- `src/converters/devin.ts` — converter registration, detection, rules, skills, commands and agents.
- `src/converters/devin-mcp.ts` — native and compatibility MCP import, precedence, export and secret filtering.
- `src/converters/devin-permissions.ts` — permission parsing, combination and rendering.
- `src/converters/devin-hooks.ts` — hook dialects, events, wrappers, imports and formatters.
- `src/converters/devin-compat.ts` — `read_config_from` and provider readers.

Rationale: MCP, permissions and hooks each have independent grammars and dense test matrices. Keeping them in one file would reproduce the oversized-converter failure mode. This follows the existing `antigravity.ts` / `antigravity-hooks.ts` split without creating a shared abstraction layer.

Alternative considered: one `devin.ts` plus `devin-hooks.ts`. Rejected because the permission and MCP precedence logic are large enough to test and review independently.

### D2. Make the schema change only one word

Widen `Hook.dialect` to include `"devin"` in `src/schema.ts`. Do not add Devin-specific canonical fields. Rule activation uses the existing `alwaysApply`/`globs`/`description` triple; unrepresentable detail is reported through `FidelityItem`.

Alternative considered: canonical fields for manual rules, provider-qualified skills and SSE. Rejected because the schema is deliberately small and these are target-specific fidelity losses, not cross-harness concepts.

### D3. Reuse write-safety and frontmatter utilities unchanged

All file writes go through the write-safety helpers in `utils.ts`. JSON exports read the existing file, merge only owned keys in memory, and write once through a new ownership-aware JSON helper there. That helper respects dry-run, refuses invalid or non-object existing JSON, verifies that every top-level key outside the owned set is unchanged, and permits replacement only of the owned keys; it does not treat an expected merged object as a whole-file conflict. Existing hand-written hook entries and unrelated config keys remain untouched. Read errors continue through `takeReadProblems`.

Promote the recursive markdown listing helper from `claude.ts` to `utils.ts` rather than changing flat `listMdFiles` semantics. Devin rules, Cursor rules and Windsurf rules need recursive discovery; skill discovery remains direct-child-only.

### D4. Use deterministic native-layout precedence

Native skill and agent locations merge in the order `.devin`, `.cognition`, then `.agents`. Hidden duplicates are reported `dropped`. Flat agent files win over same-named directory agents inside one location because the flat layout is the first documented layout; the hidden directory agent is reported `dropped`.

Rule export writes every canonical rule as one file under `.devin/rules/`, including activation-less rules as `trigger: manual`. It never writes root `AGENTS.md`. Rule import reads `.devin/global_rules.md` plus recursive `.devin/rules/**/*.md`; `.cognition` rules are never read.

### D5. Implement compatibility import as a data-driven provider table

`devin-compat.ts` owns a table keyed by `read_config_from` provider. Each row names the project files Devin reads for rules, skills, MCP and hooks. Provider readers use shared parsing utilities but do not call other converters wholesale, because those converters read larger surfaces than Devin does.

Configuration resolution is per key: `.devin/config.json` wins when it sets a key; `.devin/config.local.json` only fills absent keys. The same rule applies to legacy `.cognition` config when no `.devin/` directory exists. This matches measured CLI behavior even where the bundled precedence prose suggests otherwise. Skills that Devin loads with duplicate effective names across any native or compatibility locations all import and are reported `lossy`; only same-named skills hidden inside the native `.devin` > `.cognition` > `.agents` chain are dropped.

### D6. Keep MCP precedence as two separate mechanisms

Native MCP sources are first resolved in Devin's effective order:

1. `.devin/config.local.json`
2. `.devin/mcp_config.local.json`
3. `.devin/config.json`
4. `.devin/mcp_config.json`

A local server replaces a same-named project server as a whole. Legacy `.cognition` files occupy these positions only when `.devin/` is absent. The merged native result then enters the cross-provider first-definition-wins ordering before Claude, Cursor, OpenCode and Zed sources. A canonical value already containing literal `${env:VAR}` is written unchanged and reported `lossy` because Devin has no escaping for that literal.

Do not conflate these mechanisms. Native ordering models Devin's startup migration; cross-provider ordering models which project file Devin reads first.

### D7. Filter secrets at the read boundary

A single case-insensitive predicate matches `token`, `secret`, `password`, `api_key`, `apikey` and `authorization` in object keys and OAuth field names. It applies only while parsing `.devin/*.local.json`, `.cognition/*.local.json` and `.claude/settings.local.json`. Sensitive entries are removed before merging; sibling non-sensitive fields remain. The fidelity reason names the key and never includes the value.

Project files import as written because they are shared configuration.

### D8. Treat permissions as a grammar, not string concatenation

`devin-permissions.ts` implements one parser and one renderer. Import normalizes before precedence comparisons, including `Write(glob)` expansion into canonical `Edit` and `Write` entries and exact `**` normalization to `*`. Project-local rules shadow identical normalized project rules. Within one file, stricter actions shadow weaker ones (`deny` over `ask`/`allow`, `ask` over `allow`).

Export combines matching same-action `Edit(glob)` and `Write(glob)` entries before singleton handling. A write-all pair or singleton canonical `Write(*)` becomes `Write(**)` because Devin's single star does not cross directories. Unsafe allows are dropped; unsafe deny/ask entries are broadened only where the spec permits or blocked when no safe rendering exists.

Only documented Devin permission forms are emitted. Bare `write` and `web_search` are not emitted because the v3000.17.20 permission reference lists only `read`, `edit`, `grep`, `glob` and `exec` as tool-based permission names.

### D9. Generate wrappers with embedded metadata

Claude-dialect hooks exported to Devin run through generated `.devin/hooks/*.mjs` wrappers. Each wrapper embeds metadata for the source command, event, matcher, args, timeout and failClosed flag, following the recognition pattern in `antigravity-hooks.ts`. The wrapper:

- reads Devin JSON on stdin;
- enforces the original matcher after translating the tool name;
- invokes the source command with Claude-shaped JSON;
- sets `CLAUDE_PROJECT_DIR` and runs in the project directory;
- maps deny/exit 2 to Devin `decision: "block"` and allow to `decision: "approve"`;
- prints nothing for `ask` or no opinion;
- passes `additionalContext` and `updatedInput` through;
- always exits 0.

The child process receives the source timeout. For a timed fail-closed hook, the outer Devin entry timeout is one second longer so Devin does not kill the wrapper before it prints `block`. Wrapper round-trip import reads the embedded metadata, not the generated implementation.

A Devin-dialect hook writes directly when it has no args and no failClosed requirement; otherwise it receives a pass-through wrapper using the same metadata mechanism. Copilot-dialect hooks use the shared `hookStatus` rule: ordinary events are dropped and guardrail events are blocked.

### D10. Keep formatter behavior on the existing runner

Formatters reuse `formatRunnerSource`, `writableFormatters`, `parseRunnerCommand` and `FORMAT_RUNNER_MARKER` unchanged. Devin export writes a `PostToolUse` command whose matcher covers `edit`, `write` and `apply_patch`; the runner reads `tool_input.file_path`. This avoids changing bytes emitted for existing targets.

### D11. Update other dialect consumers minimally

Add explicit `devin` dialect rejection where exporters currently accept only Claude or Copilot dialects, especially `copilot.ts`. Do not refactor their hook pipelines. Existing fixtures are expected not to change because no current fixture carries a `devin` dialect.

### D12. Test at three layers

1. Vitest units per module, including execution of generated wrappers against fixed stdin payloads.
2. Generated cucumber features from the OpenSpec scenarios plus step definitions.
3. Matrix and regression tests: capabilities, verification over 42 ordered pairs, and unchanged non-Devin fixture output.

## Risks / Trade-offs

- Hook runtime behavior is documented but cannot be fully observed without a model-backed session → keep wrapper output limited to documented fields and cover the translation contract with executed unit tests.
- The documented permission reference and binary tool-name evidence disagree on bare `write`/`web_search` → emit only documented forms; unrepresentable rules are dropped or blocked rather than relying on undocumented syntax.
- Flat-versus-directory agent collision order is not documented → choose deterministic flat-file precedence and report the hidden definition as dropped.
- MCP precedence spans ten files → implement it as data tables with one test per precedence position.
- JSON merging can reorder existing keys → merge only owned keys and accept formatting normalization; never overwrite or delete hand-written entries.
- `.agents/` is shared with Antigravity → `detect` may report both harnesses; this is intentional because detection already returns every matching harness.

## Migration Plan

No user migration is required. The change adds a target and does not alter existing conversion invocations. Rollback is removal of the converter registration and new modules; existing non-Devin behavior is pinned by regression tests.

## Open Questions

None blocking implementation. `.cognition` hook fallback, permission enforcement internals and live hook firing remain unverifiable without a model-backed session; the design follows the bundled documentation and does not import undocumented `.cognition` hook files.
