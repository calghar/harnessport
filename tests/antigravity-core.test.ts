import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { antigravityConverter } from "../src/converters/antigravity.js";
import { CONVERTERS, renderCliMatrix } from "../src/matrix.js";
import { parseFrontmatter } from "../src/utils.js";
import type { FidelityItem, HarnessConfig } from "../src/schema.js";

const FIXTURE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "antigravity-project");

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "harnessport-agy-"));
}

function write(root: string, rel: string, content: string): void {
  const filePath = path.join(root, rel);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function read(root: string, rel: string): string {
  return fs.readFileSync(path.join(root, rel), "utf-8");
}

function config(overrides: Partial<HarnessConfig> = {}): HarnessConfig {
  return {
    rules: [], agents: [], skills: [], commands: [], mcpServers: [],
    permissions: [], hooks: [], formatters: [], items: [],
    ...overrides,
  };
}

function exportTo(overrides: Partial<HarnessConfig>): { root: string; items: FidelityItem[] } {
  const root = tmpDir();
  const { items } = antigravityConverter.export(root, config(overrides));
  return { root, items };
}

const itemFor = (items: FidelityItem[], kind: FidelityItem["kind"], name: string): FidelityItem | undefined =>
  items.find((i) => i.kind === kind && i.name === name);

describe("Requirement: Antigravity is a registered target", () => {
  it("Scenario: list shows Antigravity", () => {
    expect(CONVERTERS.antigravity).toBe(antigravityConverter);
    expect(renderCliMatrix()).toContain("Antigravity CLI");
  });

  it("Scenario: detect finds the shared agents directory", () => {
    const root = tmpDir();
    write(root, ".agents/skills/a/SKILL.md", "---\nname: a\n---\nBody.\n");
    const detected = Object.entries(CONVERTERS).filter(([, c]) => c.detect(root)).map(([name]) => name);
    expect(detected).toContain("antigravity");
  });

  it("detect also finds the legacy .agent directory and ignores an empty directory", () => {
    const legacy = tmpDir();
    write(legacy, ".agent/rules/r.md", "x");
    expect(antigravityConverter.detect(legacy)).toBe(true);
    expect(antigravityConverter.detect(tmpDir())).toBe(false);
  });
});

describe("Requirement: Rules export with Antigravity activation", () => {
  it("Scenario: A scoped rule keeps its globs", () => {
    const { root } = exportTo({ rules: [{ content: "Strict TS.", source: "ts.mdc", globs: "*.ts" }] });
    const { data, content } = parseFrontmatter(read(root, ".agents/rules/ts.md"));
    expect(data).toEqual({ trigger: "glob", globs: "*.ts" });
    expect(content).toBe("Strict TS.");
    expect(fs.existsSync(path.join(root, "AGENTS.md"))).toBe(false);
  });

  it("Scenario: An agent-requested rule keeps its description", () => {
    const { root } = exportTo({
      rules: [{ content: "API rules.", source: "api.mdc", description: "Use for API work" }],
    });
    const { data } = parseFrontmatter(read(root, ".agents/rules/api.md"));
    expect(data).toEqual({ trigger: "model_decision", description: "Use for API work" });
  });

  it("Scenario: GEMINI.md is never written", () => {
    const { root } = exportTo({
      rules: [
        { content: "Always on.", source: "a.md", alwaysApply: true },
        { content: "Plain.", source: "b.md" },
      ],
    });
    expect(read(root, "AGENTS.md")).toBe("Always on.\n\n---\n\nPlain.");
    expect(fs.existsSync(path.join(root, "GEMINI.md"))).toBe(false);
    expect(fs.existsSync(path.join(root, ".agents", "GEMINI.md"))).toBe(false);
  });

  it("alwaysApply true wins over globs and description", () => {
    const { root } = exportTo({
      rules: [{ content: "Forced.", source: "f.md", alwaysApply: true, globs: "*.ts", description: "d" }],
    });
    expect(read(root, "AGENTS.md")).toBe("Forced.");
    expect(fs.existsSync(path.join(root, ".agents", "rules"))).toBe(false);
  });

  it("a description containing a colon is written quoted and parses back", () => {
    const { root } = exportTo({ rules: [{ content: "Body.", source: "c.md", description: "Use: for APIs" }] });
    expect(parseFrontmatter(read(root, ".agents/rules/c.md")).data.description).toBe("Use: for APIs");
  });

  it("rules without a source get distinct file names", () => {
    const { root } = exportTo({ rules: [{ content: "One.", globs: "*.a" }, { content: "Two.", globs: "*.b" }] });
    expect(read(root, ".agents/rules/rule.md")).toContain("One.");
    expect(read(root, ".agents/rules/rule-2.md")).toContain("Two.");
  });
});

describe("Requirement: Rules import from every Antigravity location", () => {
  it("Scenario: A glob rule imports with its globs", () => {
    const root = tmpDir();
    write(root, ".agents/rules/ts.md", '---\ntrigger: glob\nglobs: "*.ts, *.tsx"\n---\nStrict.\n');
    const [rule] = antigravityConverter.import(root).rules;
    expect(rule).toMatchObject({ content: "Strict.", source: "ts.md", globs: "*.ts, *.tsx" });
  });

  it("Scenario: A rule without a trigger is reported", () => {
    const root = tmpDir();
    write(root, ".agents/rules/plain.md", "No frontmatter.\n");
    const imported = antigravityConverter.import(root);
    const entry = itemFor(imported.items, "rule", "plain.md");
    expect(entry?.status).toBe("dropped");
    expect(entry?.reason).toContain("ignores");
    expect(imported.rules).toEqual([]);
  });

  it("Scenario: Identical AGENTS.md and GEMINI.md import once", () => {
    const root = tmpDir();
    write(root, "AGENTS.md", "Same text.\n");
    write(root, "GEMINI.md", "Same text.\n");
    const { rules } = antigravityConverter.import(root);
    expect(rules.filter((r) => r.content.trim() === "Same text.")).toHaveLength(1);
  });

  it("different AGENTS.md and GEMINI.md content imports as two rules", () => {
    const root = tmpDir();
    write(root, "AGENTS.md", "One.\n");
    write(root, "GEMINI.md", "Two.\n");
    expect(antigravityConverter.import(root).rules.map((r) => r.source)).toEqual(["AGENTS.md", "GEMINI.md"]);
  });

  it("reads .agents/AGENTS.md, .agents/GEMINI.md and the legacy .agent/rules directory", () => {
    const root = tmpDir();
    write(root, ".agents/AGENTS.md", "In agents dir.\n");
    write(root, ".agents/GEMINI.md", "Gemini in agents dir.\n");
    write(root, ".agent/rules/old.md", "---\ntrigger: always_on\n---\nLegacy.\n");
    const { rules } = antigravityConverter.import(root);
    expect(rules.map((r) => r.content.trim()).sort()).toEqual(["Gemini in agents dir.", "In agents dir.", "Legacy."]);
    expect(rules.every((r) => r.alwaysApply)).toBe(true);
  });

  it("always_on imports as always-on and model_decision by its description", () => {
    const root = tmpDir();
    write(root, ".agents/rules/on.md", "---\ntrigger: always_on\n---\nOn.\n");
    write(root, ".agents/rules/md.md", "---\ntrigger: model_decision\ndescription: When asked\n---\nMD.\n");
    const rules = antigravityConverter.import(root).rules;
    expect(rules.find((r) => r.source === "on.md")).toMatchObject({ alwaysApply: true });
    expect(rules.find((r) => r.source === "md.md")).toMatchObject({ description: "When asked" });
  });

  it("a manual rule imports reported lossy", () => {
    const root = tmpDir();
    write(root, ".agents/rules/m.md", "---\ntrigger: manual\n---\nManual.\n");
    const imported = antigravityConverter.import(root);
    expect(itemFor(imported.items, "rule", "m.md")?.status).toBe("lossy");
    expect(imported.rules[0]).toEqual({ content: "Manual.", source: "m.md" });
  });

  it("an unknown trigger value is dropped", () => {
    const root = tmpDir();
    write(root, ".agents/rules/u.md", "---\ntrigger: alwaysOn\n---\nCamel.\n");
    expect(itemFor(antigravityConverter.import(root).items, "rule", "u.md")?.status).toBe("dropped");
  });
});

describe("Requirement: Rule size limit is reported", () => {
  it("Scenario: An oversized scoped rule", () => {
    const { root, items } = exportTo({ rules: [{ content: "x".repeat(25_000), source: "big.md", globs: "*.ts" }] });
    const entry = itemFor(items, "rule", "big.md");
    expect(entry?.status).toBe("lossy");
    expect(entry?.reason).toContain("24,000");
    expect(fs.statSync(path.join(root, ".agents/rules/big.md")).size).toBeGreaterThan(25_000);
  });

  it("a rule under the limit is exact", () => {
    const { items } = exportTo({ rules: [{ content: "small", source: "s.md", globs: "*.ts" }] });
    expect(itemFor(items, "rule", "s.md")?.status).toBe("exact");
  });
});

describe("Requirement: Skills and commands live under the skills directory", () => {
  it("Scenario: A command becomes a skill", () => {
    const { root, items } = exportTo({ commands: [{ name: "ship", body: "Ship it." }] });
    expect(parseFrontmatter(read(root, ".agents/skills/ship/SKILL.md")).content).toBe("Ship it.");
    expect(itemFor(items, "command", "ship")?.status).toBe("lossy");
  });

  it("Scenario: A legacy workflow imports as a command", () => {
    const root = tmpDir();
    write(root, ".agents/workflows/deploy.md", "Deploy it.\n");
    const { commands } = antigravityConverter.import(root);
    expect(commands).toEqual([{ name: "deploy", description: undefined, body: "Deploy it." }]);
  });

  it("Scenario: A command and a skill with one name", () => {
    const { root } = exportTo({
      skills: [{ name: "ship", body: "Skill body." }],
      commands: [{ name: "ship", body: "Command body." }],
    });
    expect(read(root, ".agents/skills/ship/SKILL.md")).toContain("Skill body.");
    expect(read(root, ".agents/skills/ship-2/SKILL.md")).toContain("Command body.");
  });

  it("a colliding command is reported lossy and dropped fields are named", () => {
    const { items } = exportTo({
      skills: [{ name: "ship", body: "S." }],
      commands: [{ name: "ship", body: "C.", allowedTools: ["Bash"], agent: "build" }],
    });
    const reasons = items.filter((i) => i.status === "lossy").map((i) => i.reason ?? "");
    expect(reasons.some((r) => r.includes("ship-2"))).toBe(true);
    expect(itemFor(items, "command", "ship")?.reason).toContain("allowedTools and agent");
  });

  it("skills import from .agents/skills and the legacy .agent/skills", () => {
    const root = tmpDir();
    write(root, ".agents/skills/new/SKILL.md", "---\nname: new\n---\nNew.\n");
    write(root, ".agent/skills/old/SKILL.md", "---\nname: old\n---\nOld.\n");
    expect(antigravityConverter.import(root).skills.map((s) => s.name).sort()).toEqual(["new", "old"]);
  });
});

describe("Requirement: Agents export without foreign model and tool names", () => {
  it("Scenario: A Claude agent with a model", () => {
    const { root, items } = exportTo({
      agents: [{ name: "reviewer", description: "Reviews", body: "Review.", model: "opus", tools: ["Read", "Grep"] }],
    });
    const { data, content } = parseFrontmatter(read(root, ".agents/agents/reviewer.md"));
    expect(data).toEqual({ name: "reviewer", description: "Reviews", subagent: true });
    expect(content).toBe("Review.");
    const entry = itemFor(items, "agent", "reviewer");
    expect(entry?.status).toBe("lossy");
    expect(entry?.reason).toContain("model");
    expect(entry?.reason).toContain("tools");
  });

  it("Scenario: An Antigravity agent imports", () => {
    const root = tmpDir();
    write(root, ".agents/agents/auditor.md", "---\nname: auditor\ndescription: Audits\nsubagent: true\n---\nAudit it.\n");
    write(root, ".agents/agents/planner/agent.md", "---\ndescription: Plans\n---\nPlan it.\n");
    const { agents } = antigravityConverter.import(root);
    expect(agents).toContainEqual({ name: "auditor", description: "Audits", body: "Audit it." });
    expect(agents).toContainEqual({ name: "planner", description: "Plans", body: "Plan it." });
  });

  it("an agent without foreign fields is exact", () => {
    const { items } = exportTo({ agents: [{ name: "plain", body: "Do." }] });
    expect(itemFor(items, "agent", "plain")?.status).toBe("exact");
  });
});

describe("Requirement: MCP servers use the Antigravity key set", () => {
  const mcpJson = (root: string) =>
    (JSON.parse(read(root, ".agents/mcp_config.json")) as { mcpServers: Record<string, Record<string, unknown>> }).mcpServers;

  it("Scenario: A remote server", () => {
    const { root } = exportTo({
      mcpServers: [{ name: "docs", type: "http", url: "https://x.example/mcp", headers: { Authorization: "Bearer t" } }],
    });
    expect(mcpJson(root).docs).toEqual({ serverUrl: "https://x.example/mcp", headers: { Authorization: "Bearer t" } });
    expect(mcpJson(root).docs).not.toHaveProperty("type");
  });

  it("Scenario: A variable in env", () => {
    const { items } = exportTo({
      mcpServers: [{ name: "tok", type: "stdio", command: "npx", env: { TOKEN: "${TOKEN}" } }],
    });
    const entry = itemFor(items, "mcp", "tok");
    expect(entry?.status).toBe("lossy");
    expect(entry?.reason).toContain("expand");
  });

  it("Scenario: A legacy url key imports", () => {
    const root = tmpDir();
    write(root, ".agents/mcp_config.json", JSON.stringify({ mcpServers: { old: { url: "https://old.example/mcp" } } }));
    expect(antigravityConverter.import(root).mcpServers).toEqual([
      { name: "old", type: "http", url: "https://old.example/mcp", headers: undefined, enabled: true },
    ]);
  });

  it("a remote server never carries command, args or env, and enabled false becomes disabled", () => {
    const { root } = exportTo({
      mcpServers: [
        { name: "r", type: "http", url: "https://r.example", command: "x", args: ["a"], env: { A: "b" }, enabled: false },
        { name: "s", type: "stdio", command: "npx", args: ["-y", "pkg"], env: { A: "b" } },
      ],
    });
    expect(mcpJson(root).r).toEqual({ serverUrl: "https://r.example", disabled: true });
    expect(mcpJson(root).s).toEqual({ command: "npx", args: ["-y", "pkg"], env: { A: "b" } });
  });

  it("httpUrl and SSE servers import as dropped; disabled imports as enabled false", () => {
    const root = tmpDir();
    write(root, ".agents/mcp_config.json", JSON.stringify({
      mcpServers: {
        h: { httpUrl: "https://h.example" },
        e: { type: "sse", url: "https://e.example" },
        d: { command: "npx", disabled: true },
      },
    }));
    const imported = antigravityConverter.import(root);
    expect(imported.mcpServers).toMatchObject([{ name: "d", type: "stdio", enabled: false }]);
    expect(["h", "e"].map((n) => itemFor(imported.items, "mcp", n)?.status)).toEqual(["dropped", "dropped"]);
  });
});

describe("Antigravity fixture and round trip", () => {
  it("imports the fixture project", () => {
    const imported = antigravityConverter.import(FIXTURE);
    expect(imported.rules).toHaveLength(2);
    expect(imported.rules.find((r) => r.source === "AGENTS.md")).toMatchObject({ alwaysApply: true });
    expect(imported.rules.find((r) => r.source === "typescript.md")).toMatchObject({ globs: "*.ts, *.tsx" });
    expect(imported.skills.map((s) => s.name)).toEqual(["testing"]);
    expect(imported.agents).toEqual([{ name: "reviewer", description: "Reviews code for defects", body: "Review the change and list defects." }]);
    expect(imported.commands.map((c) => c.name)).toEqual(["deploy"]);
    expect(imported.mcpServers.map((s) => [s.name, s.type])).toEqual([["docs", "http"], ["files", "stdio"]]);
  });

  it("exporting a Cursor-style config and importing the result reproduces it", () => {
    const source = config({
      rules: [
        { content: "Always.", source: "always.mdc", alwaysApply: true },
        { content: "TS only.", source: "ts.mdc", globs: "*.ts,*.tsx" },
        { content: "For APIs.", source: "api.mdc", description: "Use for API work" },
      ],
      skills: [{ name: "testing", description: "Write tests", body: "Run the suite." }],
      agents: [{ name: "reviewer", description: "Reviews code", body: "Review it." }],
      mcpServers: [
        { name: "docs", type: "http", url: "https://x.example/mcp", headers: { A: "b" } },
        { name: "files", type: "stdio", command: "npx", args: ["-y", "pkg"], env: { K: "v" } },
      ],
    });
    const root = tmpDir();
    antigravityConverter.export(root, source);
    const back = antigravityConverter.import(root);

    expect(back.rules.find((r) => r.content === "Always.")).toMatchObject({ alwaysApply: true });
    expect(back.rules.find((r) => r.content === "TS only.")).toMatchObject({ globs: "*.ts,*.tsx" });
    expect(back.rules.find((r) => r.content === "For APIs.")).toMatchObject({ description: "Use for API work" });
    expect(back.skills).toEqual(source.skills);
    expect(back.agents).toEqual(source.agents);
    expect(back.mcpServers).toMatchObject(source.mcpServers);
  });
});
