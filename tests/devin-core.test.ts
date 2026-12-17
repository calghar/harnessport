import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { devinConverter } from "../src/converters/devin.js";
import type { FidelityItem, HarnessConfig } from "../src/schema.js";
import { parseFrontmatter } from "../src/utils.js";

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "harnessport-devin-"));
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

function exportTo(overrides: Partial<HarnessConfig>): { root: string; items: FidelityItem[]; files: string[] } {
  const root = tmpDir();
  const result = devinConverter.export(root, config(overrides));
  return { root, items: result.items, files: result.filesWritten };
}

const itemFor = (items: FidelityItem[], kind: FidelityItem["kind"], name: string): FidelityItem | undefined =>
  items.find((item) => item.kind === kind && item.name === name);

describe("Devin rules export", () => {
  it("writes scoped rules under .devin/rules and never root AGENTS.md", () => {
    const { root, items, files } = exportTo({
      rules: [{ content: "Strict TS.", source: "ts.mdc", globs: "*.ts" }],
    });
    expect(parseFrontmatter(read(root, ".devin/rules/ts.md")).data).toEqual({ trigger: "glob", globs: "*.ts" });
    expect(fs.existsSync(path.join(root, "AGENTS.md"))).toBe(false);
    expect(files).toEqual([path.join(root, ".devin/rules/ts.md")]);
    expect(itemFor(items, "rule", "ts.mdc")?.status).toBe("exact");
  });

  it("uses always_on before globs and description and reports the omission", () => {
    const { root, items } = exportTo({
      rules: [{ content: "Forced.", source: "forced.md", alwaysApply: true, globs: "*.ts", description: "Use me" }],
    });
    expect(parseFrontmatter(read(root, ".devin/rules/forced.md")).data).toEqual({ trigger: "always_on" });
    const item = itemFor(items, "rule", "forced.md");
    expect(item?.status).toBe("lossy");
  });

  it("writes activation-less rules as manual and scoped rules omit descriptions", () => {
    const { root, items } = exportTo({
      rules: [
        { content: "Plain.", source: "plain.md" },
        { content: "Scoped.", source: "scoped.md", globs: "*.ts", description: "TypeScript rules" },
      ],
    });
    expect(parseFrontmatter(read(root, ".devin/rules/plain.md")).data.trigger).toBe("manual");
    expect(itemFor(items, "rule", "plain.md")?.status).toBe("lossy");
    const scoped = parseFrontmatter(read(root, ".devin/rules/scoped.md"));
    expect(scoped.data).toEqual({ trigger: "glob", globs: "*.ts" });
    expect(itemFor(items, "rule", "scoped.md")?.status).toBe("lossy");
  });
});

describe("Devin native rules import", () => {
  it("imports global rules and recursive .devin/rules while ignoring .cognition rules", () => {
    const root = tmpDir();
    write(root, ".devin/global_rules.md", "Global.\n");
    write(root, ".devin/rules/nested/ts.md", '---\ntrigger: glob\nglobs: "*.ts"\n---\nNested.\n');
    write(root, ".cognition/rules/old.md", "---\ntrigger: always_on\n---\nOld.\n");
    write(root, ".cognition/global_rules.md", "Legacy global.\n");
    const rules = devinConverter.import(root).rules;
    expect(rules.find((rule) => rule.content === "Nested.")).toMatchObject({ source: "ts.md", globs: "*.ts" });
    expect(rules.some((rule) => rule.content.trim() === "Global." && rule.alwaysApply)).toBe(true);
    expect(rules.some((rule) => rule.content.includes("Old") || rule.content.includes("Legacy"))).toBe(false);
  });

  it("reports a plain rule with a reason containing manual", () => {
    const root = tmpDir();
    write(root, ".devin/rules/plain.md", "No frontmatter.\n");
    const imported = devinConverter.import(root);
    const item = itemFor(imported.items, "rule", "plain.md");
    expect(item?.status).toBe("lossy");
    expect(item?.reason).toContain("manual");
    expect(imported.rules[0]).toEqual({ content: "No frontmatter.", source: "plain.md" });
  });

  it("preserves dual activation on a glob rule and reports it lossy", () => {
    const root = tmpDir();
    write(root, ".devin/rules/ts.md", '---\ntrigger: glob\nglobs: "*.ts"\ndescription: TypeScript rules\n---\nStrict.\n');
    const imported = devinConverter.import(root);
    expect(imported.rules[0]).toMatchObject({ globs: "*.ts", description: "TypeScript rules" });
    expect(itemFor(imported.items, "rule", "ts.md")?.status).toBe("lossy");
  });

  it("infers activation after an unknown trigger and reports the trigger lossy", () => {
    const root = tmpDir();
    write(root, ".devin/rules/x.md", '---\ntrigger: unexpected\nglobs: "*.ts"\n---\nScoped.\n');
    const imported = devinConverter.import(root);
    expect(imported.rules[0].globs).toBe("*.ts");
    const item = itemFor(imported.items, "rule", "x.md");
    expect(item?.status).toBe("lossy");
    expect(item?.reason).toContain("unknown trigger");
  });

  it("falls back to ordinary content for glob without globs and agent without description", () => {
    const root = tmpDir();
    write(root, ".devin/rules/glob.md", "---\ntrigger: glob\n---\nGlob.\n");
    write(root, ".devin/rules/agent.md", "---\ntrigger: agent\n---\nAgent.\n");
    const imported = devinConverter.import(root);
    expect(imported.rules).toEqual([
      { content: "Agent.", source: "agent.md" },
      { content: "Glob.", source: "glob.md" },
    ]);
    expect(itemFor(imported.items, "rule", "glob.md")?.reason).toContain("manual");
    expect(itemFor(imported.items, "rule", "agent.md")?.reason).toContain("manual");
  });
});

