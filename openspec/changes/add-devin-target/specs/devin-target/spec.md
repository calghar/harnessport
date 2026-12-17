## ADDED Requirements

### Requirement: Devin is a registered target
The CLI SHALL accept `devin` as `--from` and `--to`. The `list` command SHALL print the display name `Devin CLI`. The `detect` command SHALL print `devin` when the directory holds `.devin/`, legacy `.cognition/`, `.agents/skills/`, `.agents/agents/`, `AGENTS.md`, `AGENTS.local.md`, `AGENT.md` or `.windsurfrules`.

#### Scenario: Devin target accepted
- **GIVEN** a source project holding `CLAUDE.md`
- **WHEN** running `convert --from claude --to devin --source <dir> --target <out>`
- **THEN** the process exits `0`
- **AND** `<out>/.devin/rules` exists

#### Scenario: List shows Devin
- **WHEN** running `list`
- **THEN** stdout contains `Devin CLI`

#### Scenario: Devin directory detected
- **GIVEN** a directory holding `.devin/skills/a/SKILL.md`
- **WHEN** running `detect <dir>`
- **THEN** stdout contains `devin`

#### Scenario: Cognition directory detected
- **GIVEN** a directory holding `.cognition/skills/a/SKILL.md`
- **WHEN** running `detect <dir>`
- **THEN** stdout contains `devin`

#### Scenario: Shared agents directory detected
- **GIVEN** a directory holding `.agents/skills/a/SKILL.md`
- **WHEN** running `detect <dir>`
- **THEN** stdout contains `devin`

### Requirement: Rules export with Devin activation
For canonical rule activation, `alwaysApply: true` SHALL take precedence over `globs` and `description`; otherwise `globs` SHALL take precedence over `description`. The system SHALL write every always-on rule to `.devin/rules/<name>.md` with `trigger: always_on`. It SHALL write each scoped rule with `trigger: glob` and its `globs`, and each agent-requested rule with `trigger: model_decision` and its `description`. A scoped rule that also has a description SHALL omit the description and be reported `lossy`, because Devin would treat the pair as both glob-activated and agent-decidable rather than as inert metadata. A canonical rule with no activation SHALL be written with `trigger: manual` and reported `lossy`, because manual invocation has no canonical representation. A rule file in `.devin/rules/` SHALL always carry a `trigger` value. The exporter SHALL NOT write root `AGENTS.md`.

#### Scenario: Scoped rule keeps globs
- **GIVEN** a Cursor source rule with `globs: "*.ts"` and no `alwaysApply`
- **WHEN** exporting to `devin`
- **THEN** `.devin/rules/<name>.md` has frontmatter `trigger: glob` and `globs: "*.ts"`

#### Scenario: Description rule keeps description
- **GIVEN** a source rule with `description: "Use for API work"` and no `globs`
- **WHEN** exporting to `devin`
- **THEN** `.devin/rules/<name>.md` has `trigger: model_decision` and that description

#### Scenario: Always rule uses Devin rules
- **GIVEN** a rule with no `globs` and no `description`
- **WHEN** exporting to `devin`
- **THEN** a file under `.devin/rules/` contains the rule text with `trigger: always_on`
- **AND** no root `AGENTS.md` is written

#### Scenario: Scoped description omitted
- **GIVEN** a source rule with `globs: "*.ts"` and `description: "TypeScript rules"`
- **WHEN** exporting to `devin`
- **THEN** the written rule has `trigger: glob` and `globs: "*.ts"`
- **AND** the written rule has no `description`
- **AND** the export item has status `lossy`

#### Scenario: Always activation wins
- **GIVEN** a source rule with `alwaysApply: true`, `globs: "*.ts"` and a description
- **WHEN** exporting to `devin`
- **THEN** the written rule has `trigger: always_on`
- **AND** the export item has status `lossy`

### Requirement: Native rules import correctly
The system SHALL import `.devin/global_rules.md` as always-on and Markdown files recursively under `.devin/rules/`. Legacy `.cognition/global_rules.md` and `.cognition/rules/` SHALL NOT be imported because the installed Devin CLI does not load them. An explicit `always_on` trigger SHALL import as always-on, with any `globs` or `description` reported `lossy` because Devin ignores them. An explicit `glob` trigger with `globs` SHALL import as scoped; when the file also has a `description`, that description SHALL be preserved but the rule SHALL be reported `lossy` because Devin activates the pair both by glob and by agent decision, which canonical activation precedence cannot represent. An explicit `model_decision` or `agent` trigger with a non-empty string `description` SHALL import as agent-requested, with any `globs` reported `lossy` because Devin ignores them. An explicit `manual` trigger SHALL import as ordinary content reported `lossy`. When `trigger` is absent or unknown, activation SHALL be inferred as scoped when `globs` is present, otherwise agent-requested when `description` is present, otherwise user-invocable; a file with both `globs` and `description` SHALL be reported `lossy` for the same dual-activation reason, an unknown trigger value SHALL itself be reported `lossy`, and a rule inferred as user-invocable SHALL be reported `lossy` with a reason containing `manual`. A `glob` rule without `globs` and an agent-requested rule without a non-empty string `description` SHALL import as user-invocable ordinary content reported `lossy`, matching Devin's fallback. User-invocable rules have no canonical activation. The importer SHALL NOT read user-level files outside the project directory.

#### Scenario: Glob rule imports
- **GIVEN** `.devin/rules/ts.md` with `trigger: glob` and `globs: "*.ts, *.tsx"`
- **WHEN** importing `devin`
- **THEN** the imported rule has `globs` equal to `*.ts, *.tsx`

#### Scenario: Nested rule imports
- **GIVEN** `.devin/rules/nested/ts.md` with `trigger: glob` and `globs: "*.ts"`
- **WHEN** importing `devin`
- **THEN** the imported rules include that rule

#### Scenario: Plain rule imports lossy
- **GIVEN** `.devin/rules/plain.md` with no frontmatter
- **WHEN** importing `devin`
- **THEN** an import item of kind `rule` named `plain.md` has status `lossy`
- **AND** its reason contains `manual`

