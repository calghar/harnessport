import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cursorConverter } from "../src/converters/cursor.js";
import type { HarnessConfig } from "../src/schema.js";

const emptyConfig = (): HarnessConfig => ({
  rules: [],
  agents: [],
  skills: [],
  commands: [],
  mcpServers: [],
  permissions: [],
  hooks: [],
  formatters: [],
  items: [],
});

const tmpDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "harnessport-cursor-prefix-"));

function exportPermissions(permissions: HarnessConfig["permissions"]) {
  const root = tmpDir();
  const result = cursorConverter.export(root, { ...emptyConfig(), permissions });
  return { root, result };
}

describe("Cursor compact Bash prefix permissions", () => {
  it("does not write Bash(rm:*) as a Cursor Shell token", () => {
    const { root, result } = exportPermissions([
      { tool: "Bash", pattern: "rm:*", action: "allow" },
      { tool: "Bash", pattern: "rm:*", action: "ask" },
      { tool: "Bash", pattern: "rm:*", action: "deny" },
    ]);

    const items = result.items.filter((item) => item.kind === "permission" && item.name === "Bash(rm:*)");
    expect(items.map((item) => item.status)).toEqual(["dropped", "blocked", "blocked"]);
    expect(items.every((item) => item.reason?.includes("compact prefix-colon Bash pattern"))).toBe(true);

    const cliPath = path.join(root, ".cursor", "cli.json");
    const raw = fs.existsSync(cliPath) ? fs.readFileSync(cliPath, "utf-8") : "";
    expect(raw).not.toContain("Shell(rm:*)");
  });

  it("keeps whitespace-containing Bash prefix patterns exact", () => {
    const { root, result } = exportPermissions([
      { tool: "Bash", pattern: "npm test:*", action: "allow" },
      { tool: "Bash", pattern: "git add *", action: "allow" },
    ]);

    const items = result.items.filter((item) => item.kind === "permission");
    expect(items).toEqual([
      expect.objectContaining({ name: "Bash(npm test:*)", status: "exact" }),
      expect.objectContaining({ name: "Bash(git add *)", status: "exact" }),
    ]);
    const cli = JSON.parse(fs.readFileSync(path.join(root, ".cursor", "cli.json"), "utf-8"));
    expect(cli.permissions.allow).toEqual(["Shell(npm:test:*)", "Shell(git:add *)"]);
  });
});
