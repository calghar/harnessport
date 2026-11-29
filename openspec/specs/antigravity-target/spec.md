# antigravity-target Specification

## Purpose
TBD - created by archiving change add-antigravity-target. Update Purpose after archive.
## Requirements
### Requirement: Antigravity is a registered target
The CLI SHALL accept `antigravity` as `--from` and `--to`. The `list` command SHALL print the display name `Antigravity CLI`. The `detect` command SHALL print `antigravity` when the directory holds `.agents/` or `.agent/`.

#### Scenario: Antigravity is accepted as a target
- **GIVEN** a source project holding `CLAUDE.md`
- **WHEN** running `convert --from claude --to antigravity --source <dir> --target <out>`
- **THEN** the process exits `0`
- **AND** `<out>/AGENTS.md` exists

#### Scenario: list shows Antigravity
- **WHEN** running `list`
- **THEN** stdout contains `Antigravity CLI`

#### Scenario: detect finds the shared agents directory
- **GIVEN** a directory holding `.agents/skills/a/SKILL.md`
- **WHEN** running `detect <dir>`
- **THEN** stdout contains `antigravity`

### Requirement: Rules export with Antigravity activation
The system SHALL write every always-on rule to the root `AGENTS.md` and SHALL NOT write `GEMINI.md`. The system SHALL write each rule that has `globs` to `.agents/rules/<name>.md` with `trigger: glob` and a `globs` value, and each rule that has a `description` and no `globs` with `trigger: model_decision` and that description. A rule file SHALL always carry a `trigger` value.

#### Scenario: A scoped rule keeps its globs
- **GIVEN** a Cursor source rule with `globs: "*.ts"` and no `alwaysApply`
- **WHEN** exporting to `antigravity`
- **THEN** `.agents/rules/<name>.md` has frontmatter `trigger: glob` and `globs: "*.ts"`
- **AND** `AGENTS.md` does not contain that rule text

#### Scenario: An agent-requested rule keeps its description
- **GIVEN** a source rule with `description: "Use for API work"` and no `globs`
- **WHEN** exporting to `antigravity`
- **THEN** `.agents/rules/<name>.md` has `trigger: model_decision` and that description

#### Scenario: GEMINI.md is never written
- **WHEN** exporting any config with an always-on rule to `antigravity`
- **THEN** no file named `GEMINI.md` is written

### Requirement: Rules import from every Antigravity location
The system SHALL import `AGENTS.md`, `GEMINI.md`, `.agents/AGENTS.md`, `.agents/GEMINI.md` and `.agents/rules/*.md` and the legacy `.agent/rules/*.md`. A `trigger` of `always_on` SHALL import as always-on, `glob` as scoped by its `globs`, `model_decision` as agent-requested by its `description`. A `manual` rule SHALL import reported `lossy`. A rule file with a missing or unknown `trigger` SHALL be reported `dropped` with a reason stating that Antigravity ignores it.

#### Scenario: A glob rule imports with its globs
- **GIVEN** `.agents/rules/ts.md` with `trigger: glob` and `globs: "*.ts, *.tsx"`
- **WHEN** importing `antigravity`
- **THEN** the imported rule has `globs` equal to `*.ts, *.tsx`

#### Scenario: A rule without a trigger is reported
- **GIVEN** `.agents/rules/plain.md` with no frontmatter
- **WHEN** importing `antigravity`
- **THEN** an import item of kind `rule` named `plain.md` has status `dropped`
- **AND** its reason contains `ignores`

#### Scenario: Identical AGENTS.md and GEMINI.md import once
- **GIVEN** `AGENTS.md` and `GEMINI.md` with identical content
- **WHEN** importing `antigravity`
- **THEN** exactly one imported rule has that content

### Requirement: Rule size limit is reported
WHEN a rule file to be written exceeds 24,000 bytes, the system SHALL report that rule `lossy` with a reason naming the limit.

#### Scenario: An oversized scoped rule
- **GIVEN** a scoped rule whose content is 25,000 bytes
- **WHEN** exporting to `antigravity`
- **THEN** the export item for that rule has status `lossy`
- **AND** its reason contains `24,000`

### Requirement: Skills and commands live under the skills directory
The system SHALL write each skill to `.agents/skills/<name>/SKILL.md` and import skills from `.agents/skills/` and the legacy `.agent/skills/`. The system SHALL write each command as `.agents/skills/<name>/SKILL.md` reported `lossy`, and SHALL import `.agents/workflows/*.md` as commands. IF a command and a skill share a directory name, THEN the later one SHALL receive a numeric suffix and be reported `lossy`.

