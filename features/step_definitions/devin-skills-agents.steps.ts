import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { Given, Then } from "@cucumber/cucumber";
import { parseFrontmatter } from "../../src/utils.js";
import { pick, readOut } from "./antigravity-world.js";
import { type DevinWorld, withDevinConfig, writeSrc } from "./devin-world.js";

interface SkillsWorld extends DevinWorld {
  pairBodies?: Record<string, string>;
  agentBodies?: Record<string, string>;
}

const SKILL_PAIR_BODY = (top: string): string => `Skill body from ${top}.`;

/** Writes one skill of a duplicate pair, keyed by its top-level directory so Thens can tell them apart. */
const writePairSkill = (w: SkillsWorld, rel: string): void => {
  const top = rel.split("/")[0];
  const body = SKILL_PAIR_BODY(top);
  writeSrc(w, rel, `---\nname: review\ndescription: Reviews code.\n---\n${body}\n`);
  w.pairBodies = { ...w.pairBodies, [top]: body };
};

// --- Command Givens ---

Given(/^a command with allowed tools `([^`]+)` and `([^`]+)`$/, function (this: SkillsWorld, a: string, b: string) {
  withDevinConfig(this, { commands: [{ name: "ship", body: "Ship it.", allowedTools: [a, b] }] });
});

Given(/^a command with allowed tool `([^`]+)`$/, function (this: SkillsWorld, tool: string) {
  withDevinConfig(this, { commands: [{ name: "ship", body: "Ship it.", allowedTools: [tool] }] });
});

Given(/^a command with `agent: (\w+)`$/, function (this: SkillsWorld, agent: string) {
  withDevinConfig(this, { commands: [{ name: "ship", body: "Ship it.", agent }] });
});

// --- Skill import Givens ---

Given(/^`(\.claude\/skills\/[^`]+)` with body `([^`]+)`$/, function (this: SkillsWorld, rel: string, body: string) {
  const name = rel.split("/").at(-2) ?? "review";
  writeSrc(this, rel, `---\nname: ${name}\ndescription: A skill.\n---\n${body}\n`);
});

Given(
  /^`((?:\.devin|\.claude|\.agents|\.windsurf|\.codeium|\.cursor)\/skills\/[^`]+)` and `((?:\.devin|\.claude|\.agents|\.windsurf|\.codeium|\.cursor)\/skills\/[^`]+)`$/,
  function (this: SkillsWorld, first: string, second: string) {
    writePairSkill(this, first);
    writePairSkill(this, second);
  },
);

// --- Skill/command export Thens ---

Then(/^`(\.devin\/skills\/[^`]+)` exists with body `([^`]+)`$/, function (this: SkillsWorld, rel: string, body: string) {
  assert.equal(parseFrontmatter(readOut(this, rel)).content.trim(), body);
});

Then(
  /^the written skill frontmatter has `allowed-tools` containing `(\w+)` and `(\w+)`$/,
  function (this: SkillsWorld, a: string, b: string) {
    const dir = path.join(this.outDir, ".devin", "skills");
    const entries = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    assert.ok(entries.length > 0, "no skill written");
    const { data } = parseFrontmatter(readOut(this, path.join(".devin", "skills", entries[0], "SKILL.md")));
    const tools = String(data["allowed-tools"] ?? "");
    assert.ok(tools.includes(a) && tools.includes(b), tools);
  },
);

Then(/^the written skill frontmatter has `agent: (\w+)`$/, function (this: SkillsWorld, agent: string) {
  const dir = path.join(this.outDir, ".devin", "skills");
  const entries = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  assert.ok(entries.length > 0, "no skill written");
  const { data } = parseFrontmatter(readOut(this, path.join(".devin", "skills", entries[0], "SKILL.md")));
  assert.equal(data.agent, agent);
});

Then(/^the export item of kind `command` has status `(\w+)`$/, function (this: SkillsWorld, status: string) {
  pick(this, (i) => i.phase === "export" && i.kind === "command" && i.status === status);
});

Then(/^`(\.devin\/skills\/[^`]+)` holds the (skill|command)$/, function (this: SkillsWorld, rel: string, kind: string) {
  const body = parseFrontmatter(readOut(this, rel)).content;
  const expected = kind === "skill" ? this.config.skills[0].body : this.config.commands[0].body;
  assert.ok(body.includes(expected), body);
});

// --- Skill import Thens ---

Then(/^the imported skills include `(\w+)` with body `([^`]+)`$/, function (this: SkillsWorld, name: string, body: string) {
  const skill = this.imported.skills.find((s) => s.name === name);
  assert.ok(skill, JSON.stringify(this.imported.skills));
  assert.equal(skill.body.trim(), body);
});

Then(/^both skills import with name `(\w+)`$/, function (this: SkillsWorld, name: string) {
  const matches = this.imported.skills.filter((s) => s.name === name);
  assert.equal(matches.length, 2, JSON.stringify(this.imported.skills));
});

Then(/^their import items have status `(\w+)`$/, function (this: SkillsWorld, status: string) {
  const items = this.items.filter((i) => i.phase === "import" && i.kind === "skill" && i.status === status);
  assert.ok(items.length >= 2, JSON.stringify(this.items));
  this.selected = items[0];
});

Then(/^only the `\.devin` skill imports$/, function (this: SkillsWorld) {
  const matches = this.imported.skills.filter((s) => s.name === "review");
  assert.equal(matches.length, 1, JSON.stringify(this.imported.skills));
  assert.equal(matches[0].body.trim(), SKILL_PAIR_BODY(".devin"));
});

Then(/^the `\.agents` skill has an import item with status `(\w+)`$/, function (this: SkillsWorld, status: string) {
  pick(
    this,
    (i) =>
      i.phase === "import" && i.kind === "skill" && i.status === status &&
      (i.name.includes(".agents") || (i.reason ?? "").includes(".agents")),
  );
});

// --- Agent Givens ---

Given(/^an agent with `skills: \[(\w+)\]`$/, function (this: SkillsWorld, skill: string) {
  withDevinConfig(this, { agents: [{ name: "reviewer", description: "Reviews code.", body: "Review.", skills: [skill] }] });
});

Given(/^an agent named `(\w+)`$/, function (this: SkillsWorld, name: string) {
  withDevinConfig(this, { agents: [{ name, description: "An agent.", body: "Do the work." }] });
});

Given(
  /^`(\.devin\/agents\/[^`]+)` with `name`, `description`, `model` and a body$/,
  function (this: SkillsWorld, rel: string) {
    writeSrc(this, rel, "---\nname: auditor\ndescription: Audits code.\nmodel: opus\n---\nAudit the diff.\n");
  },
);

Given(/^`(\.devin\/agents\/[^`]+)` with a body$/, function (this: SkillsWorld, rel: string) {
  writeSrc(this, rel, "Audit the diff.\n");
});

const FLAT_AGENT_BODY = "Flat-file agent body.";
const DIR_AGENT_BODY = "Directory agent body.";

Given(
  /^`(\.devin\/agents\/\w+\.md)` and `(\.devin\/agents\/\w+\/AGENT\.md)` with the same effective name$/,
  function (this: SkillsWorld, flat: string, nested: string) {
    writeSrc(this, flat, `---\nname: auditor\ndescription: Audits code.\n---\n${FLAT_AGENT_BODY}\n`);
    writeSrc(this, nested, `---\nname: auditor\ndescription: Audits code.\n---\n${DIR_AGENT_BODY}\n`);
  },
);

// --- Agent Thens ---

Then(/^`\.devin\/agents\/(\w+)\.md` has `model: (\w+)`$/, function (this: SkillsWorld, name: string, model: string) {
  const { data } = parseFrontmatter(readOut(this, `.devin/agents/${name}.md`));
  assert.equal(data.model, model);
});

Then(/^its `allowed-tools` contains `(\w+)` and `(\w+)`$/, function (this: SkillsWorld, a: string, b: string) {
  const { data } = parseFrontmatter(readOut(this, ".devin/agents/reviewer.md"));
  const tools = String(data["allowed-tools"] ?? "");
  assert.ok(tools.includes(a) && tools.includes(b), tools);
});

Then(
  /^the config holds an agent `(\w+)` with that description, model and body$/,
  function (this: SkillsWorld, name: string) {
    const agent = this.imported.agents.find((a) => a.name === name);
    assert.ok(agent, JSON.stringify(this.imported.agents));
    assert.equal(agent.description, "Audits code.");
    assert.equal(agent.model, "opus");
    assert.equal(agent.body.trim(), "Audit the diff.");
  },
);

Then(/^the config holds an agent `(\w+)` with that body$/, function (this: SkillsWorld, name: string) {
  const agent = this.imported.agents.find((a) => a.name === name);
  assert.ok(agent, JSON.stringify(this.imported.agents));
  assert.equal(agent.body.trim(), "Audit the diff.");
});

Then(/^the export item for that agent has status `(\w+)`$/, function (this: SkillsWorld, status: string) {
  const { name } = this.config.agents[0];
  pick(this, (i) => i.phase === "export" && i.kind === "agent" && i.name === name && i.status === status);
});

Then(/^the flat-file agent imports$/, function (this: SkillsWorld) {
  assert.ok(
    this.imported.agents.some((a) => a.body.trim() === FLAT_AGENT_BODY),
    JSON.stringify(this.imported.agents),
  );
});

Then(/^the directory agent has status `(\w+)`$/, function (this: SkillsWorld, status: string) {
  pick(this, (i) => i.phase === "import" && i.kind === "agent" && i.status === status);
});
