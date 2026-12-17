import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { Given, Then } from "@cucumber/cucumber";
import { parseFrontmatter } from "../../src/utils.js";
import { type AgyWorld, outExists, pick, readOut } from "./antigravity-world.js";
import {
  DEVIN_DIR,
  type DevinWorld,
  srcRoot,
  withDevinConfig,
  writeSrc,
  writeSrcJson,
  writtenDevinRule,
} from "./devin-world.js";

interface RulesWorld extends DevinWorld {
  lastRuleBody?: string;
}

const writeRule = (w: RulesWorld, rel: string, content: string): void => {
  writeSrc(w, rel, content);
  w.lastRuleBody = parseFrontmatter(content).content.trim();
};

const SHARED_INSTRUCTIONS = "Shared standard instructions.";

// --- Rules export Givens ---

Given(/^a rule with no `globs` and no `description`$/, function (this: RulesWorld) {
  withDevinConfig(this, { rules: [{ content: "Always-on rule body.", source: "plain.md", alwaysApply: true }] });
});

Given(
  /^a source rule with `globs: "([^"]+)"` and `description: "([^"]+)"`$/,
  function (this: RulesWorld, globs: string, description: string) {
    withDevinConfig(this, { rules: [{ content: "Scoped rule body.", source: "ts.mdc", globs, description }] });
  },
);

Given(
  /^a source rule with `alwaysApply: true`, `globs: "([^"]+)"` and a description$/,
  function (this: RulesWorld, globs: string) {
    withDevinConfig(this, {
      rules: [{ content: "Always rule body.", source: "always.mdc", globs, description: "A description.", alwaysApply: true }],
    });
  },
);

// --- Rules export Thens ---

Then(
  /^`\.devin\/rules\/<name>\.md` has frontmatter `trigger: (\w+)` and `globs: "([^"]+)"`$/,
  function (this: RulesWorld, trigger: string, globs: string) {
    const { data } = writtenDevinRule(this);
    assert.equal(data.trigger, trigger);
    assert.equal(data.globs, globs);
  },
);

Then(
  /^`\.devin\/rules\/<name>\.md` has `trigger: (\w+)` and that description$/,
  function (this: RulesWorld, trigger: string) {
    const { data } = writtenDevinRule(this);
    assert.equal(data.trigger, trigger);
    assert.equal(data.description, this.config.rules[0].description);
  },
);

Then(
  /^a file under `\.devin\/rules\/` contains the rule text with `trigger: (\w+)`$/,
  function (this: RulesWorld, trigger: string) {
    const dir = path.join(this.outDir, DEVIN_DIR, "rules");
    const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    const hit = files.some((file) => {
      const { data, content } = parseFrontmatter(readOut(this, path.join(DEVIN_DIR, "rules", file)));
      return data.trigger === trigger && content.includes(this.config.rules[0].content);
    });
    assert.ok(hit, `no ${trigger} rule with the rule text in ${JSON.stringify(files)}`);
  },
);

Then(/^no root `AGENTS\.md` is written$/, function (this: RulesWorld) {
  assert.ok(!outExists(this, "AGENTS.md"), "root AGENTS.md was written");
});

Then(/^the written rule has `trigger: (\w+)`(?: and `globs: "([^"]+)"`)?$/, function (this: RulesWorld, trigger: string, globs?: string) {
  const { data } = writtenDevinRule(this);
  assert.equal(data.trigger, trigger);
  if (globs != null) assert.equal(data.globs, globs);
});

Then(/^the written rule has no `(\w+)`$/, function (this: RulesWorld, key: string) {
  assert.ok(!(key in writtenDevinRule(this).data), JSON.stringify(writtenDevinRule(this).data));
});

// --- Native rules import Givens ---

Given(
  /^`(\.devin\/rules\/[^`]+)` with `trigger: (\w+)` and `globs: "([^"]+)"`$/,
  function (this: RulesWorld, rel: string, trigger: string, globs: string) {
    writeRule(this, rel, `---\ntrigger: ${trigger}\nglobs: "${globs}"\n---\nScoped devin rule body.\n`);
  },
);

Given(/^`(\.devin\/rules\/[^`]+)` with no frontmatter$/, function (this: RulesWorld, rel: string) {
  writeRule(this, rel, "Plain devin rule body, no frontmatter.\n");
});

Given(
  /^`(\.devin\/rules\/[^`]+)` with unknown `trigger` and `globs: "([^"]+)"`$/,
  function (this: RulesWorld, rel: string, globs: string) {
    writeRule(this, rel, `---\ntrigger: something_unknown\nglobs: "${globs}"\n---\nUnknown-trigger rule body.\n`);
  },
);

Given(
  /^`(\.devin\/rules\/[^`]+)` with `trigger: (\w+)`, `globs: "([^"]+)"` and a description$/,
  function (this: RulesWorld, rel: string, trigger: string, globs: string) {
    writeRule(this, rel, `---\ntrigger: ${trigger}\nglobs: "${globs}"\ndescription: Dual activation rule.\n---\nDual rule body.\n`);
  },
);

