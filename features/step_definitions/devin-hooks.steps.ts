import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { Given, Then, When } from "@cucumber/cucumber";
import { pick } from "./antigravity-world.js";
import { fire, type HooksWorld } from "./antigravity-hooks.steps.js";
import { type DevinWorld, devinHooksJson, withDevinConfig, writeOutJson, writeSrcJson } from "./devin-world.js";

type Json = Record<string, unknown>;

const HANDWRITTEN_SESSION_END = "./cleanup.sh";
const NATIVE_HOOK_COMMAND = "./devin-hook.sh";

interface DevinHooksWorld extends DevinWorld {
  hookEvent?: string;
  hookCommand?: string;
  hookFailClosed?: boolean;
  hookTimeout?: number;
  devinWrappers?: boolean;
  run: { status: number | null; stdout: string; stderr: string };
  seen: Json[];
}

const asHooksWorld = (w: DevinHooksWorld): HooksWorld => w as unknown as HooksWorld;

/** Entries of `.devin/hooks.v1.json` as a flat list of per-event objects. */
function hookEntries(w: DevinWorld, event?: string): Json[] {
  const json = devinHooksJson(w);
  const out: Json[] = [];
  for (const [key, value] of Object.entries(json)) {
    if (event && key !== event) continue;
    if (Array.isArray(value)) out.push(...(value as Json[]));
  }
  return out;
}

const entryCommand = (entry: Json): string => {
  if (typeof entry.command === "string") return entry.command;
  if (Array.isArray(entry.hooks)) return String((entry.hooks as Array<{ command?: string }>)[0]?.command ?? "");
  return "";
};

// --- Dialect Givens ---

Given(/^a hook with dialect `(\w+)`$/, function (this: DevinHooksWorld, dialect: string) {
  withDevinConfig(this, {
    hooks: [{ event: "PreToolUse", matcher: "Bash", command: "./guard.sh", dialect: dialect as "devin" }],
  });
});

Given(/^a Copilot-dialect hook on `(\w+)`$/, function (this: DevinHooksWorld, event: string) {
  withDevinConfig(this, { hooks: [{ event, command: "./guard.sh", dialect: "copilot" }] });
});

Given(/^a `devin`-dialect hook on `(\w+)`$/, function (this: DevinHooksWorld, event: string) {
  withDevinConfig(this, { hooks: [{ event, command: "./devin-hook.sh", dialect: "devin" }] });
});

Given(/^`\.devin\/hooks\.v1\.json` already holds a hand-written `(\w+)` entry$/, function (this: DevinHooksWorld, event: string) {
  writeOutJson(this, ".devin/hooks.v1.json", { [event]: [{ type: "command", command: HANDWRITTEN_SESSION_END }] });
});

// --- Hook file import Givens ---

Given(
  /^`\.devin\/hooks\.v1\.json` with a hand-written `(\w+)` command hook matching `([^`]+)`$/,
  function (this: DevinHooksWorld, event: string, matcher: string) {
    writeSrcJson(this, ".devin/hooks.v1.json", {
      [event]: [{ matcher, hooks: [{ type: "command", command: NATIVE_HOOK_COMMAND }] }],
    });
  },
);

Given(/^`\.claude\/settings\.json` with a `(\w+)` hook matching `([^`]+)`$/, function (this: DevinHooksWorld, event: string, matcher: string) {
  writeSrcJson(this, ".claude/settings.json", {
    hooks: { [event]: [{ matcher, hooks: [{ type: "command", command: "./claude-guard.sh" }] }] },
  });
});

Given(/^a Devin hook whose matcher is `(\[[^`]+\])`$/, function (this: DevinHooksWorld, list: string) {
  const matcher = JSON.parse(list) as string[];
  writeSrcJson(this, ".devin/hooks.v1.json", {
    PreToolUse: [{ matcher, hooks: [{ type: "command", command: NATIVE_HOOK_COMMAND }] }],
  });
});

// --- Wrapper source-command Givens (devin-only; the rest are shared with antigravity) ---

Given(/^a `failClosed` source command that exits `(\d+)`$/, function (this: DevinHooksWorld, code: string) {
  this.devinWrappers = true;
  this.hookFailClosed = true;
  this.hookCommand = `exit ${code}`;
});

Given(/^a `failClosed` source command that exceeds its timeout$/, function (this: DevinHooksWorld) {
  this.devinWrappers = true;
  this.hookFailClosed = true;
  this.hookTimeout = 1;
  this.hookCommand = "sleep 5";
});

// --- Wrapper Whens ---

When(
  /^the wrapper receives `tool_name: "(\w+)"` and `tool_input\.command: "([^"]+)"`$/,
  function (this: DevinHooksWorld, name: string, command: string) {
    this.devinWrappers = true;
    fire(asHooksWorld(this), "PreToolUse", { tool_name: name, tool_input: { command } });
  },
);

