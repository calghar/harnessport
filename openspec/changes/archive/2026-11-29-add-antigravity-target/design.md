## Context

Antigravity CLI (`agy`, 1.5.x) reads `.agents/` (legacy `.agent/`). The CLI, App and IDE share it. Facts below carry a confidence label: **D** official docs, **M** measured live by a third party with the `agy` version, **I** inferred, **U** unverified.

## Decisions

### 1. Two files, one interface

`src/converters/antigravity.ts` owns detection, rules, skills, commands, agents, MCP and the `Converter` object. `src/converters/antigravity-hooks.ts` owns hooks, formatters and permissions, because all three are written through `.agents/hooks.json`. The interface is fixed here:

```ts
export function exportAntigravityHooks(rootDir: string, config: HarnessConfig, ctx: WriteContext): { files: string[]; items: FidelityItem[] };
export function importAntigravityHooks(rootDir: string): { hooks: Hook[]; formatters: Formatter[]; permissions: PermissionEntry[]; items: FidelityItem[] };
```

`exportAntigravityHooks` writes `.agents/hooks.json` once, with every named hook, and every wrapper under `.agents/hooks/`. It reports every `config.hooks`, `config.formatters` and `config.permissions` entry. `antigravity.ts` calls it and reports none of those three kinds itself.

### 2. Detection and paths

- `detect`: `.agents/` or `.agent/` is a directory [D]. Both are shared with other tools; that is accepted.
- Import reads `AGENTS.md`, `GEMINI.md`, `.agents/AGENTS.md`, `.agents/GEMINI.md`, `.agents/rules/*.md`, `.agent/rules/*.md`, `.agents/skills`, `.agent/skills`, `.agents/workflows/*.md`, `.agents/agents/*.md` and `.agents/agents/<name>/agent.md`, `.agents/mcp_config.json` [D].
- Export writes only `.agents/` (plural) and `AGENTS.md` [D].
- Content-identical `AGENTS.md` and `GEMINI.md` import once [M, agy 1.4.x: both load]. Different content imports as two rules.

### 3. Rules

- Always-on: `alwaysApply` true, or neither `globs` nor `description`. These go to root `AGENTS.md` through `exportRulesToFile`.
- `globs` present: `.agents/rules/<slug>.md`, `trigger: glob`, `globs: "<comma list>"` [D]. Use `uniqueSlugs` on the rule source or a derived name.
- `description` and no `globs`: `trigger: model_decision`, `description` [D].
- Serialise with `serializeFrontmatter` so a description containing a colon is quoted (an unquoted colon fails to load) [D CHANGELOG].
- `trigger` values are snake_case only [D].
- 24,000 bytes per rule file [D CHANGELOG; the older 12,000 figure is U]. Aggregate 20,000 tokens is not reported.
- `manual` imports as an always-on-less rule with a `lossy` item: the CLI cannot `@`-mention [D].

### 4. Commands, skills, agents