describe("Devin skills and commands", () => {
  it("exports a command as a skill and translates simple allowed tools", () => {
    const { root, items } = exportTo({
      commands: [{ name: "ship", description: "Ship", body: "Ship it.", allowedTools: ["Read", "Bash"] }],
    });
    const parsed = parseFrontmatter(read(root, ".devin/skills/ship/SKILL.md"));
    expect(parsed.data["allowed-tools"]).toEqual(["read", "exec"]);
    expect(parsed.content).toBe("Ship it.");
    expect(itemFor(items, "command", "ship")?.status).toBe("exact");
  });

  it("omits scoped or unknown tools and writes command agent lossy", () => {
    const { root, items } = exportTo({
      commands: [{ name: "run", body: "Run.", allowedTools: ["Bash(npm run:*)", "MCP"], agent: "reviewer" }],
    });
    const parsed = parseFrontmatter(read(root, ".devin/skills/run/SKILL.md"));
    expect(parsed.data["allowed-tools"]).toBeUndefined();
    expect(parsed.data.agent).toBe("reviewer");
    const item = itemFor(items, "command", "run");
    expect(item?.status).toBe("lossy");
    expect(item?.reason).toContain("allowed-tools");
    expect(item?.reason).toContain("agent");
  });

  it("puts a colliding command in the lowest unused numeric skill directory", () => {
    const { root, items } = exportTo({
      skills: [
        { name: "ship", body: "Skill body." },
        { name: "ship-2", body: "Taken suffix." },
      ],
      commands: [{ name: "ship", body: "Command body." }],
    });
    expect(read(root, ".devin/skills/ship/SKILL.md")).toContain("Skill body.");
    expect(read(root, ".devin/skills/ship-2/SKILL.md")).toContain("Taken suffix.");
    expect(read(root, ".devin/skills/ship-3/SKILL.md")).toContain("Command body.");
    expect(itemFor(items, "command", "ship")?.status).toBe("lossy");
  });

  it("numbers a duplicate exported skill lossy", () => {
    const { root, items } = exportTo({
      skills: [
        { name: "review", body: "First." },
        { name: "review", body: "Second." },
      ],
    });
    expect(read(root, ".devin/skills/review/SKILL.md")).toContain("First.");
    expect(read(root, ".devin/skills/review-2/SKILL.md")).toContain("Second.");
    expect(items.filter((item) => item.kind === "skill" && item.name === "review").map((item) => item.status)).toEqual(["exact", "lossy"]);
  });

  it("imports native direct-child skills in precedence order and drops shadows", () => {
    const root = tmpDir();
    write(root, ".devin/skills/review/SKILL.md", "---\nname: review\n---\nDevin.\n");
    write(root, ".cognition/skills/review/SKILL.md", "---\nname: review\n---\nCognition.\n");
    write(root, ".agents/skills/review/SKILL.md", "---\nname: review\n---\nShared.\n");
    write(root, ".agents/skills/shared/SKILL.md", "---\n---\nShared only.\n");
    const imported = devinConverter.import(root);
    expect(imported.skills).toEqual([
      { name: "review", description: undefined, body: "Devin." },
      { name: "shared", description: undefined, body: "Shared only." },
    ]);
    const dropped = imported.items.filter((item) => item.kind === "skill" && item.status === "dropped");
    expect(dropped).toHaveLength(2);
  });

  it("reports unsupported skill fields and ignores nested skill directories", () => {
    const root = tmpDir();
    write(root, ".devin/skills/review/SKILL.md", "---\nargument-hint: file\nagent: reviewer\ntriggers:\n  - user\n---\nReview.\n");
    write(root, ".devin/skills/nested/deep/SKILL.md", "---\nname: deep\n---\nDeep.\n");
    const imported = devinConverter.import(root);
    expect(imported.skills.map((skill) => skill.name)).toEqual(["review"]);
    const item = itemFor(imported.items, "skill", "review");
    expect(item?.status).toBe("lossy");
    expect(item?.reason).toContain("argument-hint");
    expect(item?.reason).toContain("agent");
    expect(item?.reason).toContain("triggers");
  });
});

