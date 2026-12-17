import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { devinConverter } from "../src/converters/devin.js";
import type { HarnessConfig } from "../src/schema.js";

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "harnessport-devin-integration-"));
}

function write(root: string, rel: string, content: string): void {
  const filePath = path.join(root, rel);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function read(root: string, rel: string): string {
  return fs.readFileSync(path.join(root, rel), "utf-8");
}

function readJson(root: string, rel: string): Record<string, unknown> {
  return JSON.parse(read(root, rel)) as Record<string, unknown>;
}

function config(overrides: Partial<HarnessConfig>): HarnessConfig {
  return {
    rules: [], agents: [], skills: [], commands: [], mcpServers: [],
    permissions: [], hooks: [], formatters: [], items: [],
    ...overrides,
  };
}

describe("Devin converter integration import", () => {
  it("combines native and compatibility rules", () => {
    const root = tmpDir();
    write(root, ".devin/rules/native.md", '---\ntrigger: glob\nglobs: "*.ts"\n---\nNative rule.\n');
    write(root, "AGENTS.md", "Standard rule.\n");
    write(root, ".cursor/rules/api.mdc", '---\nglobs: "src/**"\n---\nCursor rule.\n');

    const imported = devinConverter.import(root);

    expect(imported.rules).toContainEqual({
      content: "Native rule.",
      source: "native.md",
      globs: "*.ts",
    });
    expect(imported.rules.some((rule) => rule.content === "Standard rule.\n" && rule.alwaysApply === true)).toBe(true);
    expect(imported.rules.some((rule) => rule.content === "Cursor rule." && rule.globs === "src/**")).toBe(true);
  });

  it("suppresses compatibility rules and skills while keeping native import enabled", () => {
    const root = tmpDir();
    write(root, ".devin/config.json", JSON.stringify({
      read_config_from: { cursor: false, claude: false },
    }));
    write(root, ".devin/rules/native.md", "---\ntrigger: manual\n---\nNative rule.\n");
    write(root, ".cursor/rules/off.mdc", '---\nglobs: "src/**"\n---\nCursor rule.\n');
    write(root, ".claude/skills/off/SKILL.md", "---\nname: off\n---\nClaude skill.\n");

    const imported = devinConverter.import(root);

    expect(imported.rules.some((rule) => rule.content === "Native rule.")).toBe(true);
    expect(imported.rules.some((rule) => rule.content === "Cursor rule.")).toBe(false);
    expect(imported.skills.some((skill) => skill.name === "off")).toBe(false);
  });

  it("keeps native shadowing and reports native plus compatibility duplicate skills", () => {
    const root = tmpDir();
    write(root, ".devin/skills/review/SKILL.md", "---\nname: review\n---\nNative winner.\n");
    write(root, ".agents/skills/review/SKILL.md", "---\nname: review\n---\nNative hidden.\n");
    write(root, ".claude/skills/review/SKILL.md", "---\nname: review\n---\nClaude duplicate.\n");

    const imported = devinConverter.import(root);

    expect(imported.skills).toEqual([
      { name: "review", description: undefined, body: "Native winner." },
      { name: "review", description: undefined, body: "Claude duplicate." },
    ]);
    const duplicateItems = imported.items.filter((item) =>
      item.kind === "skill" &&
      item.name === "review" &&
      item.status === "lossy" &&
      item.reason?.includes("native and compatibility") === true
    );
    expect(duplicateItems).toHaveLength(2);
    expect(imported.items.filter((item) => item.kind === "skill" && item.status === "dropped")).toHaveLength(1);
  });

  it("passes provider filtering through to MCP compatibility sources", () => {
    const root = tmpDir();
    write(root, ".devin/config.json", JSON.stringify({
      read_config_from: { cursor: false, claude: false },
      permissions: { deny: ["exec"] },
    }));
    write(root, ".devin/mcp_config.json", JSON.stringify({
      mcpServers: { native: { command: "native-run" } },
    }));
    write(root, ".cursor/mcp.json", JSON.stringify({
      mcpServers: { cursor: { command: "cursor-run" } },
    }));
    write(root, ".mcp.json", JSON.stringify({
      mcpServers: { claude: { command: "claude-run" } },
    }));

    const imported = devinConverter.import(root);

    expect(imported.mcpServers.map((server) => server.name)).toEqual(["native"]);
    expect(imported.permissions).toContainEqual({ tool: "Bash", pattern: "*", action: "deny" });
  });

  it("passes provider filtering through to Claude hook sources", () => {
    const root = tmpDir();
    write(root, ".devin/config.json", JSON.stringify({
      read_config_from: { claude: false },
    }));
    write(root, ".devin/hooks.v1.json", JSON.stringify({
      SessionEnd: [{ hooks: [{ type: "command", command: "echo native" }] }],
    }));
    write(root, ".claude/settings.json", JSON.stringify({
      hooks: {
        SessionStart: [{ hooks: [{ type: "command", command: "echo claude" }] }],
      },
    }));

    const imported = devinConverter.import(root);

    expect(imported.hooks.map((hook) => hook.command)).toEqual(["echo native"]);
    expect(imported.hooks[0]?.dialect).toBe("devin");
  });
});

describe("Devin converter integration export", () => {
  it("writes representative MCP, permission, hook and formatter outputs without root AGENTS.md", () => {
    const root = tmpDir();
    const result = devinConverter.export(root, config({
      rules: [{ content: "Strict TypeScript.", source: "strict.md", alwaysApply: true }],
      mcpServers: [{ name: "api", type: "stdio", command: "run-api" }],
      permissions: [{ tool: "Bash", pattern: "*", action: "deny" }],
      hooks: [{ event: "SessionStart", command: "echo start", dialect: "devin" }],
      formatters: [{ glob: "*.ts", command: "prettier" }],
      items: [{ phase: "import", kind: "rule", name: "incoming", status: "lossy", reason: "kept" }],
    }));

    expect(readJson(root, ".devin/mcp_config.json")).toEqual({
      mcpServers: { api: { command: "run-api" } },
    });
    expect(readJson(root, ".devin/config.json")).toEqual({
      permissions: { deny: ["exec"] },
    });
    const hooks = readJson(root, ".devin/hooks.v1.json");
    expect(hooks.SessionStart).toEqual([{ hooks: [{ type: "command", command: "echo start" }] }]);
    expect(JSON.stringify(hooks.PostToolUse)).toContain("harnessport-format.mjs");
    expect(fs.existsSync(path.join(root, ".devin/hooks/harnessport-format.mjs"))).toBe(true);
    expect(fs.existsSync(path.join(root, "AGENTS.md"))).toBe(false);
    expect(result.filesWritten).toEqual(expect.arrayContaining([
      path.join(root, ".devin/rules/strict.md"),
      path.join(root, ".devin/mcp_config.json"),
      path.join(root, ".devin/config.json"),
      path.join(root, ".devin/hooks.v1.json"),
      path.join(root, ".devin/hooks/harnessport-format.mjs"),
    ]));
    expect(result.items).toContainEqual({
      phase: "import",
      kind: "rule",
      name: "incoming",
      status: "lossy",
      reason: "kept",
    });
  });

  it("reports legacy mcpServers coexistence when the MCP export file is written", () => {
    const root = tmpDir();
    write(root, ".devin/config.json", JSON.stringify({
      mcpServers: { legacy: { command: "legacy-run" } },
    }));

    const result = devinConverter.export(root, config({
      mcpServers: [{ name: "api", type: "stdio", command: "run-api" }],
      permissions: [{ tool: "Bash", pattern: "*", action: "deny" }],
    }));

    expect(result.filesWritten).toContainEqual(path.join(root, ".devin/mcp_config.json"));
    expect(result.items.some((item) =>
      item.kind === "mcp" && item.name === "mcpServers" && item.status === "lossy"
    )).toBe(true);
  });

  it("does not report legacy mcpServers coexistence when the MCP export file is refused", () => {
    const root = tmpDir();
    write(root, ".devin/config.json", JSON.stringify({
      mcpServers: { legacy: { command: "legacy-run" } },
    }));
    write(root, ".devin/mcp_config.json", "not json");

    const result = devinConverter.export(root, config({
      mcpServers: [{ name: "api", type: "stdio", command: "run-api" }],
      permissions: [{ tool: "Bash", pattern: "*", action: "deny" }],
    }));

    expect(result.filesWritten).not.toContainEqual(path.join(root, ".devin/mcp_config.json"));
    expect(result.filesWritten).toContainEqual(path.join(root, ".devin/config.json"));
    expect(result.items.some((item) =>
      item.kind === "mcp" && item.name === "mcpServers" && item.status === "lossy"
    )).toBe(false);
  });
});