#### Scenario: Unknown trigger inferred
- **GIVEN** `.devin/rules/x.md` with unknown `trigger` and `globs: "*.ts"`
- **WHEN** importing `devin`
- **THEN** the imported rule has `globs` equal to `*.ts`

#### Scenario: Dual activation reported
- **GIVEN** `.devin/rules/ts.md` with `trigger: glob`, `globs: "*.ts"` and a description
- **WHEN** importing `devin`
- **THEN** the imported rule preserves the globs and description
- **AND** its import item has status `lossy`

#### Scenario: Empty glob trigger becomes manual
- **GIVEN** `.devin/rules/x.md` with `trigger: glob` and no `globs`
- **WHEN** importing `devin`
- **THEN** the imported rule has no activation fields
- **AND** its import item has status `lossy`

#### Scenario: Legacy rules ignored
- **GIVEN** `.cognition/rules/old.md` with `trigger: always_on`
- **WHEN** importing `devin`
- **THEN** that rule is absent

### Requirement: Compatibility imports follow configuration
The importer SHALL read `read_config_from` keys from `.devin/config.json`; a key absent there SHALL then be read from `.devin/config.local.json`, but a project-local value SHALL NOT override a key set in `.devin/config.json`. When no `.devin/` directory exists, it SHALL read legacy `.cognition/config.json` and `.cognition/config.local.json` the same way. When a provider key is absent or true, the importer SHALL import the project-level configuration Devin reads for that provider; when false, it SHALL import none of that provider's files. The project-level import set SHALL be: `agents_standard` rules `AGENTS.md`, `AGENTS.local.md`, `AGENT.md` and `.windsurfrules`; Cursor rules `.cursor/rules/**/*.mdc`, skills `.cursor/skills/*/SKILL.md`, and MCP `.cursor/mcp.json`; Windsurf rules `.windsurf/rules/**/*.md` and `.windsurf/global_rules.md`, and skills `.windsurf/skills/*/SKILL.md` and `.codeium/skills/*/SKILL.md`; Claude rules `CLAUDE.md`, skills `.claude/skills/*/SKILL.md`, MCP `.mcp.json` and the `mcpServers` key of `.claude/settings.json` and `.claude/settings.local.json`, and hooks in those settings files; Copilot skills `.github/skills/*/SKILL.md`; Codex skills `.codex/skills/*/SKILL.md`; Kiro skills `.kiro/skills/*/SKILL.md`; OpenCode MCP `opencode.json`; Zed MCP `.zed/settings.json`. Standard instruction files SHALL import as always-on even when their contents are identical. Cursor and Windsurf rule files SHALL use the activation inference in the native-rules requirement, except that Cursor `alwaysApply: true` SHALL force always-on activation. `.windsurf/global_rules.md` SHALL NOT import when `.devin/global_rules.md` exists. The importer SHALL NOT import Cursor rules ending only in `.md`, nested skill directories, `.claude/CLAUDE.md`, Claude commands, Claude custom agents, Copilot instructions, Windsurf workflows, user-level files, cloud configuration, or plugins.

#### Scenario: Cursor rule imports
- **GIVEN** `.cursor/rules/api.mdc` with `globs: "src/**"`
- **WHEN** importing `devin`
- **THEN** the imported rules include a rule scoped to `src/**`

#### Scenario: Nested Cursor rule imports
- **GIVEN** `.cursor/rules/nested/api.mdc` with a rule
- **WHEN** importing `devin`
- **THEN** the imported rules include that rule

#### Scenario: Cursor Markdown file ignored
- **GIVEN** `.cursor/rules/api.md` with a rule
- **WHEN** importing `devin`
- **THEN** that rule is absent

#### Scenario: Nested skill ignored
- **GIVEN** `.claude/skills/nested/review/SKILL.md`
- **WHEN** importing `devin`
- **THEN** the skill `review` is absent

#### Scenario: Windsurf global suppressed
- **GIVEN** `.devin/global_rules.md` and `.windsurf/global_rules.md`
- **WHEN** importing `devin`
- **THEN** the `.windsurf/global_rules.md` rule is absent

#### Scenario: Identical standard rules both import
- **GIVEN** `AGENTS.md` and `CLAUDE.md` with identical content
- **WHEN** importing `devin`
- **THEN** two imported rules have that content

#### Scenario: Provider disabled
- **GIVEN** `.devin/config.json` with `read_config_from.cursor` equal to false
- **AND** `.cursor/rules/api.mdc` with a rule
- **WHEN** importing `devin`
- **THEN** that rule is absent

#### Scenario: Local import override ignored
- **GIVEN** `.devin/config.json` with `read_config_from.claude` equal to true
- **AND** `.devin/config.local.json` with `read_config_from.claude` equal to false
- **AND** `.claude/skills/review/SKILL.md`
- **WHEN** importing `devin`
- **THEN** the skill `review` is present

#### Scenario: Local import key fills gap
- **GIVEN** `.devin/config.json` has no `read_config_from.claude` key
- **AND** `.devin/config.local.json` with `read_config_from.claude` equal to false
- **AND** `.claude/skills/review/SKILL.md`
- **WHEN** importing `devin`
- **THEN** the skill `review` is absent

#### Scenario: Standard rules disabled
- **GIVEN** `.devin/config.json` with `read_config_from.agents_standard` equal to false
- **AND** root `AGENTS.md`
- **WHEN** importing `devin`
- **THEN** the `AGENTS.md` rule is absent

#### Scenario: Claude rule disabled
- **GIVEN** `.devin/config.json` with `read_config_from.claude` equal to false
- **AND** root `CLAUDE.md`
- **WHEN** importing `devin`
- **THEN** the `CLAUDE.md` rule is absent

#### Scenario: OpenCode server imports
- **GIVEN** `opencode.json` holding an MCP server `api`
- **WHEN** importing `devin`
- **THEN** the imported MCP servers include `api`