#### Scenario: A command becomes a skill
- **GIVEN** a command named `ship` with body `Ship it.`
- **WHEN** exporting to `antigravity`
- **THEN** `.agents/skills/ship/SKILL.md` exists with body `Ship it.`
- **AND** the export item of kind `command` named `ship` has status `lossy`

#### Scenario: A legacy workflow imports as a command
- **GIVEN** `.agents/workflows/deploy.md` with body `Deploy it.`
- **WHEN** importing `antigravity`
- **THEN** the config holds a command named `deploy`

#### Scenario: A command and a skill with one name
- **GIVEN** a skill `ship` and a command `ship`
- **WHEN** exporting to `antigravity`
- **THEN** both `.agents/skills/ship/SKILL.md` and `.agents/skills/ship-2/SKILL.md` exist

### Requirement: Agents export without foreign model and tool names
The system SHALL write each agent to `.agents/agents/<name>.md` with `name`, `description` and the body as system prompt. The system SHALL NOT write the agent `model` or `tools` fields, and SHALL report an agent that had either `lossy` with a reason naming the dropped field.

#### Scenario: A Claude agent with a model
- **GIVEN** an agent `reviewer` with `model: opus` and `tools: [Read, Grep]`
- **WHEN** exporting to `antigravity`
- **THEN** `.agents/agents/reviewer.md` has no `model` and no `tools` key
- **AND** the export item for `reviewer` has status `lossy`
- **AND** its reason contains `model` and `tools`

#### Scenario: An Antigravity agent imports
- **GIVEN** `.agents/agents/auditor.md` with `name`, `description` and a body
- **WHEN** importing `antigravity`
- **THEN** the config holds an agent `auditor` with that description and body

### Requirement: MCP servers use the Antigravity key set
The system SHALL write MCP servers to `.agents/mcp_config.json` under `mcpServers`. A remote server SHALL be written with `serverUrl` and `headers` only, and without `type`, `command`, `args` or `env`. A server with `enabled: false` SHALL be written with `disabled: true`. A value containing `${` in `env` or `headers` SHALL be reported `lossy` with a reason stating that Antigravity does not expand variables. The system SHALL import `serverUrl` and `url` as remote servers.

#### Scenario: A remote server
- **GIVEN** an http MCP server `docs` with url `https://x.example/mcp`
- **WHEN** exporting to `antigravity`
- **THEN** `mcpServers.docs.serverUrl` equals `https://x.example/mcp`
- **AND** `mcpServers.docs` has no `type` key

#### Scenario: A variable in env
- **GIVEN** a stdio server with `env: {TOKEN: "${TOKEN}"}`
- **WHEN** exporting to `antigravity`
- **THEN** the export item for that server has status `lossy`
- **AND** its reason contains `expand`

#### Scenario: A legacy url key imports
- **GIVEN** `.agents/mcp_config.json` with a server holding `url`
- **WHEN** importing `antigravity`
- **THEN** the server imports with type `http`

### Requirement: Hooks are written as named hooks with wrapper scripts
The system SHALL write each exported hook as one named entry in `.agents/hooks.json` whose command runs a generated wrapper in `.agents/hooks/`. `PreToolUse` and `PostToolUse` entries SHALL use matcher groups, and `SessionStart`, `PreInvocation`, `PostInvocation` and `Stop` entries SHALL use a flat handler list. A matcher SHALL list both the live and the documented Antigravity name of each file tool. The system SHALL NOT write a `{hooks: [...]}` group under a flat event.

#### Scenario: A guardrail on shell commands
- **GIVEN** a hook `{event: "PreToolUse", matcher: "Bash", command: "./guard.sh"}`
- **WHEN** exporting to `antigravity`
- **THEN** `.agents/hooks.json` holds a named hook whose `PreToolUse` group has matcher `run_command`
- **AND** the handler command runs a `.agents/hooks/*.mjs` wrapper
- **AND** the export item for `PreToolUse` is not `blocked`

#### Scenario: A file tool matcher names both spellings
- **GIVEN** a hook with matcher `Write|Edit`
- **WHEN** exporting to `antigravity`
- **THEN** the matcher contains `write_file`, `write_to_file`, `edit_file` and `replace_file_content`

#### Scenario: A Stop hook uses a flat list
- **GIVEN** a hook `{event: "Stop", command: "./done.sh"}`
- **WHEN** exporting to `antigravity`
- **THEN** the named hook's `Stop` value is an array whose first element has `type: "command"` and no `hooks` key