describe("Devin agents", () => {
  it("exports model and translated tools while reporting unrepresentable fields", () => {
    const { root, items } = exportTo({
      agents: [{
        name: "reviewer",
        description: "Reviews",
        model: "opus",
        body: "Review.",
        tools: ["Read", "Grep"],
        skills: ["review"],
      }],
    });
    const parsed = parseFrontmatter(read(root, ".devin/agents/reviewer.md"));
    expect(parsed.data).toEqual({
      name: "reviewer",
      description: "Reviews",
      model: "opus",
      "allowed-tools": ["read", "grep"],
    });
    expect(parsed.content).toBe("Review.");
    const item = itemFor(items, "agent", "reviewer");
    expect(item?.status).toBe("lossy");
    expect(item?.reason).toContain("skills");
  });

  it("omits scoped agent tools and reports a built-in profile name", () => {
    const { root, items } = exportTo({
      agents: [{ name: "subagent_explore", body: "Explore.", tools: ["Bash(ls:*)"] }],
    });
    expect(parseFrontmatter(read(root, ".devin/agents/subagent_explore.md")).data["allowed-tools"]).toBeUndefined();
    const item = itemFor(items, "agent", "subagent_explore");
    expect(item?.status).toBe("lossy");
    expect(item?.reason).toContain("allowed-tools");
    expect(item?.reason).toContain("built-in");
  });

  it("imports directory agents, model and tools aliases", () => {
    const root = tmpDir();
    write(root, ".devin/agents/auditor/AGENT.md", "---\nname: auditor\ndescription: Audits\nmodel: sonnet\ntools:\n  - read\n  - exec\n---\nAudit it.\n");
    write(root, ".devin/agents/helper/agent.md", "---\ndescription: Helps\n---\nHelp.\n");
    const agents = devinConverter.import(root).agents;
    expect(agents).toContainEqual({
      name: "auditor",
      description: "Audits",
      model: "sonnet",
      body: "Audit it.",
      tools: ["Read", "Bash"],
    });
    expect(agents).toContainEqual({
      name: "helper",
      description: "Helps",
      model: undefined,
      body: "Help.",
      tools: undefined,
    });
  });

  it("prefers AGENT.md inside one directory and reports unsupported fields", () => {
    const root = tmpDir();
    write(root, ".devin/agents/auditor/AGENTS.md", "---\n---\nWrong precedence.\n");
    write(root, ".devin/agents/auditor/AGENT.md", "---\nmax-nesting: 2\n---\nAudit it.\n");
    const imported = devinConverter.import(root);
    expect(imported.agents[0].body).toBe("Audit it.");
    const item = itemFor(imported.items, "agent", "auditor");
    expect(item?.status).toBe("lossy");
    expect(item?.reason).toContain("max-nesting");
  });

  it("flat agents beat same-location directories and native locations follow precedence", () => {
    const root = tmpDir();
    write(root, ".devin/agents/auditor.md", "---\nname: auditor\n---\nFlat.\n");
    write(root, ".devin/agents/auditor/AGENT.md", "---\nname: auditor\n---\nDirectory.\n");
    write(root, ".cognition/agents/reviewer.md", "---\nname: reviewer\n---\nCognition.\n");
    write(root, ".agents/agents/reviewer.md", "---\nname: reviewer\n---\nShared.\n");
    const imported = devinConverter.import(root);
    expect(imported.agents).toEqual([
      { name: "auditor", description: undefined, model: undefined, body: "Flat.", tools: undefined },
      { name: "reviewer", description: undefined, model: undefined, body: "Cognition.", tools: undefined },
    ]);
    const dropped = imported.items.filter((item) => item.kind === "agent" && item.status === "dropped");
    expect(dropped.map((item) => item.name).sort()).toEqual(["auditor", "reviewer"]);
  });
});