import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  importDevinCompatRules,
  importDevinCompatSkills,
  readDevinCompatConfig,
} from "../src/converters/devin-compat.js";

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "harnessport-devin-compat-"));
}

function write(root: string, rel: string, content: string): void {
  const filePath = path.join(root, rel);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function rules(root: string) {
  return importDevinCompatRules(root, readDevinCompatConfig(root));
}

function skills(root: string) {
  return importDevinCompatSkills(root, readDevinCompatConfig(root));
}

describe("Devin compatibility configuration", () => {
  it("resolves precedence independently for each provider key", () => {
    const root = tmpDir();
    write(root, ".devin/config.json", JSON.stringify({
      read_config_from: { claude: true, cursor: false },
    }));
    write(root, ".devin/config.local.json", JSON.stringify({
      read_config_from: { claude: false, windsurf: false, codex: true },
    }));

    const compat = readDevinCompatConfig(root);
    expect(compat.useLegacyCognition).toBe(false);
    expect(compat.providerEnabled("claude")).toBe(true);
    expect(compat.providerEnabled("cursor")).toBe(false);
    expect(compat.providerEnabled("windsurf")).toBe(false);
    expect(compat.providerEnabled("codex")).toBe(true);
    expect(compat.providerEnabled("zed")).toBe(true);
  });

  it("uses legacy .cognition config only when no .devin directory exists", () => {
    const legacy = tmpDir();
    write(legacy, ".cognition/config.json", JSON.stringify({
      read_config_from: { cursor: false },
    }));
    const legacyConfig = readDevinCompatConfig(legacy);
    expect(legacyConfig.useLegacyCognition).toBe(true);
    expect(legacyConfig.providerEnabled("cursor")).toBe(false);

    const devinPresent = tmpDir();
    write(devinPresent, ".cognition/config.json", JSON.stringify({
      read_config_from: { cursor: false },
    }));
    fs.mkdirSync(path.join(devinPresent, ".devin"));
    const devinConfig = readDevinCompatConfig(devinPresent);
    expect(devinConfig.useLegacyCognition).toBe(false);
    expect(devinConfig.providerEnabled("cursor")).toBe(true);
  });
});

describe("Devin compatibility rules", () => {
  it("imports no Cursor rules or skills when the provider is disabled", () => {
    const root = tmpDir();
    write(root, ".devin/config.json", JSON.stringify({
      read_config_from: { cursor: false },
    }));
    write(root, ".cursor/rules/api.mdc", "---\nglobs: \"src/**\"\n---\nCursor rule.\n");
    write(root, ".cursor/skills/review/SKILL.md", "---\nname: review\n---\nReview.\n");

    expect(rules(root).rules).toEqual([]);
    expect(skills(root).skills).toEqual([]);
  });

  it("imports recursive Cursor mdc and Windsurf md rules while excluding Cursor md files", () => {
    const root = tmpDir();
    write(root, ".cursor/rules/nested/api.mdc", "---\nglobs: \"src/**\"\n---\nCursor nested.\n");
    write(root, ".cursor/rules/ignored.md", "Cursor markdown.\n");
    write(root, ".windsurf/rules/nested/style.md", "---\ntrigger: glob\nglobs: \"*.ts\"\n---\nWindsurf nested.\n");

    const imported = rules(root).rules;
    expect(imported.find((rule) => rule.content === "Cursor nested.")).toMatchObject({
      source: "api.mdc",
      globs: "src/**",
    });
    expect(imported.find((rule) => rule.content === "Windsurf nested.")).toMatchObject({
      source: "style.md",
      globs: "*.ts",
    });
    expect(imported.some((rule) => rule.content === "Cursor markdown.")).toBe(false);
  });

  it("forces Cursor alwaysApply rules always-on and reports discarded activation fields", () => {
    const root = tmpDir();
    write(root, ".cursor/rules/api.mdc", "---\nalwaysApply: true\nglobs: \"src/**\"\ndescription: API rules\n---\nAlways.\n");

    const imported = rules(root);
    expect(imported.rules[0]).toEqual({ content: "Always.", source: "api.mdc", alwaysApply: true });
    expect(imported.items[0]).toMatchObject({ kind: "rule", name: "api.mdc", status: "lossy" });
  });

  it("suppresses the Windsurf global file only when a Devin global file exists", () => {
    const suppressed = tmpDir();
    write(suppressed, ".devin/global_rules.md", "Devin global.\n");
    write(suppressed, ".windsurf/global_rules.md", "Windsurf global.\n");
    expect(rules(suppressed).rules.some((rule) => rule.content === "Windsurf global.\n")).toBe(false);

    const imported = tmpDir();
    write(imported, ".windsurf/global_rules.md", "Windsurf global.\n");
    expect(rules(imported).rules).toContainEqual({
      content: "Windsurf global.\n",
      source: "global_rules.md",
      alwaysApply: true,
    });
  });

  it("imports identical standard and Claude root files without content dedupe", () => {
    const root = tmpDir();
    write(root, "AGENTS.md", "Same instructions.\n");
    write(root, "CLAUDE.md", "Same instructions.\n");

    const matching = rules(root).rules.filter((rule) => rule.content === "Same instructions.\n");
    expect(matching).toHaveLength(2);
    expect(matching.map((rule) => rule.source).sort()).toEqual(["AGENTS.md", "CLAUDE.md"]);
    expect(matching.every((rule) => rule.alwaysApply === true)).toBe(true);
  });
});

describe("Devin compatibility skills", () => {
  it("imports direct-child skills and ignores nested skill directories", () => {
    const root = tmpDir();
    write(root, ".claude/skills/direct/SKILL.md", "---\nname: direct\n---\nDirect.\n");
    write(root, ".claude/skills/nested/review/SKILL.md", "---\nname: review\n---\nNested.\n");

    expect(skills(root).skills).toEqual([{ name: "direct", description: undefined, body: "Direct." }]);
  });

  it("imports duplicate compatibility skills and reports every duplicate lossy", () => {
    const root = tmpDir();
    write(root, ".claude/skills/review/SKILL.md", "---\nname: review\n---\nClaude review.\n");
    write(root, ".cursor/skills/review/SKILL.md", "---\nname: review\n---\nCursor review.\n");

    const imported = skills(root);
    expect(imported.skills).toEqual([
      { name: "review", description: undefined, body: "Cursor review." },
      { name: "review", description: undefined, body: "Claude review." },
    ]);
    const duplicateItems = imported.items.filter((item) =>
      item.kind === "skill" && item.name === "review" && item.reason?.includes("provider-qualified")
    );
    expect(duplicateItems).toHaveLength(2);
    expect(duplicateItems.every((item) => item.status === "lossy")).toBe(true);
  });

  it("does not invent provider-qualified skill names", () => {
    const root = tmpDir();
    write(root, ".windsurf/skills/review/SKILL.md", "---\n---\nWindsurf review.\n");
    write(root, ".codeium/skills/review/SKILL.md", "---\n---\nCodeium review.\n");

    expect(skills(root).skills.map((skill) => skill.name)).toEqual(["review", "review"]);
  });
});