Given(/^`(\.devin\/rules\/[^`]+)` with `trigger: (\w+)` and no `globs`$/, function (this: RulesWorld, rel: string, trigger: string) {
  writeRule(this, rel, `---\ntrigger: ${trigger}\n---\nGlob-less rule body.\n`);
});

Given(/^`(\.cognition\/rules\/[^`]+)` with `trigger: (\w+)`$/, function (this: RulesWorld, rel: string, trigger: string) {
  writeRule(this, rel, `---\ntrigger: ${trigger}\n---\nLegacy cognition rule body.\n`);
});

// --- Rules import Thens ---

Then(/^the imported rules include that rule$/, function (this: RulesWorld) {
  assert.ok(
    this.imported.rules.some((r) => r.content.trim() === this.lastRuleBody),
    JSON.stringify(this.imported.rules),
  );
});

Then(/^the imported rule preserves the globs and description$/, function (this: RulesWorld) {
  assert.equal(this.imported.rules.length, 1, JSON.stringify(this.imported.rules));
  const [rule] = this.imported.rules;
  assert.equal(rule.globs, "*.ts");
  assert.equal(rule.description, "Dual activation rule.");
});

Then(/^the imported rule has no activation fields$/, function (this: RulesWorld) {
  assert.equal(this.imported.rules.length, 1, JSON.stringify(this.imported.rules));
  const [rule] = this.imported.rules;
  assert.ok(!rule.globs && !rule.description && !rule.alwaysApply, JSON.stringify(rule));
});

Then(/^its import item has status `(\w+)`$/, function (this: AgyWorld, status: string) {
  pick(this, (i) => i.phase === "import" && i.status === status);
});

Then(/^that rule is absent$/, function (this: RulesWorld) {
  assert.ok(
    !this.imported.rules.some((r) => r.content.trim() === this.lastRuleBody),
    JSON.stringify(this.imported.rules),
  );
});

// --- Compatibility import Givens ---

Given(/^`(\.cursor\/rules\/[^`]+\.mdc)` with `globs: "([^"]+)"`$/, function (this: RulesWorld, rel: string, globs: string) {
  writeRule(this, rel, `---\nglobs: "${globs}"\n---\nCursor scoped rule body.\n`);
});

Given(/^`(\.cursor\/rules\/[^`]+)` with a rule$/, function (this: RulesWorld, rel: string) {
  writeRule(this, rel, "Cursor plain rule body.\n");
});

Given(/^`(\.claude\/skills\/[^`]+)`$/, function (this: RulesWorld, rel: string) {
  writeSrc(this, rel, "---\nname: review\ndescription: Reviews code.\n---\nReview the change.\n");
});

Given(/^`(\.devin\/global_rules\.md)` and `(\.windsurf\/global_rules\.md)`$/, function (this: RulesWorld, devinRel: string, windsurfRel: string) {
  writeSrc(this, devinRel, "Devin global rules body.\n");
  writeRule(this, windsurfRel, "Windsurf global rules body.\n");
});

Given(/^`AGENTS\.md` and `CLAUDE\.md` with identical content$/, function (this: RulesWorld) {
  srcRoot(this);
  for (const file of ["AGENTS.md", "CLAUDE.md"]) writeSrc(this, file, `${SHARED_INSTRUCTIONS}\n`);
});

Given(/^`\.devin\/config\.json` with `read_config_from\.(\w+)` equal to (true|false)$/, function (this: RulesWorld, provider: string, value: string) {
  writeSrcJson(this, ".devin/config.json", { read_config_from: { [provider]: value === "true" } });
});

Given(/^`\.devin\/config\.json` has no `read_config_from\.(\w+)` key$/, function (this: RulesWorld, provider: string) {
  writeSrcJson(this, ".devin/config.json", { read_config_from: { other_provider: true } });
});

Given(/^`\.devin\/config\.local\.json` with `read_config_from\.(\w+)` equal to (true|false)$/, function (this: RulesWorld, provider: string, value: string) {
  writeSrcJson(this, ".devin/config.local.json", { read_config_from: { [provider]: value === "true" } });
});

Given(/^root `(AGENTS\.md|CLAUDE\.md)`$/, function (this: RulesWorld, file: string) {
  writeRule(this, file, `Standard instructions from ${file}.\n`);
});

// --- Compatibility import Thens ---

Then(/^the imported rules include a rule scoped to `([^`]+)`$/, function (this: RulesWorld, globs: string) {
  assert.ok(
    this.imported.rules.some((r) => r.globs?.includes(globs)),
    JSON.stringify(this.imported.rules),
  );
});

Then(/^the skill `(\w+)` is absent$/, function (this: RulesWorld, name: string) {
  assert.ok(!this.imported.skills.some((s) => s.name === name), JSON.stringify(this.imported.skills));
});

Then(/^the skill `(\w+)` is present$/, function (this: RulesWorld, name: string) {
  assert.ok(this.imported.skills.some((s) => s.name === name), JSON.stringify(this.imported.skills));
});

Then(/^the `\.windsurf\/global_rules\.md` rule is absent$/, function (this: RulesWorld) {
  assert.ok(
    !this.imported.rules.some((r) => r.content.includes("Windsurf global rules body.")),
    JSON.stringify(this.imported.rules),
  );
});

Then(/^two imported rules have that content$/, function (this: RulesWorld) {
  const matches = this.imported.rules.filter((r) => r.content.trim() === SHARED_INSTRUCTIONS);
  assert.equal(matches.length, 2, JSON.stringify(this.imported.rules));
});

Then(/^the `(AGENTS\.md|CLAUDE\.md)` rule is absent$/, function (this: RulesWorld, file: string) {
  const body = `Standard instructions from ${file}.`;
  assert.ok(!this.imported.rules.some((r) => r.content.includes(body)), JSON.stringify(this.imported.rules));
});