// --- Exported-file Thens ---

Then(/^`\.devin\/hooks\.v1\.json` holds command `([^`]+)`$/, function (this: DevinHooksWorld, command: string) {
  assert.ok(
    hookEntries(this).some((e) => entryCommand(e) === command),
    JSON.stringify(devinHooksJson(this)),
  );
});

Then(/^no wrapper is generated for it$/, function (this: DevinHooksWorld) {
  const dir = path.join(this.outDir, ".devin", "hooks");
  const wrappers = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".mjs")) : [];
  assert.deepEqual(wrappers, []);
});

Then(/^the export item reason names dialect `(\w+)`$/, function (this: DevinHooksWorld, dialect: string) {
  pick(this, (i) => i.phase === "export" && i.kind === "hook" && (i.reason ?? "").includes(dialect));
});

Then(
  /^`\.devin\/hooks\.v1\.json` holds a `(\w+)` entry whose command runs a `\.devin\/hooks\/\*\.mjs` wrapper$/,
  function (this: DevinHooksWorld, event: string) {
    const entries = hookEntries(this, event);
    assert.ok(entries.length > 0, `no ${event} entry`);
    const commands = entries.map(entryCommand);
    assert.ok(
      commands.some((c) => /\.devin\/hooks\/[^\s/]+\.mjs/.test(c) || /(^|\s)hooks\/[^\s/]+\.mjs/.test(c)),
      JSON.stringify(commands),
    );
  },
);

Then(/^`\.devin\/hooks\.v1\.json` holds a `(\w+)` entry$/, function (this: DevinHooksWorld, event: string) {
  assert.ok(hookEntries(this, event).length > 0, JSON.stringify(devinHooksJson(this)));
});

Then(/^the export item is not `(\w+)`$/, function (this: DevinHooksWorld, status: string) {
  assert.notEqual(pick(this, () => true).status, status, JSON.stringify(this.items));
});

Then(/^the written matcher matches `(\w+)`, `(\w+)` and `(\w+)`$/, function (this: DevinHooksWorld, a: string, b: string, c: string) {
  const entries = hookEntries(this);
  assert.ok(entries.length > 0, "no hook entries written");
  const matcher = String(entries.map((e) => e.matcher ?? "").find((m) => m !== "") ?? "");
  assert.ok(matcher !== "", "no matcher written");
  const re = new RegExp(`^(?:${matcher})$`);
  for (const name of [a, b, c]) assert.ok(re.test(name), `${name} not matched by ${matcher}`);
});

Then(/^the written file still holds that `(\w+)` entry$/, function (this: DevinHooksWorld, event: string) {
  assert.ok(
    hookEntries(this, event).some((e) => entryCommand(e) === HANDWRITTEN_SESSION_END),
    JSON.stringify(devinHooksJson(this)),
  );
});

// --- Import Thens ---

Then(/^the imported hook has dialect `(\w+)`, matcher `([^`]+)` and the same command$/, function (this: DevinHooksWorld, dialect: string, matcher: string) {
  const [hook] = this.imported.hooks;
  assert.ok(hook, JSON.stringify(this.imported.hooks));
  assert.equal(hook.dialect, dialect);
  assert.equal(hook.matcher, matcher);
  assert.equal(hook.command, NATIVE_HOOK_COMMAND);
});

Then(/^the imported hook has no `devin` dialect and keeps matcher `([^`]+)`$/, function (this: DevinHooksWorld, matcher: string) {
  const [hook] = this.imported.hooks;
  assert.ok(hook, JSON.stringify(this.imported.hooks));
  assert.notEqual(hook.dialect, "devin");
  assert.equal(hook.matcher, matcher);
});

Then(/^the imported matcher matches both `(\w+)` and `(\w+)`$/, function (this: DevinHooksWorld, a: string, b: string) {
  const [hook] = this.imported.hooks;
  assert.ok(hook?.matcher, JSON.stringify(this.imported.hooks));
  const re = new RegExp(`^(?:${hook.matcher})$`);
  assert.ok(re.test(a), `${a} not matched by ${hook.matcher}`);
  assert.ok(re.test(b), `${b} not matched by ${hook.matcher}`);
});

// --- Wrapper output Thens (devin-only shapes) ---

Then(/^stdout has `(\w+)\.(\w+)` equal to `([^`]+)`$/, function (this: DevinHooksWorld, outer: string, inner: string, value: string) {
  const json = JSON.parse(this.run.stdout) as Record<string, Record<string, unknown>>;
  assert.equal(json[outer]?.[inner], value, this.run.stdout);
});
