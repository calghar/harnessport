import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { antigravityConverter } from "../src/converters/antigravity.js";
import type { HarnessConfig } from "../src/schema.js";

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "harnessport-agy-mcp-"));
}

function write(root: string, rel: string, content: string): void {
  const filePath = path.join(root, rel);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function importMcp(servers: Record<string, unknown>): HarnessConfig {
  const root = tmpDir();
  write(root, ".agents/mcp_config.json", JSON.stringify({ mcpServers: servers }, null, 2));
  return antigravityConverter.import(root);
}

describe("Requirement: Antigravity MCP import treats absent disabled as enabled", () => {
  it("Scenario: stdio server without disabled imports enabled exactly true", () => {
    const config = importMcp({ files: { command: "npx", args: ["-y", "mcp-fs"] } });
    expect(config.mcpServers).toEqual([
      { name: "files", type: "stdio", command: "npx", args: ["-y", "mcp-fs"], env: undefined, enabled: true },
    ]);
  });

  it("Scenario: stdio server with disabled true imports enabled false", () => {
    const config = importMcp({ files: { command: "npx", disabled: true } });
    expect(config.mcpServers[0].enabled).toBe(false);
  });

  it("Scenario: http server without disabled imports enabled exactly true", () => {
    const config = importMcp({ api: { serverUrl: "https://example.com/mcp" } });
    expect(config.mcpServers[0]).toMatchObject({ name: "api", type: "http", enabled: true });
  });

  it("Scenario: http server with disabled true imports enabled false", () => {
    const config = importMcp({ api: { serverUrl: "https://example.com/mcp", disabled: true } });
    expect(config.mcpServers[0].enabled).toBe(false);
  });

  it("Scenario: export of enabled true writes no disabled key", () => {
    const root = tmpDir();
    antigravityConverter.export(root, {
      rules: [], agents: [], skills: [], commands: [],
      mcpServers: [{ name: "files", type: "stdio", command: "npx", enabled: true }],
      permissions: [], hooks: [], formatters: [], items: [],
    });
    const written = JSON.parse(fs.readFileSync(path.join(root, ".agents/mcp_config.json"), "utf-8"));
    expect(written.mcpServers.files).not.toHaveProperty("disabled");
  });
});