### Requirement: Skills and commands use Devin skills
The system SHALL write each skill to `.devin/skills/<name>/SKILL.md` and import direct child skill directories from `.devin/skills/`, legacy `.cognition/skills/`, and `.agents/skills/`. A skill's effective name SHALL be its frontmatter `name` or its directory name. For duplicate effective names within those three native locations, the importer SHALL import only the winner in precedence order `.devin`, then `.cognition`, then `.agents`, and SHALL report each hidden skill `dropped` because Devin does not load it. Skills imported through enabled compatibility providers SHALL use their base effective names. When duplicate effective names remain across any two native or compatibility locations that Devin loads, every loaded skill SHALL import and each duplicate SHALL be reported `lossy` because Devin's provider-qualified invocation names cannot be represented canonically. The system SHALL write each command as `.devin/skills/<name>/SKILL.md`. A command's description SHALL be preserved. The simple tool names `Read`, `Write`, `Edit`, `Grep`, `Glob` and `Bash` SHALL translate in command `allowed-tools` to `read`, `write`, `edit`, `grep`, `glob` and `exec`; a scoped or unknown allowed tool SHALL be omitted and the command reported `lossy`. A command's `agent` SHALL be written to the skill `agent` field and reported `lossy` because OpenCode agent selection and Devin subagent-profile selection are not guaranteed equivalent. If two exported skills share a directory name, the later skill SHALL receive the lowest numeric suffix N ≥ 2 for which `<name>-N` is unused and be reported `lossy`. IF a command and a skill share a directory name, THEN the command SHALL receive the lowest numeric suffix N ≥ 2 for which `<name>-N` is unused and be reported `lossy`, because skills are written before commands. Skill frontmatter fields that the canonical schema cannot represent, including `argument-hint`, `model`, `subagent`, `agent`, `permissions` and `triggers`, SHALL be reported `lossy` on import.

#### Scenario: Command becomes skill
- **GIVEN** a command named `ship` with body `Ship it.`
- **WHEN** exporting to `devin`
- **THEN** `.devin/skills/ship/SKILL.md` exists with body `Ship it.`
- **AND** the export item of kind `command` named `ship` has status `exact`

#### Scenario: Allowed tool translated
- **GIVEN** a command with allowed tools `Read` and `Bash`
- **WHEN** exporting to `devin`
- **THEN** the written skill frontmatter has `allowed-tools` containing `read` and `exec`

#### Scenario: Scoped tool reported
- **GIVEN** a command with allowed tool `Bash(npm run:*)`
- **WHEN** exporting to `devin`
- **THEN** the export item of kind `command` has status `lossy`
- **AND** its reason contains `allowed-tools`

#### Scenario: Duplicate output names
- **GIVEN** a skill `ship` and a command `ship`
- **WHEN** exporting to `devin`
- **THEN** `.devin/skills/ship/SKILL.md` holds the skill
- **AND** `.devin/skills/ship-2/SKILL.md` holds the command

#### Scenario: Compatibility skill imports
- **GIVEN** `.claude/skills/review/SKILL.md` with body `Review it.`
- **WHEN** importing `devin`
- **THEN** the imported skills include `review` with body `Review it.`

#### Scenario: Duplicate imports reported
- **GIVEN** `.devin/skills/review/SKILL.md` and `.claude/skills/review/SKILL.md`
- **WHEN** importing `devin`
- **THEN** both skills import with name `review`
- **AND** their import items have status `lossy`

#### Scenario: Native skill shadowing
- **GIVEN** `.devin/skills/review/SKILL.md` and `.agents/skills/review/SKILL.md`
- **WHEN** importing `devin`
- **THEN** only the `.devin` skill imports
- **AND** the `.agents` skill has an import item with status `dropped`

#### Scenario: Provider duplicates import
- **GIVEN** `.windsurf/skills/review/SKILL.md` and `.codeium/skills/review/SKILL.md`
- **WHEN** importing `devin`
- **THEN** both skills import with name `review`
- **AND** their import items have status `lossy`

#### Scenario: Compatibility duplicates import
- **GIVEN** `.claude/skills/review/SKILL.md` and `.cursor/skills/review/SKILL.md`
- **WHEN** importing `devin`
- **THEN** both skills import with name `review`
- **AND** their import items have status `lossy`

#### Scenario: Command agent reported
- **GIVEN** a command with `agent: reviewer`
- **WHEN** exporting to `devin`
- **THEN** the written skill frontmatter has `agent: reviewer`
- **AND** the export item has status `lossy`

### Requirement: Agents use custom subagents
The system SHALL write each agent to `.devin/agents/<name>.md` with `name`, `description`, `model` when present, and the body as system prompt. The simple tool names `Read`, `Write`, `Edit`, `Grep`, `Glob` and `Bash` SHALL translate in agent `allowed-tools` to `read`, `write`, `edit`, `grep`, `glob` and `exec`; scoped or unknown tool names SHALL be omitted and reported `lossy`. The system SHALL import flat `.devin/agents/<name>.md` files and directory files `.devin/agents/<name>/AGENT.md`, `AGENTS.md`, `agent.md` and `agents.md`, preferring those directory file names in that order, with the same layouts under legacy `.cognition/agents/` and `.agents/agents/`. An agent's effective name SHALL be its frontmatter `name` or the file or directory name. When flat and directory layouts in the same native location produce the same effective name, the flat file SHALL win and the hidden directory agent SHALL be reported `dropped`. For duplicate effective names within those three native locations, the importer SHALL import only the winner in precedence order `.devin`, then `.cognition`, then `.agents`, and SHALL report each hidden agent `dropped`. Import SHALL include `model` and `allowed-tools`, with `tools` accepted as an alias. Agent `skills`, `mode`, `temperature` and per-agent `permissions` fields have no Devin custom-subagent equivalent and SHALL be reported `lossy` on export. An exported agent named `subagent_explore` or `subagent_general` SHALL be written but reported `lossy` because Devin skips a custom profile conflicting with a built-in profile. Devin `max-nesting` and other unknown agent frontmatter fields SHALL be reported `lossy` on import.

#### Scenario: Agent model preserved
- **GIVEN** an agent `reviewer` with `model: opus` and `tools: [Read, Grep]`
- **WHEN** exporting to `devin`
- **THEN** `.devin/agents/reviewer.md` has `model: opus`
- **AND** its `allowed-tools` contains `read` and `grep`