### Requirement: Events without an Antigravity equivalent are reported
The system SHALL report a hook on `SubagentStop`, `SessionEnd`, `PreCompact`, `Notification` or `PermissionRequest` as `dropped`, except that a guardrail event (`PermissionRequest`) or a `PreCompact` hook with `failClosed` SHALL be reported `blocked`. The system SHALL report an unmappable matcher token with `hookStatus`.

#### Scenario: A Notification hook
- **GIVEN** a hook on `Notification`
- **WHEN** exporting to `antigravity`
- **THEN** the export item has status `dropped`

#### Scenario: A PermissionRequest guardrail
- **GIVEN** a hook on `PermissionRequest`
- **WHEN** exporting to `antigravity`
- **THEN** the export item has status `blocked`
- **AND** the process exit code is `2`

### Requirement: The wrapper translates Antigravity payloads
A generated hook wrapper SHALL read the Antigravity JSON on stdin, run the source command with Claude-shaped JSON on its stdin, and print only Antigravity-documented output fields. The Claude JSON SHALL carry `tool_name`, `tool_input`, `hook_event_name`, `session_id` equal to `conversationId`, and `cwd`. The wrapper SHALL run the command with its working directory set to the payload `cwd` and `CLAUDE_PROJECT_DIR` set to that directory. The wrapper SHALL exit `0` in every case. The wrapper SHALL print nothing, rather than `{}`, when a `PreToolUse` command expresses no opinion.

#### Scenario: A shell command is translated
- **GIVEN** a `PreToolUse` wrapper for command `cat`
- **WHEN** the wrapper receives `toolCall.name: "run_command"` and `toolCall.args.CommandLine: "git push"`
- **THEN** the source command receives `tool_name: "Bash"` and `tool_input.command: "git push"`

#### Scenario: A file tool is translated under either name
- **WHEN** the wrapper receives `toolCall.name: "read_file"` with `Path`, and separately `view_file` with `AbsolutePath`
- **THEN** each source invocation receives `tool_name: "Read"` and `tool_input.file_path` equal to that path

#### Scenario: Exit 2 denies
- **GIVEN** a source command that exits `2` printing `no pushes` on stderr
- **WHEN** the wrapper handles a `PreToolUse` payload
- **THEN** stdout is JSON with `decision: "deny"` and `reason: "no pushes"`
- **AND** the wrapper exits `0`

#### Scenario: Silence stays silent
- **GIVEN** a source command that exits `0` with empty stdout
- **WHEN** the wrapper handles a `PreToolUse` payload
- **THEN** the wrapper prints nothing and exits `0`

#### Scenario: Ask becomes force_ask
- **GIVEN** a source command printing `{"hookSpecificOutput":{"permissionDecision":"ask"}}`
- **WHEN** the wrapper handles a `PreToolUse` payload
- **THEN** stdout has `decision: "force_ask"`

### Requirement: Other events map to their closest Antigravity event
The system SHALL map `PostToolUse` and `PostToolUseFailure` to `PostToolUse`, `Stop` to `Stop`, `SessionStart` to `SessionStart`, `SubagentStart` to `PreToolUse` with matcher `invoke_subagent`, and `UserPromptSubmit` to `PreInvocation`. Each SHALL be reported `lossy` with a reason naming what the Antigravity event cannot carry. The `UserPromptSubmit` wrapper SHALL act only when `invocationNum` is `0`, read the prompt from `lastUserInput`, and block with an `errorMessage` step and `terminationBehavior: "terminate"`. The `Stop` wrapper SHALL turn a Claude block into `decision: "continue"` with the reason. The `SessionStart` wrapper SHALL turn additional context into an `injectSteps` system message.

#### Scenario: Prompt guard runs once per turn
- **GIVEN** a `UserPromptSubmit` wrapper whose command denies
- **WHEN** it receives a `PreInvocation` payload with `invocationNum: 3`
- **THEN** it prints nothing and does not run the command

#### Scenario: Prompt guard blocks
- **GIVEN** a `UserPromptSubmit` wrapper whose command denies with reason `no`
- **WHEN** it receives `invocationNum: 0` and `lastUserInput: "do it"`
- **THEN** stdout has an `injectSteps` entry with `errorMessage.userMessage` equal to `no`
- **AND** stdout has `terminationBehavior: "terminate"`

#### Scenario: Stop block continues
- **GIVEN** a `Stop` wrapper whose command blocks with reason `not done`
- **WHEN** the wrapper handles a `Stop` payload with `executionNum: 0`
- **THEN** stdout is `{"decision":"continue","reason":"not done"}`

