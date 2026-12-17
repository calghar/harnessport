Feature: target-set

  # Requirement: The supported targets are seven harnesses
  # The CLI SHALL accept exactly these harness names as `--from` and `--to`: `claude`, `opencode`, `cursor`, `copilot`, `codex`, `antigravity`, `devin`. The `list` command SHALL print the display name of each of these seven harnesses: `Claude Code`, `OpenCode`, `Cursor`, `Copilot`, `Codex CLI`, `Antigravity CLI`, `Devin CLI`. The `detect` command SHALL print the same seven ids it accepts.

  @requirement_the_supported_targets_are_seven_harnesses
  Scenario: Windsurf is not a target
    Given a source project holding `.claude/settings.json`
    When running `convert --from claude --to windsurf --source <dir> --target <out>`
    Then the process exits `1`
    And stderr names `windsurf` as an unknown target and lists `claude, opencode, cursor, copilot, codex, antigravity, devin`
    And `<out>` is not created

  @requirement_the_supported_targets_are_seven_harnesses
  Scenario: Windsurf is not a source
    Given a directory holding `.windsurf/rules/a.md`
    When running `convert --from windsurf --to claude --source <dir> --target <out>`
    Then the process exits `1`
    And stderr names `windsurf` as an unknown source

  @requirement_the_supported_targets_are_seven_harnesses
  Scenario: list omits Windsurf
    When running `list`
    Then stdout contains each of `Claude Code`, `OpenCode`, `Cursor`, `Copilot`, `Codex CLI`, `Antigravity CLI`, `Devin CLI`
    And stdout does not contain `windsurf`

  @requirement_the_supported_targets_are_seven_harnesses
  Scenario: Existing user Windsurf files are left alone
    Given a target directory holding `.windsurf/rules/keep.md` with content `keep`
    When running `convert --from claude --to cursor --source <dir> --target <target>` into that directory
    Then `.windsurf/rules/keep.md` still holds `keep`
