import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { Given, Then, When } from "@cucumber/cucumber";
import { parseFrontmatter } from "../../src/utils.js";
import {
  type AgyWorld,
  emptyConfig,
  exportAgy,
  outExists,
  pick,
  readOut,
  tmpDir,
  writeFile,
} from "./antigravity-world.js";

const withConfig = (w: AgyWorld, patch: Partial<ReturnType<typeof emptyConfig>>): void => {
  w.config = { ...emptyConfig(), ...patch };
};

/** Frontmatter and body of the only rule file the export wrote. */
function writtenRule(w: AgyWorld): { data: Record<string, unknown>; content: string } {
  const dir = path.join(w.outDir, ".agents", "rules");
  const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  assert.equal(files.length, 1, `rule files: ${JSON.stringify(files)}`);
  return parseFrontmatter(readOut(w, path.join(".agents", "rules", files[0])));
}

const readJson = (w: AgyWorld, rel: string): Record<string, unknown> => JSON.parse(readOut(w, rel));

// Targets differ only in which mcp_config.json they write; a scenario exports exactly one.
const MCP_CONFIG_CANDIDATES = [".devin/mcp_config.json", ".agents/mcp_config.json"];

const mcpServer = (w: AgyWorld, name: string): Record<string, unknown> => {
  const rel = MCP_CONFIG_CANDIDATES.find((candidate) => outExists(w, candidate)) ?? MCP_CONFIG_CANDIDATES[1];
  return (readJson(w, rel).mcpServers as Record<string, Record<string, unknown>>)[name];
};

// --- Registered target ---

Given(/^a source project holding `CLAUDE\.md`$/, function (this: AgyWorld) {
  this.src = tmpDir();
  writeFile(this.src, "CLAUDE.md", "# Rules\nBe brief.\n");
});

Given(/^a directory holding `(\.agents\/[^`]+)`$/, function (this: AgyWorld, rel: string) {
  this.src = tmpDir();
  writeFile(this.src, rel, "# antigravity\n");
});

Then(/^`<out>\/([^`]+)` exists$/, function (this: AgyWorld, rel: string) {
  assert.ok(fs.existsSync(path.join(this.out, rel)), `${rel} missing under ${this.out}`);
});

Then(/^stdout contains `([^`]+)`$/, function (this: AgyWorld, text: string) {
  assert.ok(this.stdout.includes(text), this.stdout);
});

// --- Rules export ---

Given(
  /^a Cursor source rule with `globs: "([^"]+)"` and no `alwaysApply`$/,
  function (this: AgyWorld, globs: string) {
    withConfig(this, { rules: [{ content: "Scoped rule body.", source: "ts-style.mdc", globs }] });
  },
);

Given(
  /^a source rule with `description: "([^"]+)"` and no `globs`$/,
  function (this: AgyWorld, description: string) {
    withConfig(this, { rules: [{ content: "Agent-requested rule body.", source: "api.mdc", description }] });
  },
);

Given(/^a scoped rule whose content is (\d{1,3}),(\d{3}) bytes$/, function (this: AgyWorld, hi: string, lo: string) {
  withConfig(this, { rules: [{ content: "x".repeat(Number(hi + lo)), source: "big.mdc", globs: "*.ts" }] });
});

When("exporting any config with an always-on rule to `antigravity`", function (this: AgyWorld) {
  withConfig(this, { rules: [{ content: "Always on.", source: "CLAUDE.md", alwaysApply: true }] });
  exportAgy(this);
});

Then(
  /^`\.agents\/rules\/<name>\.md` has frontmatter `trigger: (\w+)` and `globs: "([^"]+)"`$/,
  function (this: AgyWorld, trigger: string, globs: string) {
    const { data } = writtenRule(this);
    assert.equal(data.trigger, trigger);
    assert.equal(data.globs, globs);
  },
);

Then(
  /^`\.agents\/rules\/<name>\.md` has `trigger: (\w+)` and that description$/,
  function (this: AgyWorld, trigger: string) {
    const { data } = writtenRule(this);
    assert.equal(data.trigger, trigger);
    assert.equal(data.description, this.config.rules[0].description);
  },
);