#### Scenario: Directory subagent imports
- **GIVEN** `.devin/agents/auditor/AGENT.md` with `name`, `description`, `model` and a body
- **WHEN** importing `devin`
- **THEN** the config holds an agent `auditor` with that description, model and body

#### Scenario: Agent skills reported
- **GIVEN** an agent with `skills: [review]`
- **WHEN** exporting to `devin`
- **THEN** the export item for that agent has status `lossy`
- **AND** its reason contains `skills`

#### Scenario: Lowercase directory agent imports
- **GIVEN** `.devin/agents/auditor/agent.md` with a body
- **WHEN** importing `devin`
- **THEN** the config holds an agent `auditor` with that body

#### Scenario: Built-in name reported
- **GIVEN** an agent named `subagent_explore`
- **WHEN** exporting to `devin`
- **THEN** the export item for that agent has status `lossy`
- **AND** its reason contains `built-in`

#### Scenario: Flat agent wins
- **GIVEN** `.devin/agents/auditor.md` and `.devin/agents/auditor/AGENT.md` with the same effective name
- **WHEN** importing `devin`
- **THEN** the flat-file agent imports
- **AND** the directory agent has status `dropped`

### Requirement: MCP servers use Devin keys
The system SHALL write MCP servers to `.devin/mcp_config.json` under `mcpServers`. A stdio server SHALL use `command`, `args` and `env`. An HTTP server SHALL use `url`, `transport: "http"` and `headers`. A server with `enabled: false` SHALL be written with `disabled: true`. Environment and header values SHALL have every `${VAR}` interpolation written as `${env:VAR}`, and every `${env:VAR}` interpolation SHALL import as `${VAR}`. A canonical value already containing literal `${env:VAR}` SHALL be written unchanged and reported `lossy` because Devin has no escaping that preserves it as a literal. The system SHALL import `.devin/mcp_config.json`, `.devin/mcp_config.local.json`, and the legacy `mcpServers` key in `.devin/config.json` and `.devin/config.local.json`; when no `.devin/` directory exists, it SHALL import the corresponding legacy `.cognition` files. Devin's startup migration moves a legacy `mcpServers` entry into the dedicated file at the same scope and replaces a same-named server there as a whole, so the effective native order SHALL be `.devin/config.local.json`, `.devin/mcp_config.local.json`, `.devin/config.json`, then `.devin/mcp_config.json`. A local file's server SHALL replace a project server of the same name as a whole. A server with `disabled: true` SHALL import with `enabled: false`. A server with `url` and no `transport` SHALL import as HTTP. A server whose `transport` is `sse` SHALL be reported `dropped` on import because the canonical schema has no SSE transport. Known Devin fields `disabledTools`, `oauthClientId`, `oauthClientSecret`, `oauthResource` and `oauthScopes`, any `${file:...}` value, and any unknown per-server field SHALL be reported `lossy` on import because the canonical schema cannot represent them.

#### Scenario: Remote server written
- **GIVEN** an http MCP server `docs` with url `https://x.example/mcp`
- **WHEN** exporting to `devin`
- **THEN** `mcpServers.docs.url` equals `https://x.example/mcp`
- **AND** `mcpServers.docs.transport` equals `http`
- **AND** `mcpServers.docs` has no `type` key

#### Scenario: Environment variable translated
- **GIVEN** a stdio server with `env: {TOKEN: "${TOKEN}"}`
- **WHEN** exporting to `devin`
- **THEN** the written value is `${env:TOKEN}`
- **AND** the export item for that server has status `exact`

#### Scenario: Literal env marker reported
- **GIVEN** a stdio server with `env: {TOKEN: "${env:TOKEN}"}`
- **WHEN** exporting to `devin`
- **THEN** the export item for that server has status `lossy`

#### Scenario: Local server wins
- **GIVEN** `.devin/mcp_config.json` defines `api` with command `project-cmd`
- **AND** `.devin/mcp_config.local.json` defines `api` with command `local-cmd`
- **WHEN** importing `devin`
- **THEN** the imported server `api` has command `local-cmd`

#### Scenario: SSE server dropped
- **GIVEN** `.devin/mcp_config.json` with a server whose `transport` is `sse`
- **WHEN** importing `devin`
- **THEN** an import item of kind `mcp` for that server has status `dropped`

#### Scenario: Legacy MCP key imports
- **GIVEN** `.devin/config.json` with an `mcpServers` entry `api`
- **WHEN** importing `devin`
- **THEN** the imported MCP servers include `api`

#### Scenario: Legacy key beats dedicated server
- **GIVEN** `.devin/mcp_config.json` defines `api` with command `dedicated`
- **AND** `.devin/config.json` defines `api` with command `legacy`
- **WHEN** importing `devin`
- **THEN** the imported server `api` has command `legacy`

### Requirement: Compatibility MCP schemas import
For `.mcp.json`, `.cursor/mcp.json` and Claude settings files, the system SHALL read the `mcpServers` map; a server with a URL or `type: "http"` SHALL import as HTTP, a server with `type: "sse"` SHALL be reported `dropped`, and a server with a command SHALL import as stdio. For `opencode.json`, the system SHALL read the direct `mcp` map; `type: "local"` SHALL import as stdio, with an array command split into executable and args and a string command imported as the executable with no args and reported `lossy`; `environment` SHALL import as `env`, `type: "remote"` SHALL import as HTTP with `url` and `headers`, and `enabled: false` SHALL import as `enabled: false`. For `.zed/settings.json`, the system SHALL read `context_servers`; `command`, `args` and `env` SHALL import as stdio fields, and `url` and `headers` SHALL import as HTTP fields. Provider-specific fields the canonical schema cannot represent SHALL be reported `lossy`.

#### Scenario: OpenCode local server imports
- **GIVEN** `opencode.json` with `mcp.api.type` equal to `local`, command `["run", "serve"]` and `environment.TOKEN` equal to `${TOKEN}`
- **WHEN** importing `devin`
- **THEN** the imported server `api` is stdio with command `run`, args `["serve"]` and that environment value

#### Scenario: OpenCode disabled server imports
- **GIVEN** `opencode.json` with `mcp.api.enabled` equal to false
- **WHEN** importing `devin`
- **THEN** the imported server `api` has `enabled` equal to false