#### Scenario: Session context is injected
- **GIVEN** a `SessionStart` wrapper whose command prints `{"hookSpecificOutput":{"additionalContext":"hello"}}`
- **WHEN** the wrapper handles a `SessionStart` payload
- **THEN** stdout has `injectSteps[0].systemMessage.systemMessage` equal to `hello`

### Requirement: Generated wrappers import back as Claude hooks
The system SHALL recognise a wrapper it generated and import its source hook with the original event, matcher, command, timeout and `failClosed`.

#### Scenario: A hook round-trips
- **GIVEN** a Claude `PreToolUse` hook with matcher `Bash` and command `./guard.sh`
- **WHEN** exporting to `antigravity` and importing the result
- **THEN** the imported hook has event `PreToolUse`, matcher `Bash` and command `./guard.sh`

### Requirement: Formatters run as a post-edit hook
The system SHALL write each shell-free formatter as a `PostToolUse` command in `.agents/hooks.json` that runs a generated runner reading the edited path from the payload `toolCall.args`, under a matcher that names every file-edit tool. A formatter whose command or glob contains shell syntax SHALL be reported `dropped`. The system SHALL import such a command back as a formatter.

#### Scenario: A formatter is written and imported
- **GIVEN** a formatter `{glob: "*.py", command: "ruff format"}`
- **WHEN** exporting to `antigravity` and importing the result
- **THEN** the imported config holds the formatter `*.py` with command `ruff format`
- **AND** the export item has status `lossy`

#### Scenario: A formatter needing a shell
- **GIVEN** a formatter with command `black . && isort .`
- **WHEN** exporting to `antigravity`
- **THEN** the export item has status `dropped`

### Requirement: Permissions are enforced by a guard hook
The system SHALL write one `PreToolUse` guard wrapper holding every exported permission rule. For a payload matching a `deny` rule the guard SHALL print `decision: "deny"` with a reason. IF no `deny` rule matches and an `ask` rule matches, THEN it SHALL print `decision: "force_ask"`. IF only an `allow` rule matches, THEN it SHALL print `decision: "allow"` with the rule in `permissionOverrides`. Otherwise it SHALL print nothing. A `deny` or `ask` rule that cannot be expressed SHALL be `blocked` and SHALL NOT be written as an `allow`. An exported rule SHALL be reported `lossy` with a reason stating that hooks do not fire under every Antigravity authentication mode and that `ask` is denied in headless mode.

#### Scenario: A deny rule blocks
- **GIVEN** the permission `Bash(git push:*)` with action `deny`
- **WHEN** the guard receives `run_command` with `CommandLine: "git push origin main"`
- **THEN** stdout has `decision: "deny"`

#### Scenario: Deny outranks allow
- **GIVEN** `Bash(git:*)` allow and `Bash(git push:*)` deny
- **WHEN** the guard receives `CommandLine: "git push"`
- **THEN** stdout has `decision: "deny"`

#### Scenario: A non-matching command passes silently
- **GIVEN** the permission `Bash(git push:*)` with action `deny`
- **WHEN** the guard receives `CommandLine: "ls"`
- **THEN** the guard prints nothing

#### Scenario: A rule that cannot be expressed is blocked
- **GIVEN** a `deny` permission for a tool with no Antigravity equivalent
- **WHEN** exporting to `antigravity`
- **THEN** the export item has status `blocked`
- **AND** the process exit code is `2`

#### Scenario: Exported permissions carry the caveat
- **GIVEN** the permission `Bash(git push:*)` with action `deny`
- **WHEN** exporting to `antigravity`
- **THEN** the export item has status `lossy`
- **AND** its reason contains `authentication`

#### Scenario: A guard imports back
- **GIVEN** the permission `Bash(git push:*)` with action `deny`
- **WHEN** exporting to `antigravity` and importing the result
- **THEN** the imported config holds that permission with action `deny`

### Requirement: Every conversion path through Antigravity is verifiable
For every ordered pair of the six harnesses that includes `antigravity`, `verify` SHALL report no loss that the conversion called `exact`.

#### Scenario: All thirty paths
- **WHEN** converting each harness fixture to every other harness and reading the result back
- **THEN** there are 30 ordered pairs
- **AND** none reports an unaccounted loss

### Requirement: Existing exports stay byte-identical
The system SHALL leave the output of every non-Antigravity converter unchanged for every existing fixture.

#### Scenario: Cursor formatter runner is unchanged
- **WHEN** exporting a formatter to `cursor`
- **THEN** the written `harnessport-format.mjs` is byte-identical to the output before this change