Then(/^`AGENTS\.md` does not contain that rule text$/, function (this: AgyWorld) {
  const agentsMd = outExists(this, "AGENTS.md") ? readOut(this, "AGENTS.md") : "";
  assert.ok(!agentsMd.includes(this.config.rules[0].content), agentsMd);
});

Then(/^no file named `([^`]+)` is written$/, function (this: AgyWorld, name: string) {
  const written = fs.readdirSync(this.outDir, { recursive: true }).map(String);
  assert.ok(written.some((f) => path.basename(f) === "AGENTS.md"), "AGENTS.md was not written");
  assert.deepEqual(
    written.filter((f) => path.basename(f) === name),
    [],
  );
});

// --- Rules import ---

Given(
  /^`(\.agents\/rules\/[^`]+)` with `trigger: (\w+)` and `globs: "([^"]+)"`$/,
  function (this: AgyWorld, rel: string, trigger: string, globs: string) {
    this.srcDir = tmpDir();
    writeFile(this.srcDir, rel, `---\ntrigger: ${trigger}\nglobs: "${globs}"\n---\nScoped body.\n`);
  },
);

Given(/^`(\.agents\/rules\/[^`]+)` with no frontmatter$/, function (this: AgyWorld, rel: string) {
  this.srcDir = tmpDir();
  writeFile(this.srcDir, rel, "Plain body, no frontmatter.\n");
});

Given(/^`AGENTS\.md` and `GEMINI\.md` with identical content$/, function (this: AgyWorld) {
  this.srcDir = tmpDir();
  for (const file of ["AGENTS.md", "GEMINI.md"]) writeFile(this.srcDir, file, "Shared instructions.\n");
});

Then(/^the imported rule has `globs` equal to `([^`]+)`$/, function (this: AgyWorld, globs: string) {
  assert.equal(this.imported.rules.length, 1, JSON.stringify(this.imported.rules));
  assert.equal(this.imported.rules[0].globs, globs);
});

Then(
  /^an import item of kind `rule` named `([^`]+)` has status `(\w+)`$/,
  function (this: AgyWorld, name: string, status: string) {
    pick(this, (i) => i.phase === "import" && i.kind === "rule" && i.name === name && i.status === status);
  },
);

Then(/^exactly one imported rule has that content$/, function (this: AgyWorld) {
  const content = fs.readFileSync(path.join(this.srcDir, "AGENTS.md"), "utf-8").trim();
  const matches = this.imported.rules.filter((r) => r.content.trim() === content);
  assert.equal(matches.length, 1, JSON.stringify(this.imported.rules));
});

// --- Rule size limit ---

Then(/^the export item for that rule has status `(\w+)`$/, function (this: AgyWorld, status: string) {
  const { source } = this.config.rules[0];
  pick(this, (i) => i.kind === "rule" && i.name === source && i.status === status);
});

// --- Skills and commands ---

Given(/^a command named `(\w+)` with body `([^`]+)`$/, function (this: AgyWorld, name: string, body: string) {
  withConfig(this, { commands: [{ name, body }] });
});

Given(/^a skill `(\w+)` and a command `(\w+)`$/, function (this: AgyWorld, skill: string, command: string) {
  withConfig(this, {
    skills: [{ name: skill, body: "Skill body." }],
    commands: [{ name: command, body: "Command body." }],
  });
});

Given(/^`(\.agents\/workflows\/[^`]+)` with body `([^`]+)`$/, function (this: AgyWorld, rel: string, body: string) {
  this.srcDir = tmpDir();
  writeFile(this.srcDir, rel, `${body}\n`);
});

Then(/^`(\.agents\/skills\/[^`]+)` exists with body `([^`]+)`$/, function (this: AgyWorld, rel: string, body: string) {
  assert.equal(parseFrontmatter(readOut(this, rel)).content.trim(), body);
});

Then(
  /^the export item of kind `command` named `([^`]+)` has status `(\w+)`$/,
  function (this: AgyWorld, name: string, status: string) {
    pick(this, (i) => i.phase === "export" && i.kind === "command" && i.name === name && i.status === status);
  },
);

Then(/^the config holds a command named `([^`]+)`$/, function (this: AgyWorld, name: string) {
  assert.ok(this.imported.commands.some((c) => c.name === name), JSON.stringify(this.imported.commands));
});

Then(/^both `([^`]+)` and `([^`]+)` exist$/, function (this: AgyWorld, a: string, b: string) {
  assert.ok(outExists(this, a), `${a} missing`);
  assert.ok(outExists(this, b), `${b} missing`);
});

// --- Agents ---

Given(
  /^an agent `(\w+)` with `model: (\w+)` and `tools: \[([^\]]+)\]`$/,
  function (this: AgyWorld, name: string, model: string, tools: string) {
    withConfig(this, { agents: [{ name, description: "Reviews code.", body: "Review.", model, tools: tools.split(/,\s*/) }] });
  },
);

Given(
  /^`(\.agents\/agents\/[^`]+)` with `name`, `description` and a body$/,
  function (this: AgyWorld, rel: string) {
    this.srcDir = tmpDir();
    writeFile(this.srcDir, rel, `---\nname: ${path.basename(rel, ".md")}\ndescription: Audits code.\n---\nAudit the diff.\n`);
  },
);

Then(/^`\.agents\/agents\/(\w+)\.md` has no `model` and no `tools` key$/, function (this: AgyWorld, name: string) {
  const { data } = parseFrontmatter(readOut(this, `.agents/agents/${name}.md`));
  assert.ok(!("model" in data) && !("tools" in data), JSON.stringify(data));
});

Then(/^the export item for `(\w+)` has status `(\w+)`$/, function (this: AgyWorld, name: string, status: string) {
  pick(this, (i) => i.phase === "export" && i.kind === "agent" && i.name === name && i.status === status);
});

Then(
  /^the config holds an agent `(\w+)` with that description and body$/,
  function (this: AgyWorld, name: string) {
    const { data, content } = parseFrontmatter(fs.readFileSync(path.join(this.srcDir, ".agents/agents", `${name}.md`), "utf-8"));
    const agent = this.imported.agents.find((a) => a.name === name);
    assert.ok(agent, JSON.stringify(this.imported.agents));
    assert.equal(agent.description, data.description);
    assert.equal(agent.body.trim(), content.trim());
  },
);

// --- MCP ---

Given(/^an http MCP server `(\w+)` with url `([^`]+)`$/, function (this: AgyWorld, name: string, url: string) {
  withConfig(this, { mcpServers: [{ name, type: "http", url }] });
});

Given(/^a stdio server with `env: \{(\w+): "([^"]+)"\}`$/, function (this: AgyWorld, key: string, value: string) {
  withConfig(this, { mcpServers: [{ name: "tool", type: "stdio", command: "node", args: ["server.js"], env: { [key]: value } }] });
});

Given(/^`(\.agents\/mcp_config\.json)` with a server holding `(\w+)`$/, function (this: AgyWorld, rel: string, key: string) {
  this.srcDir = tmpDir();
  writeFile(this.srcDir, rel, JSON.stringify({ mcpServers: { legacy: { [key]: "https://legacy.example/mcp" } } }));
});

Then(/^`mcpServers\.(\w+)\.(\w+)` equals `([^`]+)`$/, function (this: AgyWorld, name: string, key: string, value: string) {
  assert.equal(mcpServer(this, name)[key], value);
});

Then(/^`mcpServers\.(\w+)` has no `(\w+)` key$/, function (this: AgyWorld, name: string, key: string) {
  const entry = mcpServer(this, name);
  assert.ok(entry && !(key in entry), JSON.stringify(entry));
});

Then(/^the export item for that server has status `(\w+)`$/, function (this: AgyWorld, status: string) {
  const { name } = this.config.mcpServers[0];
  pick(this, (i) => i.phase === "export" && i.kind === "mcp" && i.name === name && i.status === status);
});

Then(/^the server imports with type `(\w+)`$/, function (this: AgyWorld, type: string) {
  assert.equal(this.imported.mcpServers.length, 1, JSON.stringify(this.imported.mcpServers));
  assert.equal(this.imported.mcpServers[0].type, type);
  assert.equal(this.imported.mcpServers[0].url, "https://legacy.example/mcp");
});