#### Scenario: Zed server imports
- **GIVEN** `.zed/settings.json` with `context_servers.api.url` equal to `https://x.example/mcp`
- **WHEN** importing `devin`
- **THEN** the imported server `api` is HTTP with that URL

#### Scenario: Compatibility SSE dropped
- **GIVEN** `.mcp.json` with a server whose `type` is `sse`
- **WHEN** importing `devin`
- **THEN** an import item of kind `mcp` for that server has status `dropped`

### Requirement: MCP source precedence is preserved
When several project-level files define the same MCP server name, the importer SHALL use the first definition in this order: `.devin/config.local.json`, `.devin/mcp_config.local.json`, `.devin/config.json`, `.devin/mcp_config.json`, `.claude/settings.local.json`, `.claude/settings.json`, `.mcp.json`, `.cursor/mcp.json`, `opencode.json`, `.zed/settings.json`. When no `.devin/` directory exists, the corresponding `.cognition` files SHALL occupy the same native positions. Definitions shadowed by that precedence SHALL be reported `lossy` with a reason naming the winning source. A provider whose `read_config_from` key is false SHALL be skipped in this ordering; the ordering otherwise applies unchanged.

#### Scenario: Claude server beats Cursor
- **GIVEN** `.mcp.json` and `.cursor/mcp.json` both define server `api`
- **WHEN** importing `devin`
- **THEN** the imported server comes from `.mcp.json`
- **AND** the Cursor server is reported `lossy`

#### Scenario: Disabled source cannot win
- **GIVEN** `.devin/config.json` with `read_config_from.claude` equal to false
- **AND** `.mcp.json` and `.cursor/mcp.json` both define server `api`
- **WHEN** importing `devin`
- **THEN** the imported server comes from `.cursor/mcp.json`

### Requirement: Local secrets are omitted
When importing any project-local override file, including `.devin/*.local.json`, `.cognition/*.local.json` and `.claude/settings.local.json`, the system SHALL omit values whose object key or OAuth field name contains `token`, `secret`, `password`, `api_key`, `apikey` or `authorization`, matching case-insensitively. The omission SHALL be reported `lossy` and SHALL name the key, never the value. Non-sensitive fields in the same file and same server SHALL still import. This rule SHALL apply only to local override files; project files are shared configuration and SHALL import as written.

#### Scenario: Local token omitted
- **GIVEN** `.devin/mcp_config.local.json` defines server `github` with `env.GITHUB_TOKEN` equal to a secret and `env.PUBLIC` equal to `yes`
- **WHEN** importing `devin`
- **THEN** the imported server has `env.PUBLIC` equal to `yes`
- **AND** the imported server has no `GITHUB_TOKEN` value
- **AND** the import item reason names `GITHUB_TOKEN` and not the secret value

#### Scenario: Claude local token omitted
- **GIVEN** `.claude/settings.local.json` defines server `github` with `env.GITHUB_TOKEN` equal to a secret
- **WHEN** importing `devin`
- **THEN** the imported server has no `GITHUB_TOKEN` value

#### Scenario: Project token preserved
- **GIVEN** `.devin/mcp_config.json` defines server `github` with `env.GITHUB_TOKEN` equal to a secret
- **WHEN** importing `devin`
- **THEN** the imported server preserves that value

### Requirement: Permissions use Devin configuration
The system SHALL write representable permissions to `.devin/config.json` under `permissions.allow`, `permissions.ask` and `permissions.deny`, preserving every unrelated key already present in that file. An existing legacy `mcpServers` key SHALL be preserved when permissions are written and SHALL be reported `lossy` when exported MCP servers are also written, because Devin's startup migration can replace a same-named exported server. The system SHALL import `.devin/config.json` and `.devin/config.local.json`; when no `.devin/` directory exists, it SHALL import legacy `.cognition/config.json` and `.cognition/config.local.json`. Project-local rules SHALL import before project rules. When the same tool and pattern appear at both levels, only the project-local action SHALL import and the shadowed rule SHALL be reported `lossy`. Within one file, when the same normalized tool and pattern appear in several action lists, `deny` SHALL win over `ask` and `allow`, and `ask` SHALL win over `allow`; each shadowed rule SHALL be reported `lossy`. A bare `exec` rule or `Exec(*)` SHALL convert to canonical `Bash(*)`, `Exec(<prefix>)` SHALL convert to `Bash(<prefix>:*)`, `Read(<glob>)` to `Read(<glob>)`, and `Fetch(<pattern>)` to `WebFetch(<pattern>)`. A scoped Devin `Write(<glob>)` rule SHALL import as two canonical entries, `Edit(<glob>)` and `Write(<glob>)`, because it covers both operations; an exact glob of `**` SHALL normalize to canonical pattern `*`. Bare `read`, `edit`, `grep` and `glob` rules SHALL convert to the corresponding canonical tool with pattern `*`. An exact glob of `**` in any imported `Read` or `Write` rule SHALL normalize to canonical pattern `*`. MCP permission entries SHALL keep their `mcp__` spelling. A permission entry in a form this grammar does not cover SHALL be reported `dropped` on import.

#### Scenario: Deny rule written
- **GIVEN** a canonical permission `Bash(git push:*)` with action `deny`
- **WHEN** exporting to `devin`
- **THEN** `.devin/config.json` holds `Exec(git push)` in `permissions.deny`
- **AND** the export item has status `exact`

#### Scenario: Config keys survive
- **GIVEN** `.devin/config.json` already holds an unrelated key
- **WHEN** exporting a permission to `devin`
- **THEN** the written file still holds that key

#### Scenario: Exec prefix imports
- **GIVEN** `.devin/config.json` with `permissions.deny` containing `Exec(git push)`
- **WHEN** importing `devin`
- **THEN** the permission imports as tool `Bash`, pattern `git push:*`, action `deny`

#### Scenario: Write scope expands
- **GIVEN** `.devin/config.json` with `permissions.deny` containing `Write(.env*)`
- **WHEN** importing `devin`
- **THEN** the permissions include `Edit(.env*)` and `Write(.env*)`, both with action `deny`