- Skills use `importSkillsFromDir` and `exportSkillsToDir`. Commands are appended to the skill list before the export so `uniqueSlugs` sees both. The command export item is `lossy`: "Antigravity has no command directory; written as a skill invoked as `/<name>`; `allowedTools` and `agent` were dropped".
- Agents: frontmatter `name`, `description`, `subagent: true`. Never `model` or `tools`: values are tiers (`inherit|flash|pro`) and Antigravity tool names, and an invalid value skips the file silently [D, M issue #1270]. The skills field is dropped (path semantics U).
- Agent import reads `name`, `description`, body; `model` and `tools` are not imported, and a `lossy` import item says so.

### 5. MCP

Own serialiser, not `exportMcpToJson`: remote servers use `serverUrl`, never `type` [D]. A remote server never carries `command`, `args` or `env` (the CLI refuses it) [M]. `disabled: true` for `enabled: false`. A value with `${` in `env` or `headers` is `lossy`: `agy` sends the literal [M, U for 1.5.x]. Import accepts `serverUrl` and `url`; `httpUrl` and SSE are `dropped` [D].

### 6. Hook file shape [D, M agy 1.5.5]

```json
{
  "harnessport-guard": {
    "PreToolUse": [{ "matcher": "run_command", "hooks": [{ "type": "command", "command": "node hooks/harnessport-guard.mjs", "timeout": 10 }] }]
  },
  "harnessport-done": { "Stop": [{ "type": "command", "command": "node hooks/harnessport-done.mjs" }] }
}
```

- Named hook key: `harnessport-<slug>` from the source command basename (`hookCommandBasename` logic in `cursor.ts`), with numeric suffix on collision. The slug helper is copied, not imported, to keep the Cursor file untouched.
- The command is `node hooks/<file>`. Workspace hooks run with cwd `.agents/` [M agy 1.1.22, 1.5.5], so the path is relative to `.agents/`. The cwd of global hooks is U and unsupported.
- Timeout is seconds [D]. Written only when the source hook has one.
- Unknown output fields make `agy` reject the whole result; wrappers print only the fields listed below [M 1.5.5].

### 7. Tool and matcher mapping

Claude token to Antigravity tool alternation. The match is an anchored regex over `toolCall.name` [M]. Live names come first, documented names second [M agy 1.5.1; D].

- `Bash` → `run_command`
- `Read` → `read_file|view_file`
- `Write` → `write_file|write_to_file`
- `Edit`, `MultiEdit` → `edit_file|replace_file_content|multi_replace_file_content`
- `Grep` → `grep_search`; `Glob` → `find_by_name`
- `WebSearch` → `search_web`; `WebFetch` → `read_url_content`
- `Agent` → `invoke_subagent`
- `mcp__<server>__<tool>` → `call_mcp_tool` (the wrapper filters on `ServerName` and `ToolName`) [U, from one third-party shim]
- Empty or `*` → `*`.
- Any other token: `hookStatus` with reason "has no verified tool for `<token>`".

Wrapper input mapping (`tool_input` keys, live first) [M for live, D for documented, U where noted]:

- `run_command`: `CommandLine` → `command`; `Cwd` → `working_directory`.
- `read_file`: `Path` → `file_path`. `view_file`: `AbsolutePath` → `file_path`.
- `write_file`: `Path` → `file_path`, `Content` → `content`. `write_to_file`: `TargetFile`, `CodeContent`.
- `edit_file`: `Path` → `file_path`, `Target` → `old_string`, `Replacement` → `new_string`. `replace_file_content`: `TargetFile`, `TargetContent`, `ReplacementContent`.
- `search_web`: `query` → `query`. `read_url_content`: `Url` → `url`.
- `invoke_subagent`: `Subagents[0].Prompt` → `prompt`, `Subagents[0].TypeName` → `subagent_type` [U live].
- Any other tool: `tool_input` is `toolCall.args` unchanged.
- Relative paths resolve against the payload `cwd`.
- `tool_name` is the Claude token, chosen by reverse lookup; unknown tools keep the Antigravity name.

### 8. Wrapper contract

Common input fields: `conversationId`, `cwd`, `hookEventName`, `modelName`, `transcriptPath`, `workspacePaths`, `lastUserInput` [D, M 1.5.5]. The wrapper builds Claude JSON `{ session_id: conversationId, cwd, hook_event_name: <Claude event>, transcript_path, tool_name, tool_input }`, plus `tool_response: {}` only for `PostToolUse` (never invented content), and `prompt` for `UserPromptSubmit`.

| Event | Antigravity output |
|---|---|
| `PreToolUse` (exit 2, or `permissionDecision`/`decision` of `deny` or `block`) | `{"decision":"deny","reason":R}` |
| `PreToolUse`, `ask` | `{"decision":"force_ask","reason":R}` |
| `PreToolUse`, `allow` with `updatedInput` | `{"decision":"allow","overwrite":{...}}` with keys mapped back to Antigravity names [U] |
| `PreToolUse`, no opinion | nothing on stdout |
| `PostToolUse` | nothing; Claude feedback has nowhere to go [M #1138] |
| `Stop`, block | `{"decision":"continue","reason":R}`; `stop_hook_active` is `continuationActive`, else `executionNum > 0` [M 1.5.19, 1.5.18] |
| `SessionStart`, context C | `{"injectSteps":[{"systemMessage":{"systemMessage":C}}]}` [M 1.5.5] |
| `PreInvocation`, block | `{"injectSteps":[{"errorMessage":{"userMessage":R}}],"terminationBehavior":"terminate"}` [D, M 1.4.11+; U on 1.5.x] |

Failure handling:
- The wrapper exits 0 always. `agy` blocks a `PreToolUse` tool on any non-zero exit [M 1.5.5, 1.4.5; the docs say the opposite].
- A source command that cannot run, or exits other than 0 or 2: when the source hook has `failClosed`, print `deny` with the reason; otherwise print the stderr to stderr and no stdout (Claude non-blocking semantics).
- Non-JSON on source stdout is passed to stderr and treated as no opinion.
- The child runs through `spawnSync` with `shell: true` unless the hook has `args` (copy of the Cursor behaviour), `cwd` = payload `cwd`, `CLAUDE_PROJECT_DIR` = payload `cwd`.
- A `PostToolUseFailure` source hook runs only when `error` is a non-empty string; a `PostToolUse` source hook runs when it is empty. `toolCall` null: exit silently [M 1.0.8].
- `PreInvocation` runs the source command only when `invocationNum === 0`.
- Wrapper first line is `const HOOK = {...};` JSON metadata (command, sourceEvent, matcher, args, timeout, failClosed, plus `event`), the same convention as `cursor.ts` `generatedWrapperMetadata`, so import is lossless.

### 9. Event mapping and status

| Claude event | Antigravity | Status | Reason |
|---|---|---|---|
| `PreToolUse` | `PreToolUse` | `exact`, `lossy` if the matcher maps two names | |
| `PostToolUse` | `PostToolUse` | `lossy` | "the payload has no tool output and the hook cannot inject context" |
| `PostToolUseFailure` | `PostToolUse` | `lossy` | "the failure is the `error` string only" |
| `Stop` | `Stop` | `lossy` | "also fires when the agent is not idle" |
| `SessionStart` | `SessionStart` | `lossy` | "fires once per conversation, no `source` field" |
| `SubagentStart` | `PreToolUse` `invoke_subagent` | `lossy` | "before spawn only" |
| `UserPromptSubmit` | `PreInvocation` | `lossy` | "runs per model call, gated on `invocationNum` 0; enforcement UNVERIFIED on 1.5.x" |
| `SubagentStop`, `SessionEnd`, `PreCompact`, `Notification`, `PermissionRequest` | none | `hookStatus` | no event |

Every written hook's reason also ends with "needs `node` on PATH". The `lossy` hook reasons also state the auth-mode caveat once per hook ("hooks do not fire under every `agy` authentication mode, CLI issue #893").

### 10. Formatters

Reuse `formatter-runner.ts`: `writableFormatters`, `formatterItem`, `parseRunnerCommand`, `FORMAT_RUNNER_MARKER`. Change `formatRunnerSource(fileField)` so the path expression is a parameter holding a JavaScript expression over the parsed payload `d`; Cursor passes the expression that returns exactly what `d.file_path` returned before, and its generated bytes stay identical (tested). Antigravity passes `d.toolCall?.args?.Path ?? d.toolCall?.args?.TargetFile`. The hook is a `PostToolUse` entry with matcher `write_file|write_to_file|edit_file|replace_file_content|multi_replace_file_content`, command `node hooks/harnessport-format.mjs "<glob>" <command>`. The item is `lossy`: "matcher names differ across `agy` versions; both are written".

### 11. Permissions

One guard wrapper `.agents/hooks/harnessport-permissions.mjs`, first line `const PERMISSIONS = [...]`, registered as the named hook `harnessport-permissions` under `PreToolUse` with matcher `*`.

Rule mapping from `PermissionEntry {tool, pattern, action}`:
- `Bash`: reuse the word-prefix logic of `bashRule` in `cursor.ts` for `prefix:*` and `prefix *` patterns, copied; match against `CommandLine` word by word. An exact-only pattern matches only that command. A pattern with glob characters elsewhere is `blocked` for `deny` and `ask`, `dropped` for `allow`.
- `Read`: glob against the path of `read_file` / `view_file` / `grep_search` `SearchPath`. `Write` and `Edit`: glob against the path of the write and edit tools. Globs are converted with the regex converter used by the format runner.
- `WebFetch` `domain:<host>`: the host of `Url`, subdomains included [D].
- `mcp__<server>__<tool>` with pattern `*`: `call_mcp_tool` with `ServerName` and `ToolName`. Tool-name spelling U.
- Any other tool: `permissionStatus(entry, set(), "Antigravity CLI", limitation)` where `limitation` states that the tool has no verified Antigravity equivalent. With an empty action set, `deny` and `ask` are `blocked` and `allow` is `dropped`.
- Evaluation order: all `deny` rules, then `ask`, then `allow`.
- Allow output: `{"decision":"allow","permissionOverrides":["<action>(<target>)"]}` [U on headless]. Item `lossy`.
- Item reason for every written rule: "enforced by a PreToolUse hook; hooks do not fire under every `agy` authentication mode (CLI issue #893) and `ask` is denied in headless mode".
- `permissionActions` for the converter is `ALL_ACTIONS` because the guard can express all three; the guard's own `blocked` items cover what it cannot.
- Import: reads the `PERMISSIONS` metadata line of the generated guard, no other source (native settings are user-level).

### 12. Capabilities

All eight features `full`. `tests/capabilities.test.ts` checks each against export items using a fixture holding one of everything, including `{tool:"bash", pattern:"npm run:*", action:"allow"}`; lower-case `bash` must map to `Bash` for this to produce a `lossy` item.

### 13. Cursor refactor boundary

Only `formatRunnerSource` changes in shared code. `cursor.ts` changes by one argument at its single call site. A test asserts the Cursor runner bytes.

## Risks

- A guard that does not fire enforces nothing. Reports and README state the caveat.
- `permissionOverrides` semantics U.

### Live check, `agy` 1.5.19, macOS, model `claude-sonnet-4-6`, signed-in session (2026-11-29)

Evidence under `tmp/live-agy/run1` to `run5` (gitignored).

Measured [M]:
- `.agents/hooks.json` loads (3 named hooks); workspace hooks run with cwd `.agents/`.
- Live tool names `read_file` (`Path`) and `run_command` (`CommandLine`) fire; the generated `PreToolUse` wrapper delivered `Read` and `Bash` Claude payloads.
- The guard denied `git push origin main`; the command did not run.
- A `PreToolUse` command exiting 1 blocks the tool (control run created the marker file, treated run did not): the docs' fail-open claim is wrong, the wrapper's exit-0 rule stands.
- `UserPromptSubmit` via `PreInvocation` with `exit 2` stops the turn before the model is called; the `-p` run exits 3 and prints the reason.
- `.agents/mcp_config.json` loads a stdio server; `call_mcp_tool` carries `ServerName`, `ToolName`, `Arguments`.
- `Stop` payload carries `continuationActive`, `executionNum`, `fullyIdle`; `SessionStart` carries `lastUserInput`, no `source`.

Not measured [U]: `view_file`, `write_*`, `edit_*` spellings; `ask` and `allow` outputs; `serverUrl` servers; other authentication modes (issue #893); `gemini-*` models (quota exhausted).

## Ponytail ladder

- Reused: `importSkillsFromDir`, `exportSkillsToDir`, `exportRulesToFile`, `writeIfNotDry`, `permissionStatus`, `hookStatus`, `uniqueSlugs`, `serializeFrontmatter`, `formatter-runner.ts`.
- Not built: manifests, plugins, `.antigravityignore`, native settings, a second wrapper runtime.
- One wrapper template for all hook events; the guard and the format runner are separate small templates.
