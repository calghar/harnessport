import { describe, expect, it } from "vitest";
import { roundTripLoss } from "../src/compare.js";
import type { HarnessConfig } from "../src/schema.js";

function emptyConfig(): HarnessConfig {
  return {
    rules: [],
    agents: [],
    skills: [],
    commands: [],
    mcpServers: [],
    permissions: [],
    hooks: [],
    formatters: [],
    items: [],
  };
}

describe("roundTripLoss command/skill equivalence", () => {
  it("does not count a command as lost when the target holds a same-named skill", () => {
    const source = emptyConfig();
    source.commands.push({ name: "review", body: "Review the diff" });
    const target = emptyConfig();
    target.skills.push({ name: "review", body: "Review the diff" });

    const loss = roundTripLoss(source, target, [
      { phase: "export", kind: "command", name: "review", status: "exact" },
    ], "devin");

    expect(loss.unaccounted).toEqual([]);
    expect(loss.accounted).toEqual([]);
  });

  it("matches the skill name case-insensitively", () => {
    const source = emptyConfig();
    source.commands.push({ name: "Review", body: "Review the diff" });
    const target = emptyConfig();
    target.skills.push({ name: "review", body: "Review the diff" });

    const loss = roundTripLoss(source, target, [
      { phase: "export", kind: "command", name: "Review", status: "exact" },
    ], "devin");

    expect(loss.unaccounted).toEqual([]);
  });

  it("counts a command absent from both target commands and skills as unaccounted when exact", () => {
    const source = emptyConfig();
    source.commands.push({ name: "review", body: "Review the diff" });
    const target = emptyConfig();

    const loss = roundTripLoss(source, target, [
      { phase: "export", kind: "command", name: "review", status: "exact" },
    ]);

    expect(loss.unaccounted).toEqual([{ kind: "command", name: "review" }]);
  });

  it("counts a command masked by a same-named skill as unaccounted for a target with native commands", () => {
    const source = emptyConfig();
    source.commands.push({ name: "review", body: "Review the diff" });
    const target = emptyConfig();
    target.skills.push({ name: "review", body: "Review the diff" });

    const loss = roundTripLoss(source, target, [
      { phase: "export", kind: "command", name: "review", status: "exact" },
    ], "cursor");

    expect(loss.unaccounted).toEqual([{ kind: "command", name: "review" }]);
  });

  it("leaves non-command loss unaffected by same-named skills", () => {
    const source = emptyConfig();
    source.mcpServers.push({ name: "review", type: "http", url: "https://example.com" });
    const target = emptyConfig();
    target.skills.push({ name: "review", body: "unrelated" });

    const loss = roundTripLoss(source, target, [
      { phase: "export", kind: "mcp", name: "review", status: "exact" },
    ]);

    expect(loss.unaccounted).toEqual([{ kind: "mcp", name: "review" }]);
  });
});