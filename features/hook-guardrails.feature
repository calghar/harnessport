Feature: hook-guardrails

  # Requirement: A guardrail a target cannot write or enforce is blocked
  # A guardrail is a hook whose `event` is one of `PreToolUse`, `PermissionRequest` or `UserPromptSubmit`. When an exporter does not write a hook, it SHALL report the hook as `blocked` if the hook is a guardrail, and as `dropped` otherwise. A `blocked` item makes `harnessport convert` exit `2` (`src/index.ts:135-139`). A `dropped` item leaves the exit code unchanged. The item has kind `hook`, name equal to the hook `event`, and a reason naming the target and the limitation.

  @requirement_a_guardrail_a_target_cannot_write_or_enforce_is_blocked
  Scenario: A claude PreToolUse hook exported to opencode is blocked
    Given a canonical config holding a hook `{event: "PreToolUse", matcher: "Bash", command: "./guard.sh"}`
    When converting from claude to opencode
    Then the item of kind `hook` named `PreToolUse` has status `blocked`
    And its reason names `tool.execute.before`
    And the process exits `2`

  @requirement_a_guardrail_a_target_cannot_write_or_enforce_is_blocked
  Scenario: A claude PostToolUse hook exported to opencode is dropped
    Given a canonical config holding only a hook `{event: "PostToolUse", matcher: "Bash", command: "./log.sh"}`
    When converting from claude to opencode
    Then the item of kind `hook` named `PostToolUse` has status `dropped`
    And the process exits `0`

  @requirement_a_guardrail_a_target_cannot_write_or_enforce_is_blocked
  Scenario: Formatters on opencode are unchanged
    Given a canonical config holding one formatter `{glob: "*.ts", command: "prettier --write"}` and one PostToolUse hook
    When exporting to opencode
    Then the emitted `opencode.json` carries the same `formatter` key as before this change
    And the item of kind `formatter` has status `exact`

  # Requirement: A hook written for another dialect is not exported as if it were Claude-shaped
  # Each hook has a dialect: the stdin and stdout contract its command expects. A hook without a dialect has dialect `claude`. A Copilot hook imported from a camelCase event key has dialect `copilot` and is imported under the Claude event name (`preToolUse` to `PreToolUse`, `postToolUse` to `PostToolUse`, `userPromptSubmitted` to `UserPromptSubmit`, `sessionStart` to `SessionStart`, `sessionEnd` to `SessionEnd`, `agentStop` to `Stop`, `preCompact` to `PreCompact`, `subagentStop` to `SubagentStop`). `errorOccurred` keeps its name and is not a guardrail. An exporter whose target does not accept the hook's dialect SHALL report a guardrail as `blocked`. A non-guardrail hook of an unaccepted dialect SHALL NOT be written and SHALL be reported `dropped`, with a reason naming the dialect. Claude, Cursor, Codex and Antigravity accept `claude`; Copilot accepts `claude` and `copilot`; Devin accepts `claude` and `devin`.

  @requirement_a_hook_written_for_another_dialect_is_not_exported_as_if_it_were_claude_shaped
  Scenario: A copilot camelCase preToolUse hook exported to claude is blocked
    Given `.github/hooks/hooks.json` holding `{version: 1, hooks: {preToolUse: [{type: "command", bash: "./guard.sh"}]}}`
    When converting from copilot to claude
    Then the imported hook has event `PreToolUse` and dialect `copilot`
    And the export item of kind `hook` named `PreToolUse` has status `blocked`
    And `.claude/settings.json` holds no entry for `./guard.sh`

  @requirement_a_hook_written_for_another_dialect_is_not_exported_as_if_it_were_claude_shaped
  Scenario: A copilot camelCase hook round-trips to copilot under its camelCase key
    Given `.github/hooks/hooks.json` holding `{version: 1, hooks: {postToolUse: [{type: "command", bash: "./log.sh"}]}}`
    When converting from copilot to copilot into a new directory
    Then the emitted `.github/hooks/hooks.json` has key `hooks.postToolUse` holding `bash: "./log.sh"`

  @requirement_a_hook_written_for_another_dialect_is_not_exported_as_if_it_were_claude_shaped
  Scenario: A copilot PascalCase PreToolUse hook exported to claude is exact
    Given `.github/hooks/hooks.json` holding `{PreToolUse: [{type: "command", bash: "./scripts/guard.sh"}]}` with no `version` key
    When converting from copilot to claude
    Then the imported hook has no dialect
    And `.claude/settings.json` holds `hooks.PreToolUse[0].hooks[0].command` equal to `./scripts/guard.sh`

  # Requirement: Claude hook fields are carried or reported on import
  # The Claude importer SHALL read, for each handler in `.claude/settings.json` `hooks`, the fields `type`, `command`, `args`, `timeout`, `onFailure` and `if`. It SHALL carry `onFailure: "block"` as `failClosed: true`, `timeout` as `timeout` in seconds, and `args` as `args`. The Claude exporter SHALL write `failClosed: true` back as `onFailure: "block"`, and SHALL write `timeout` and `args` unchanged. A handler with an `if` field SHALL import without it, with an import item of status `lossy` whose reason states that the hook now fires on every matcher hit. A handler whose `type` is not `command` SHALL NOT be imported as a hook. It SHALL produce an import item of status `blocked` for a guardrail and `dropped` otherwise, with a reason naming the `type`. A handler with no `type` SHALL be treated as `command`. An `onFailure` value other than `block` SHALL import with `failClosed` absent.

  @requirement_claude_hook_fields_are_carried_or_reported_on_import
  Scenario: A handler with no type imports as a command hook
    Given `.claude/settings.json` holding a PreToolUse handler `{command: "./guard.sh", onFailure: "continue"}` with no `type`
    When importing from claude
    Then the canonical config holds a hook `{event: "PreToolUse", command: "./guard.sh"}` with no `failClosed`

  @requirement_claude_hook_fields_are_carried_or_reported_on_import
  Scenario: onFailure, timeout and args round-trip from claude to claude
    Given `.claude/settings.json` holding `hooks.PreToolUse[0] = {matcher: "Bash", hooks: [{type: "command", command: "guard", args: ["--strict"], timeout: 10, onFailure: "block"}]}`
    When converting from claude to claude into a new directory
    Then the emitted `.claude/settings.json` holds that handler with `args: ["--strict"]`, `timeout: 10` and `onFailure: "block"`
    And the item of kind `hook` named `PreToolUse` has status `exact`

  @requirement_claude_hook_fields_are_carried_or_reported_on_import
  Scenario: An if condition is reported lossy
    Given `.claude/settings.json` holding a PreToolUse handler `{type: "command", command: "./guard.sh", if: "Bash(rm *)"}`
    When importing from claude
    Then an import item of kind `hook` named `PreToolUse` has status `lossy`
    And its reason states that the hook fires on every matcher hit

  @requirement_claude_hook_fields_are_carried_or_reported_on_import
  Scenario: An http guardrail is blocked on import and not written with an empty command
    Given `.claude/settings.json` holding a PreToolUse handler `{type: "http", url: "https://example.test/hook"}`
    When converting from claude to copilot
    Then an import item of kind `hook` named `PreToolUse` has status `blocked` and its reason names `http`
    And the canonical config holds no hook with an undefined `command`
    And the process exits `2`

  @requirement_claude_hook_fields_are_carried_or_reported_on_import
  Scenario: A prompt hook on a non-guardrail event is dropped on import
    Given `.claude/settings.json` holding a Stop handler `{type: "prompt", prompt: "check"}`
    When importing from claude
    Then an import item of kind `hook` named `Stop` has status `dropped`

  @requirement_claude_hook_fields_are_carried_or_reported_on_import
  Scenario: A plain command hook is emitted unchanged
    Given a canonical config holding a hook `{event: "PreToolUse", matcher: "Bash", command: "./guard.sh"}` with no other field
    When exporting to claude into a new directory
    Then `.claude/settings.json` holds `hooks.PreToolUse[0]` equal to `{hooks: [{type: "command", command: "./guard.sh"}], matcher: "Bash"}`

  # Requirement: Existing Claude settings are not removed or rewritten
  # An export SHALL NOT change the bytes of an existing `.claude/settings.json` or `.claude/settings.local.json` unless `--force` is given. With `--force` the previous file is kept as `<path>.bak`, as `writeIfNotDry` does today (`src/utils.ts:281-322`).

  @requirement_existing_claude_settings_are_not_removed_or_rewritten
  Scenario: Converting from claude to cursor in place leaves the Claude files unchanged
    Given a directory holding `.claude/settings.json` with a PreToolUse `Bash` guardrail and `.claude/settings.local.json` with a `deny` permission
    When converting from claude to cursor with no `--target`
    Then both files are byte-identical to their content before the run

  @requirement_existing_claude_settings_are_not_removed_or_rewritten
  Scenario: Exporting to claude over a different settings file is blocked
    Given a target directory holding a `.claude/settings.json` whose content differs from what the export would write
    When converting from copilot to claude into that directory without `--force`
    Then the file is byte-identical to its content before the run
    And an item names that path with status `blocked`

  # Requirement: Copilot hooks file has the documented shape and keeps matcher and timeout
  # The Copilot exporter SHALL write `.github/hooks/hooks.json` as `{version: 1, hooks: {<Event>: [<entry>]}}`. A hook of dialect `claude` is keyed by its Claude event name. A hook of dialect `copilot` is keyed by its Copilot camelCase name. Each entry is `{type: "command", bash, matcher?, timeoutSec?}`, with `timeoutSec` equal to the hook `timeout`. For `PreToolUse` the Claude matcher is written unchanged. PascalCase PreToolUse accepts Claude and runtime tool names (Copilot reference). Matcher translation applies only to hooks of dialect `claude`. A `copilot`-dialect matcher is written unchanged. For a `claude`-dialect `PostToolUse` hook each `|` token is translated to Copilot runtime names: `Bash` to `bash|powershell`, `Edit` to `edit|str_replace_editor|apply_patch`, `Write` to `create`, `Read` to `view`, `Grep` to `grep|rg`, `Glob` to `glob`, `WebFetch` to `web_fetch`. A `PostToolUse` matcher with any other token SHALL be reported `dropped`. A `UserPromptSubmit` or `PermissionRequest` guardrail SHALL be reported `blocked`. A guardrail with `failClosed: true` SHALL be reported `blocked` on Copilot. A non-guardrail hook with `failClosed` SHALL be reported `lossy`. A hook with `args` SHALL be reported `blocked` if the hook is a guardrail, otherwise `dropped`, as the first requirement defines, because `bash` holds one shell string. A PreToolUse hook of dialect `claude` written to Copilot SHALL be reported `lossy`. The reason SHALL state that Copilot reads top-level `permissionDecision` and not nested `hookSpecificOutput`, so a Claude JSON deny is not enforced, and that exit `0` with no output counts as allow. This applies to every `claude`-dialect PreToolUse export, because harnessport cannot read which way a script denies. `blocked` outranks `lossy` when both apply. The importer SHALL read both the `{version, hooks}` form and the bare form, and SHALL read `matcher` and `timeoutSec` (or `timeout`).

  @requirement_copilot_hooks_file_has_the_documented_shape_and_keeps_matcher_and_timeout
  Scenario: The copilot file has the version wrapper
    Given a canonical config holding a hook `{event: "PreToolUse", matcher: "Bash", command: "./guard.sh", timeout: 10}`
    When converting from claude to copilot into a new directory
    Then `.github/hooks/hooks.json` parses to an object with `version: 1` and a `hooks` object
    And `hooks.PreToolUse[0]` equals `{type: "command", bash: "./guard.sh", matcher: "Bash", timeoutSec: 10}`

  @requirement_copilot_hooks_file_has_the_documented_shape_and_keeps_matcher_and_timeout
  Scenario: A copilot PostToolUse matcher is translated to runtime names
    Given a canonical config holding a hook `{event: "PostToolUse", matcher: "Edit|Write", command: "./log.sh"}`
    When converting from claude to copilot into a new directory
    Then `hooks.PostToolUse[0].matcher` contains `edit` and `create`

  @requirement_copilot_hooks_file_has_the_documented_shape_and_keeps_matcher_and_timeout
  Scenario: A copilot postToolUse matcher survives a copilot round trip
    Given `.github/hooks/hooks.json` holding `{version: 1, hooks: {postToolUse: [{type: "command", bash: "./log.sh", matcher: "edit|create"}]}}`
    When converting from copilot to copilot into a new directory
    Then `hooks.postToolUse[0].matcher` in the emitted file equals `edit|create`

  @requirement_copilot_hooks_file_has_the_documented_shape_and_keeps_matcher_and_timeout
  Scenario: A claude PreToolUse hook exported to copilot is lossy
    Given a canonical config holding a hook `{event: "PreToolUse", matcher: "Bash", command: "./guard.sh"}`
    When converting from claude to copilot
    Then the item of kind `hook` named `PreToolUse` has status `lossy`
    And its reason contains `hookSpecificOutput`

  @requirement_copilot_hooks_file_has_the_documented_shape_and_keeps_matcher_and_timeout
  Scenario: A failClosed guardrail exported to copilot is blocked
    Given a canonical config holding a hook `{event: "PreToolUse", matcher: "Bash", command: "./guard.sh", failClosed: true}`
    When converting from claude to copilot
    Then the item of kind `hook` named `PreToolUse` has status `blocked`
    And the process exits `2`

  @requirement_copilot_hooks_file_has_the_documented_shape_and_keeps_matcher_and_timeout
  Scenario: A PermissionRequest guardrail exported to copilot is blocked
    Given a canonical config holding a hook `{event: "PermissionRequest", command: "./perm.sh"}`
    When converting from claude to copilot
    Then the item of kind `hook` named `PermissionRequest` has status `blocked`

  @requirement_copilot_hooks_file_has_the_documented_shape_and_keeps_matcher_and_timeout
  Scenario: A PostToolUse matcher with an unknown token is dropped
    Given a canonical config holding a hook `{event: "PostToolUse", matcher: "NotebookEdit", command: "./log.sh"}`
    When converting from claude to copilot
    Then the item of kind `hook` named `PostToolUse` has status `dropped`
    And the process exits `0`

  @requirement_copilot_hooks_file_has_the_documented_shape_and_keeps_matcher_and_timeout
  Scenario: A UserPromptSubmit guardrail exported to copilot is blocked
    Given a canonical config holding a hook `{event: "UserPromptSubmit", command: "./prompt.sh"}`
    When converting from claude to copilot
    Then the item of kind `hook` named `UserPromptSubmit` has status `blocked`
    And its reason states that Copilot drops the output of config-file `userPromptSubmitted` hooks

  @requirement_copilot_hooks_file_has_the_documented_shape_and_keeps_matcher_and_timeout
  Scenario: An exec-form guardrail exported to copilot is blocked
    Given a canonical config holding a hook `{event: "PreToolUse", matcher: "Bash", command: "guard", args: ["--strict"]}`
    When converting from claude to copilot
    Then the item of kind `hook` named `PreToolUse` has status `blocked`

  @requirement_copilot_hooks_file_has_the_documented_shape_and_keeps_matcher_and_timeout
  Scenario: A copilot file written by 0.2.1 still imports
    Given `tests/fixtures/copilot-project/.github/hooks/hooks.json` in the bare form `{PreToolUse: [{type: "command", bash: "./scripts/guard.sh"}]}`
    When importing from copilot
    Then the canonical config holds one hook `{event: "PreToolUse", command: "./scripts/guard.sh"}`

  # Requirement: Codex hooks report matchers and fail-closed settings they cannot honour
  # The Codex exporter SHALL write a hook only when every `|` token of its matcher is `Bash`, or the matcher is `*`, empty or absent. A hook the exporter does not write SHALL be reported `blocked` if the hook is a guardrail, otherwise `dropped`, as the first requirement defines. The exporter does not write a hook with any other token (the reason names the token), with `failClosed: true` (because no Codex fail-closed field is verified), or with `args`. A written hook with a `timeout` SHALL be reported `lossy`, because no Codex timeout field is verified.

  @requirement_codex_hooks_report_matchers_and_fail_closed_settings_they_cannot_honour
  Scenario: A codex Edit|Write guardrail is blocked
    Given a canonical config holding a hook `{event: "PreToolUse", matcher: "Edit|Write", command: "./guard.sh"}`
    When converting from claude to codex
    Then the item of kind `hook` named `PreToolUse` has status `blocked`
    And its reason names `Edit`

  @requirement_codex_hooks_report_matchers_and_fail_closed_settings_they_cannot_honour
  Scenario: A codex failClosed guardrail is blocked
    Given a canonical config holding a hook `{event: "PreToolUse", matcher: "Bash", command: "./guard.sh", failClosed: true}`
    When converting from claude to codex
    Then the item of kind `hook` named `PreToolUse` has status `blocked`

  @requirement_codex_hooks_report_matchers_and_fail_closed_settings_they_cannot_honour
  Scenario: A codex Bash hook is emitted unchanged
    Given a canonical config holding a hook `{event: "PreToolUse", matcher: "Bash", command: "./guard.sh"}`
    When converting from claude to codex into a new directory
    Then `.codex/hooks.json` equals `{hooks: {PreToolUse: [{matcher: "Bash", hooks: [{type: "command", command: "./guard.sh"}]}]}}`
    And the item of kind `hook` named `PreToolUse` has status `exact`

  # Requirement: The Claude formatter reads the edited file path from stdin
  # The Claude exporter SHALL write each formatter as a `PostToolUse` handler with matcher `Edit|Write|MultiEdit` and command `node "$CLAUDE_PROJECT_DIR/.claude/hooks/harnessport-format.mjs" "<glob>" <formatter command>`. It SHALL write the runner `.claude/hooks/harnessport-format.mjs`. The runner reads stdin JSON, takes `tool_input.file_path`, and runs the formatter command split on whitespace with that path as the last argument, without a shell. It exits `0` without running anything when `file_path` is absent. The runner SHALL exit `0` without running the formatter when the path does not match the formatter `glob`. The formatter's non-zero exit SHALL be the runner's exit. An existing `.claude/hooks/harnessport-format.mjs` with different content SHALL be reported `blocked` unless `--force` is given. The importer SHALL treat a `PostToolUse` handler whose command contains the marker string `harnessport-format.mjs` as a formatter, whose glob is the first argument after the runner path and whose command is the text after the glob. A handler matching the earlier `$FILEPATH` form SHALL still import as a formatter. A formatter command or glob containing any of `"`, `'`, `|`, `&`, `;`, `$`, `<`, `>` or a backtick SHALL be reported `dropped`.

  @requirement_the_claude_formatter_reads_the_edited_file_path_from_stdin
  Scenario: A formatter exported to claude uses the runner
    Given a canonical config holding a formatter `{glob: "*.ts", command: "biome format --write"}`
    When converting from opencode to claude into a new directory
    Then `.claude/settings.json` holds `hooks.PostToolUse[0].hooks[0].command` equal to `node "$CLAUDE_PROJECT_DIR/.claude/hooks/harnessport-format.mjs" "*.ts" biome format --write`
    And `hooks.PostToolUse[0].matcher` equals `Edit|Write|MultiEdit`
    And the file `.claude/hooks/harnessport-format.mjs` exists

  @requirement_the_claude_formatter_reads_the_edited_file_path_from_stdin
  Scenario: The runner passes the file path from stdin
    Given the emitted `.claude/hooks/harnessport-format.mjs` with glob `*.ts` and a formatter command `node record.mjs` that writes its last argument to a file
    When the runner is run with stdin `{"tool_input": {"file_path": "/tmp/x/a.ts"}}`
    Then the recorded argument equals `/tmp/x/a.ts`
    And the runner exits `0`

  @requirement_the_claude_formatter_reads_the_edited_file_path_from_stdin
  Scenario: A formatter skips a non-matching path
    Given the emitted runner with glob `*.ts` and a formatter command that writes a file when run
    When the runner is run with stdin `{"tool_input": {"file_path": "/tmp/x/a.py"}}`
    Then no file is written
    And the runner exits `0`

  @requirement_the_claude_formatter_reads_the_edited_file_path_from_stdin
  Scenario: The runner does nothing without a file path
    Given the emitted runner and a formatter command that writes a file when run
    When the runner is run with stdin `{"tool_input": {}}`
    Then no file is written
    And the runner exits `0`

  @requirement_the_claude_formatter_reads_the_edited_file_path_from_stdin
  Scenario: A runner command imports back as a formatter
    Given `.claude/settings.json` written by the first scenario
    When importing from claude
    Then the canonical config holds one formatter with glob `*.ts` and command `biome format --write`
    And holds no hook whose command contains `harnessport-format.mjs`

  @requirement_the_claude_formatter_reads_the_edited_file_path_from_stdin
  Scenario: A legacy $FILEPATH formatter still imports
    Given `.claude/settings.json` holding a PostToolUse handler `{matcher: "Edit|Write|MultiEdit", hooks: [{type: "command", command: "prettier --write $FILEPATH"}]}`
    When importing from claude
    Then the canonical config holds one formatter with command `prettier --write`

  @requirement_the_claude_formatter_reads_the_edited_file_path_from_stdin
  Scenario: A formatter with shell syntax is dropped
    Given a canonical config holding a formatter `{glob: "*.py", command: "ruff format && ruff check --fix"}`
    When exporting to claude
    Then the item of kind `formatter` has status `dropped` and its reason names the `&` character

  @requirement_the_claude_formatter_reads_the_edited_file_path_from_stdin
  Scenario: A differing runner file is blocked without force
    Given a target directory holding `.claude/hooks/harnessport-format.mjs` whose content differs from the runner the export would write
    When exporting a formatter to claude into that directory without `--force`
    Then the file is byte-identical to its content before the run
    And an item names `.claude/hooks/harnessport-format.mjs` with status `blocked`
