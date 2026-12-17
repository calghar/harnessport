import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { codexConverter } from "../src/converters/codex.js";
import type { HarnessConfig, Hook } from "../src/schema.js";

function config(over: Partial<HarnessConfig>): HarnessConfig {
  return {
    rules: [], agents: [], skills: [], commands: [], mcpServers: [],
    permissions: [], hooks: [], formatters: [], items: [], ...over,
  };
}

function exportTo(over: Partial<HarnessConfig>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harnessport-codex-"));
  const { items } = codexConverter.export(dir, config(over), {});
  const hooksPath = path.join(dir, ".codex", "hooks.json");
  const hooksFile = fs.existsSync(hooksPath) ? JSON.parse(fs.readFileSync(hooksPath, "utf-8")) : undefined;
  return { items, hooksFile };
}

describe("Requirement: Codex refuses devin-dialect hooks because its JSON has no dialect field", () => {
  it("An ordinary devin-dialect hook is dropped with a reason naming devin and Codex CLI", () => {
    const devinHook: Hook = { event: "SessionEnd", command: "./cleanup.sh", dialect: "devin" };
    const { items, hooksFile } = exportTo({ hooks: [devinHook] });
    const [item] = items.filter((i) => i.kind === "hook");
    expect(item.status).toBe("dropped");
    expect(item.reason).toContain("devin");
    expect(item.reason).toContain("Codex CLI");
    expect(hooksFile).toBeUndefined();
  });

  it("A devin-dialect PreToolUse guardrail is blocked", () => {
    const devinGuardrail: Hook = { event: "PreToolUse", command: "./guard.sh", dialect: "devin" };
    const { items, hooksFile } = exportTo({ hooks: [devinGuardrail] });
    const [item] = items.filter((i) => i.kind === "hook");
    expect(item.status).toBe("blocked");
    expect(item.reason).toContain("devin");
    expect(item.reason).toContain("Codex CLI");
    expect(hooksFile).toBeUndefined();
  });

  it("An undefined-dialect hook is still written exactly as before", () => {
    const plainHook: Hook = { event: "SessionEnd", command: "./cleanup.sh" };
    const { items, hooksFile } = exportTo({ hooks: [plainHook] });
    const [item] = items.filter((i) => i.kind === "hook");
    expect(item.status).toBe("exact");
    expect(hooksFile.hooks.SessionEnd[0].hooks[0]).toEqual({ type: "command", command: "./cleanup.sh" });
  });
});