#### Scenario: Fetch domain imports
- **GIVEN** `.devin/config.json` with `permissions.deny` containing `Fetch(domain:evil.test)`
- **WHEN** importing `devin`
- **THEN** the permission imports as tool `WebFetch`, pattern `domain:evil.test`, action `deny`

#### Scenario: Recursive write normalizes
- **GIVEN** `.devin/config.json` with `permissions.allow` containing `Write(**)`
- **WHEN** importing `devin`
- **THEN** the permissions include `Edit(*)` and `Write(*)`, both with action `allow`

#### Scenario: Local action shadows project
- **GIVEN** `.devin/config.json` denies `Exec(rm)`
- **AND** `.devin/config.local.json` allows `Exec(rm)`
- **WHEN** importing `devin`
- **THEN** the imported permission is an allow
- **AND** the project deny is reported `lossy`

#### Scenario: Deny shadows allow
- **GIVEN** `.devin/config.json` allows and denies `Exec(rm)`
- **WHEN** importing `devin`
- **THEN** the imported permission is a deny
- **AND** the allow is reported `lossy`

### Requirement: Permission export stays safe
A canonical `Bash(*)` rule SHALL convert to bare `exec`, and a `Bash(<prefix>:*)` rule SHALL convert to `Exec(<prefix>)`, both exactly. A `Bash` rule with any other pattern SHALL NOT be written as an allow. For action `deny` or `ask`, such a rule SHALL be broadened only to the first command token and reported `lossy`; if no command token can be identified, it SHALL be `blocked`. `Read` path rules SHALL convert exactly. `WebFetch(*)` SHALL convert to `Fetch(*)` exactly; other `WebFetch` rules SHALL convert exactly only for a `domain:` pattern or a pattern beginning `http://` or `https://`. Canonical `Read(*)`, `Edit(*)`, `Grep(*)` and `Glob(*)` rules SHALL convert to bare `read`, `edit`, `grep` and `glob` exactly. Canonical `Write(*)` rules SHALL use the scoped-write combination requirement rather than undocumented bare `write` syntax. MCP rules with pattern `*` SHALL convert exactly. A rule for any other tool or pattern SHALL be `dropped` when its action is `allow` and `blocked` when its action is `ask` or `deny`.

#### Scenario: Broad Bash allow exact
- **GIVEN** a canonical permission `Bash(*)` with action `allow`
- **WHEN** exporting to `devin`
- **THEN** `.devin/config.json` holds `exec` in `permissions.allow`
- **AND** the export item has status `exact`

#### Scenario: Patterned allow dropped
- **GIVEN** a canonical permission `Bash(git push *)` with action `allow`
- **WHEN** exporting to `devin`
- **THEN** the export item has status `dropped`
- **AND** no permission in `.devin/config.json` allows `git push`

#### Scenario: Patterned deny broadened
- **GIVEN** a canonical permission `Bash(rm -rf *)` with action `deny`
- **WHEN** exporting to `devin`
- **THEN** `.devin/config.json` holds `Exec(rm)` in `permissions.deny`
- **AND** the export item has status `lossy`
- **AND** its reason contains `every rm command`

#### Scenario: WebSearch allow dropped
- **GIVEN** a canonical permission `WebSearch(*)` with action `allow`
- **WHEN** exporting to `devin`
- **THEN** no `web_search` permission is written
- **AND** the export item has status `dropped`

#### Scenario: Unmappable deny blocked
- **GIVEN** a canonical permission `WebSearch(evil)` with action `deny`
- **WHEN** exporting to `devin`
- **THEN** the export item has status `blocked`
- **AND** the process exit code is `2`

### Requirement: Scoped write permissions combine safely
Devin `Write(<glob>)` controls both writing and editing. A pair of canonical `Edit(<glob>)` and `Write(<glob>)` rules with the same action and glob SHALL be written once as `Write(<glob>)` and reported `exact`, except that the pair's pattern `*` SHALL be written as `Write(**)` because Devin's single-star glob does not cross directories. When only one of the two canonical tools has a scoped rule, an `allow` SHALL be `dropped` because writing it would also grant the other operation, while a `deny` or `ask` SHALL be written as `Write(<glob>)` and reported `lossy` because it also covers the other operation. A singleton canonical `Write(*)` rule SHALL be treated as the pair case for normalization: a `deny` or `ask` SHALL be written as `Write(**)` and reported `lossy`, and an `allow` SHALL be `dropped`. A singleton `Edit(*)` rule of any action SHALL use the exact bare `edit` form instead. On import, an exact `Write(**)` rule SHALL normalize to canonical pattern `*`.

#### Scenario: Matching pair exact
- **GIVEN** canonical `Edit(src/**)` and `Write(src/**)` permissions both with action `allow`
- **WHEN** exporting to `devin`
- **THEN** `.devin/config.json` holds one `Write(src/**)` entry
- **AND** both export items have status `exact`

#### Scenario: Write-only allow dropped
- **GIVEN** a canonical `Write(src/**)` permission with action `allow` and no matching `Edit(src/**)` permission
- **WHEN** exporting to `devin`
- **THEN** the export item has status `dropped`

#### Scenario: Edit-only deny broadened
- **GIVEN** a canonical `Edit(.env*)` permission with action `deny` and no matching `Write(.env*)` permission
- **WHEN** exporting to `devin`
- **THEN** `.devin/config.json` holds `Write(.env*)` in `permissions.deny`
- **AND** the export item has status `lossy`

#### Scenario: Write-all pair uses scoped form
- **GIVEN** canonical `Edit(*)` and `Write(*)` permissions both with action `allow`
- **WHEN** exporting to `devin`
- **THEN** `.devin/config.json` holds `Write(**)` in `permissions.allow`
- **AND** `.devin/config.json` does not hold bare `write`

#### Scenario: Write-all singleton normalized
- **GIVEN** a canonical `Write(*)` permission with action `deny` and no matching `Edit(*)` permission
- **WHEN** exporting to `devin`
- **THEN** `.devin/config.json` holds `Write(**)` in `permissions.deny`
- **AND** the export item has status `lossy`

