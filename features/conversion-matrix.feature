Feature: conversion-matrix

  # Requirement: Every ordered pair of harnesses converts end to end
  # For each of the 42 ordered pairs of the seven harnesses, importing that harness's fixture and exporting to the target SHALL write files to a real directory that the target converter's `detect` recognises as its own configuration.

  @requirement_every_ordered_pair_of_harnesses_converts_end_to_end
  Scenario Outline: The target recognises what was written
    Given the fixture for source harness `<from>`
    When importing from `<from>` and exporting to `<to>` in an empty directory
    Then `<to>`'s `detect` returns true for that directory

    Examples:
      | from         | to           |
      | claude       | opencode     |
      | claude       | cursor       |
      | claude       | copilot      |
      | claude       | codex        |
      | claude       | antigravity  |
      | opencode     | claude       |
      | opencode     | cursor       |
      | opencode     | copilot      |
      | opencode     | codex        |
      | opencode     | antigravity  |
      | cursor       | claude       |
      | cursor       | opencode     |
      | cursor       | copilot      |
      | cursor       | codex        |
      | cursor       | antigravity  |
      | copilot      | claude       |
      | copilot      | opencode     |
      | copilot      | cursor       |
      | copilot      | codex        |
      | copilot      | antigravity  |
      | codex        | claude       |
      | codex        | opencode     |
      | codex        | cursor       |
      | codex        | copilot      |
      | codex        | antigravity  |
      | antigravity  | claude       |
      | antigravity  | opencode     |
      | antigravity  | cursor       |
      | antigravity  | copilot      |
      | antigravity  | codex        |
      | antigravity  | devin        |
      | devin        | claude       |
      | devin        | opencode     |
      | devin        | cursor       |
      | devin        | copilot      |
      | devin        | codex        |
      | devin        | antigravity  |
      | claude       | devin        |
      | opencode     | devin        |
      | cursor       | devin        |
      | copilot      | devin        |
      | codex        | devin        |

  @requirement_every_ordered_pair_of_harnesses_converts_end_to_end
  Scenario Outline: Each importer reads its own fixture
    When importing the fixture for `<harness>` with that harness's converter
    Then at least one rule is read
    And at least one skill is read

    Examples:
      | harness  |
      | claude   |
      | opencode |
      | cursor   |
      | copilot  |
      | codex    |
      | antigravity |
      | devin    |

  # Requirement: Rule text and skill names survive every pair
  # Every harness converts rules and skills, so no ordered pair may lose either. Exporting to a target and re-importing SHALL yield rule content containing each source rule's text, and a skill named for each source skill.

  @requirement_rule_text_and_skill_names_survive_every_pair
  Scenario Outline: Rule text survives the round trip
    Given the fixture for source harness `<from>`
    When importing from `<from>`, exporting to `<to>`, and re-importing with `<to>`
    Then the re-imported rule text contains each source rule's first line

    Examples:
      | from     | to      |
      | cursor   | claude  |
      | claude   | codex   |
      | codex    | cursor  |
      | opencode | copilot |

  @requirement_rule_text_and_skill_names_survive_every_pair
  Scenario Outline: Skill names survive the round trip
    Given the fixture for source harness `<from>`
    When importing from `<from>`, exporting to `<to>`, and re-importing with `<to>`
    Then every source skill name is present in the re-imported skills

    Examples:
      | from     | to      |
      | cursor   | claude  |
      | claude   | codex   |
      | codex    | cursor  |
      | opencode | copilot |

  # Requirement: Re-running a conversion changes nothing
  # Exporting the same config to the same directory twice SHALL write no new content and SHALL report no `blocked` item that the first run did not also report, so a conversion re-run in CI is a no-op rather than a wall of refused overwrites.

  @requirement_re_running_a_conversion_changes_nothing
  Scenario Outline: The second run reports the same blocked set as the first
    Given a directory already holding the output of converting `<from>` to `<to>`
    When exporting the same config to that directory again
    Then the set of blocked item names equals that of the first run

    Examples:
      | from     | to       |
      | claude   | opencode |
      | opencode | claude   |
      | cursor   | copilot  |
      | copilot  | codex    |

  # Requirement: Anything lost is accounted for
  # For every ordered pair, an agent, skill, command, MCP server, permission, hook, or formatter present in the source config and absent after re-importing from the target SHALL be named by a fidelity item of the same kind whose status is `lossy`, `dropped`, or `blocked`. Nothing may disappear while every item reads `exact`.

  @requirement_anything_lost_is_accounted_for
  Scenario Outline: No unexplained loss on any pair
    Given the fixture for source harness `<from>`
    When importing from `<from>`, exporting to `<to>`, and re-importing with `<to>`
    Then every named item missing after the round trip is named by a non-`exact` fidelity item

    Examples:
      | from     | to       |
      | claude   | opencode |
      | claude   | cursor   |
      | claude   | codex    |
      | opencode | claude   |
      | opencode | cursor   |
      | cursor   | claude   |
      | cursor   | opencode |
      | copilot  | claude   |
      | copilot  | opencode |
      | codex    | claude   |
      | codex    | opencode |