### Requirement: Devin hook dialect represented
The canonical hook schema SHALL accept dialect `devin` in addition to `claude` and `copilot`. The Devin exporter SHALL write a `devin`-dialect hook directly when `failClosed` is absent or false and `args` is absent or empty, with its event, matcher, command and timeout preserved. When `failClosed` is true or `args` is present, the exporter SHALL use a generated pass-through wrapper that supplies the arguments and, for `failClosed`, turns a failing command into `decision: "block"`. It SHALL write a Claude-dialect hook through a generated translation wrapper. It SHALL report a Copilot-dialect hook through the shared hook-status rule: an ordinary event SHALL be `dropped`, and a guardrail event SHALL be `blocked`. Exporters that accept only Claude hooks SHALL report a `devin` dialect rather than treating it as Claude or Copilot.

#### Scenario: Devin hook direct
- **GIVEN** a hook `{event: "PreToolUse", matcher: "exec", command: "./devin-guard.sh", dialect: "devin"}`
- **WHEN** exporting to `devin`
- **THEN** `.devin/hooks.v1.json` holds command `./devin-guard.sh`
- **AND** no wrapper is generated for it
- **AND** the export item has status `exact`

#### Scenario: Copilot rejects Devin
- **GIVEN** a hook with dialect `devin`
- **WHEN** exporting to `copilot`
- **THEN** the export item reason names dialect `devin`

#### Scenario: Copilot guard blocked
- **GIVEN** a Copilot-dialect hook on `PreToolUse`
- **WHEN** exporting to `devin`
- **THEN** the export item has status `blocked`
- **AND** the process exit code is `2`

### Requirement: Claude hooks use translation wrappers
The system SHALL write each exported Claude-dialect hook to `.devin/hooks.v1.json` as a command entry that runs a generated wrapper in `.devin/hooks/`. The entry SHALL use the hook event name supported by Devin and, for a tool event, a matcher matching exactly the Devin tool names that translate to canonical tools matched by the source matcher. The generated wrapper SHALL enforce the original matcher against the canonical tool name before running the source command. A non-tool event SHALL be written without a matcher because Devin does not apply matchers there; a source matcher on such an event SHALL be reported `lossy`. The hook timeout SHALL be written on the entry; for a timed `failClosed` hook, the entry timeout SHALL be one second longer than the source timeout so the wrapper can print its own block decision when the child times out. The wrapper metadata SHALL preserve the source command, event, matcher, `args`, timeout and `failClosed`. The system SHALL preserve unrelated existing keys and hand-written entries in `.devin/hooks.v1.json` when adding generated entries.

#### Scenario: Shell guard written
- **GIVEN** a hook `{event: "PreToolUse", matcher: "Bash", command: "./guard.sh"}`
- **WHEN** exporting to `devin`
- **THEN** `.devin/hooks.v1.json` holds a `PreToolUse` entry whose command runs a `.devin/hooks/*.mjs` wrapper
- **AND** the export item for `PreToolUse` is not `blocked`

#### Scenario: File matcher broadened
- **GIVEN** a hook with matcher `Write|Edit`
- **WHEN** exporting to `devin`
- **THEN** the written matcher matches `write`, `edit` and `apply_patch`
- **AND** the export item has status `lossy`

#### Scenario: Existing hooks survive
- **GIVEN** `.devin/hooks.v1.json` already holds a hand-written `SessionEnd` entry
- **WHEN** exporting a `PreToolUse` hook to `devin`
- **THEN** the written file still holds that `SessionEnd` entry

### Requirement: Hook wrapper translates payloads
A generated hook wrapper SHALL read the Devin JSON on stdin, run the source command with Claude-shaped JSON on its stdin, and print only Devin-documented output fields. The Claude JSON SHALL carry `hook_event_name`, `session_id`, `tool_name`, `tool_input` and `cwd`. It SHALL pass through same-named event fields `tool_response`, `prompt`, `stop_hook_active`, `source` and `reason` when Devin supplies them. The wrapper SHALL set `CLAUDE_PROJECT_DIR` to the project directory and run the source command there. Tool names SHALL translate as `exec`↔`Bash`, `read`↔`Read`, `write`↔`Write`, `edit`↔`Edit`, `apply_patch`→`Edit`, `grep`↔`Grep`, `glob`↔`Glob`, `webfetch`↔`WebFetch`, `web_search`↔`WebSearch`, `notebook_read`↔`NotebookRead` and `notebook_edit`↔`NotebookEdit`; MCP tool names SHALL pass unchanged. A matcher targeting `Write` or `Edit` SHALL also match `apply_patch`, and the hook SHALL be reported `lossy` because Devin's patch tool does not preserve Claude's write/edit distinction. The wrapper SHALL exit `0` in every case. A source command exceeding its timeout SHALL count as a failure; for `failClosed`, the wrapper SHALL print `decision: "block"` rather than letting Devin's outer hook timeout swallow that decision. The wrapper SHALL print nothing, rather than `{}`, when a command expresses no opinion. A source exit `2` or a Claude `hookSpecificOutput.permissionDecision` of `deny` SHALL print `decision: "block"`; `allow` SHALL print `decision: "approve"`; `ask` SHALL print nothing. Every exported `PreToolUse` or `PermissionRequest` wrapper SHALL be reported `lossy` because Devin has no force-ask hook decision. `hookSpecificOutput.additionalContext` and `hookSpecificOutput.updatedInput` SHALL pass through.

#### Scenario: Shell payload translated
- **GIVEN** a `PreToolUse` wrapper for command `cat`
- **WHEN** the wrapper receives `tool_name: "exec"` and `tool_input.command: "git push"`
- **THEN** the source command receives `tool_name: "Bash"` and `tool_input.command: "git push"`

#### Scenario: Exit two blocks
- **GIVEN** a source command that exits `2` printing `no pushes` on stderr
- **WHEN** the wrapper handles a `PreToolUse` payload
- **THEN** stdout is JSON with `decision: "block"` and `reason: "no pushes"`
- **AND** the wrapper exits `0`

#### Scenario: Silence stays silent
- **GIVEN** a source command that exits `0` with empty stdout
- **WHEN** the wrapper handles a `PreToolUse` payload
- **THEN** the wrapper prints nothing and exits `0`

#### Scenario: Context passes through
- **GIVEN** a source command printing `{"hookSpecificOutput":{"additionalContext":"hello"}}`
- **WHEN** the wrapper handles a `SessionStart` payload
- **THEN** stdout has `hookSpecificOutput.additionalContext` equal to `hello`

#### Scenario: Failure blocks closed
- **GIVEN** a `failClosed` source command that exits `1`
- **WHEN** the wrapper handles a `PreToolUse` payload
- **THEN** stdout has `decision: "block"`

#### Scenario: Timeout blocks closed
- **GIVEN** a `failClosed` source command that exceeds its timeout
- **WHEN** the wrapper handles a `PreToolUse` payload
- **THEN** stdout has `decision: "block"`
- **AND** the wrapper exits `0`

### Requirement: Hook events map safely
For Claude-dialect hooks, the system SHALL support `PreToolUse`, `PostToolUse`, `PermissionRequest`, `UserPromptSubmit`, `Stop`, `PreCompact`, `SessionStart` and `SessionEnd`. `PostToolUse` SHALL be reported `lossy` because Devin's `tool_response` shape is not Claude's tool response shape. `PreCompact` SHALL be reported `lossy` because Devin supplies context-size fields rather than Claude's compaction fields. The guardrail events SHALL be `PreToolUse`, `PermissionRequest` and `UserPromptSubmit`. The system SHALL report a hook on `Notification`, `SubagentStart`, `SubagentStop` or `PostToolUseFailure` as `dropped`; an unwritable hook on a guardrail event SHALL be reported `blocked`. For `devin`-dialect hooks, the system SHALL additionally support `PostCompaction` and `SessionTitle`. Devin-only events SHALL NOT be invented during export of another dialect.

#### Scenario: Notification dropped
- **GIVEN** a hook on `Notification`
- **WHEN** exporting to `devin`
- **THEN** the export item has status `dropped`

#### Scenario: Permission guard written
- **GIVEN** a hook on `PermissionRequest`
- **WHEN** exporting to `devin`
- **THEN** the export item is not `blocked`
- **AND** `.devin/hooks.v1.json` holds a `PermissionRequest` entry

#### Scenario: PostToolUse lossy
- **GIVEN** a hook on `PostToolUse`
- **WHEN** exporting to `devin`
- **THEN** the export item has status `lossy`
- **AND** its reason contains `tool_response`

#### Scenario: Devin-only event direct
- **GIVEN** a `devin`-dialect hook on `SessionTitle`
- **WHEN** exporting to `devin`
- **THEN** `.devin/hooks.v1.json` holds a `SessionTitle` entry
- **AND** the export item has status `exact`

### Requirement: Devin hook files import
The system SHALL read `.devin/hooks.v1.json`, hooks under the `hooks` key of `.devin/config.json` and `.devin/config.local.json`, and project `.claude/settings.json` and `.claude/settings.local.json` hook files when Claude import is enabled. Legacy `.cognition` hook files SHALL NOT be imported because the installed Devin hook documentation does not list them and hooks were introduced after the `.cognition` rename. A generated harnessport wrapper SHALL import as its original hook with the original event, matcher, command, `args`, timeout and `failClosed`. Any other Devin command hook SHALL import with dialect `devin`, preserving its event, matcher, command and timeout. A matcher list SHALL import as a regex alternation matching any list entry. Identical hook entries within the native Devin hook sources SHALL import once. Hook entries of type `prompt` SHALL be reported `dropped` on import.

#### Scenario: Hook round-trips
- **GIVEN** a Claude `PreToolUse` hook with matcher `Bash` and command `./guard.sh`
- **WHEN** exporting to `devin` and importing the result
- **THEN** the imported hook has event `PreToolUse`, matcher `Bash` and command `./guard.sh`

#### Scenario: Native hook imports
- **GIVEN** `.devin/hooks.v1.json` with a hand-written `PreToolUse` command hook matching `exec`
- **WHEN** importing `devin`
- **THEN** the imported hook has dialect `devin`, matcher `exec` and the same command

#### Scenario: Claude hook imports
- **GIVEN** `.claude/settings.json` with a `PreToolUse` hook matching `Bash`
- **WHEN** importing `devin`
- **THEN** the imported hook has no `devin` dialect and keeps matcher `Bash`

#### Scenario: Matcher list imports
- **GIVEN** a Devin hook whose matcher is `["exec", "edit"]`
- **WHEN** importing `devin`
- **THEN** the imported matcher matches both `exec` and `edit`

### Requirement: Formatters run after edits
The system SHALL write each shell-free formatter as a `PostToolUse` command in `.devin/hooks.v1.json` that runs a generated runner reading the edited path from `tool_input.file_path`, under a matcher matching `edit`, `write` and `apply_patch`. A formatter whose command or glob contains shell syntax SHALL be reported `dropped`. The system SHALL import such a generated command back as a formatter.

#### Scenario: Formatter round-trips
- **GIVEN** a formatter `{glob: "*.py", command: "ruff format"}`
- **WHEN** exporting to `devin` and importing the result
- **THEN** the imported config holds the formatter `*.py` with command `ruff format`
- **AND** the export item has status `exact`

#### Scenario: Shell formatter dropped
- **GIVEN** a formatter with command `black . && isort .`
- **WHEN** exporting to `devin`
- **THEN** the export item has status `dropped`

### Requirement: Every conversion path verifies
For every ordered pair of registered harnesses, `verify` SHALL report no loss that the conversion called `exact`. With seven registered harnesses there SHALL be 42 ordered pairs.

#### Scenario: All conversion paths
- **WHEN** converting each harness fixture to every other harness and reading the result back
- **THEN** there are 42 ordered pairs
- **AND** none reports an unaccounted loss

### Requirement: Existing exports stay unchanged
The system SHALL leave the output of every non-Devin converter unchanged for every existing fixture.

#### Scenario: Cursor runner unchanged
- **WHEN** exporting a formatter to `cursor`
- **THEN** the written `harnessport-format.mjs` is byte-identical to the output before this change
