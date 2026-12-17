import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { Before, Given, Then, When } from "@cucumber/cucumber";
import { roundTripLoss } from "../../src/compare.js";
import { antigravityConverter } from "../../src/converters/antigravity.js";
import { cursorConverter } from "../../src/converters/cursor.js";
import { devinConverter } from "../../src/converters/devin.js";
import type { Converter } from "../../src/converters/types.js";
import { ALL_CONVERTERS, CONVERTERS } from "../../src/matrix.js";
import type { HarnessConfig, Hook, PermissionEntry } from "../../src/schema.js";
import { type AgyWorld, emptyConfig, exportAgy, pick, tmpDir } from "./antigravity-world.js";

type Json = Record<string, unknown>;

// `run` is also what cursor-wrapper.steps.ts reads for the shared `the wrapper exits \`N\`` step.
export interface HooksWorld extends AgyWorld {
  run: { status: number | null; stdout: string; stderr: string };
  hookEvent?: string;
  hookCommand?: string;
  hookFailClosed?: boolean;
  hookTimeout?: number;
  seen: Json[];
  pairs: Array<{ label: string; unaccounted: unknown[] }>;
  /** Set by the Before hook for devin-target.feature scenarios: the shared wrapper harness drives Devin. */
  devinWrappers?: boolean;
}

Before(function (this: HooksWorld, scenario: { pickle?: { uri?: string } }) {
  if (scenario?.pickle?.uri?.includes("devin-target")) this.devinWrappers = true;
});

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../tests/fixtures");
const FIXTURE_DIRS: Record<string, string> = {
  claude: "sample-project",
  opencode: "opencode-project",
  cursor: "cursor-project",
  copilot: "copilot-project",
  codex: "codex-project",
  antigravity: "antigravity-project",
  devin: "devin-project",
};

const SEEN = "seen.json";
const MARKER = "ran";
const READ_PATH = "/work/src/a.ts";
const SHELL_CALL = { id: "c1", name: "run_command", args: { CommandLine: "git push" } };
const FORMATTER_GLOB = "*.py";
// A command with no equivalent in Antigravity's tool table.
const UNMAPPED_TOOL = "Task";

// Feature text writes JS-object literals with bare keys; quote them so JSON.parse reads them.
const parseLiteral = (text: string): Json =>
  JSON.parse(text.replace(/([{,]\s*)(\w+):/g, '$1"$2":')) as Json;

const withConfig = (parts: Partial<HarnessConfig>): HarnessConfig => ({ ...emptyConfig(), ...parts });

/** The Cursor runner as generated before Antigravity support, copied from tests/antigravity-hooks.test.ts. */
const CURSOR_RUNNER_BEFORE = [
  'import { spawnSync } from "node:child_process";',
  'import { readFileSync } from "node:fs";',
  'import { basename } from "node:path";',
  "const [glob, ...cmd] = process.argv.slice(2);",
  "const toRegExp = (g) => new RegExp(\"^\" + g.replace(/[.+^$()|[\\]\\\\]/g, \"\\\\$&\")",
  "  .replace(/\\{([^}]*)\\}/g, (_, a) => \"(\" + a.split(\",\").join(\"|\") + \")\")",
  "  .replace(/\\*\\*/g, \"\\0\").replace(/\\*/g, \"[^/]*\").replace(/\\?/g, \"[^/]\").replace(/\\0/g, \".*\") + \"$\");",
  "let file;",
  "try { file = JSON.parse(readFileSync(0, \"utf-8\")).file_path; } catch (e) {}",
  "if (typeof file !== \"string\" || file === \"\" || cmd.length === 0) process.exit(0);",
  "if (!toRegExp(glob).test(glob.includes(\"/\") ? file : basename(file))) process.exit(0);",
  "const r = spawnSync(cmd[0], [...cmd.slice(1), file], { stdio: \"inherit\" });",
  "process.exit(r.status ?? 1);",
  "",
].join("\n");

// --- Export artefacts ---

const hooksJson = (w: AgyWorld): Record<string, Json> =>
  JSON.parse(fs.readFileSync(path.join(w.outDir, ".agents/hooks.json"), "utf-8")) as Record<string, Json>;

const firstNamed = (w: AgyWorld): Json => {
  const named = Object.values(hooksJson(w))[0];
  assert.ok(named, "hooks.json holds no named hook");
  return named;
};

const firstGroup = (w: AgyWorld): Json => (Object.values(firstNamed(w))[0] as Json[])[0];

const handlerOf = (entry: Json): Json => (Array.isArray(entry.hooks) ? (entry.hooks as Json[])[0] : entry);

/** Wrapper that the first named hook runs; hooks.json commands are relative to `.agents/`. */
const wrapperPath = (w: HooksWorld): string => {
  if (w.devinWrappers) {
    const dir = path.join(w.outDir, ".devin", "hooks");
    const wrappers = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".mjs")) : [];
    assert.equal(wrappers.length, 1, `devin wrappers: ${JSON.stringify(wrappers)}`);
    return path.join(dir, wrappers[0]);
  }
  return path.join(w.outDir, ".agents", String(handlerOf(firstGroup(w)).command).replace(/^node /, ""));
};

// --- Wrapper runs ---

const DEVIN_TOOL = { tool_name: "exec", tool_input: { command: "git push" } };

const payload = (w: HooksWorld, event: string, extra: Json): Json => {
  if (w.devinWrappers) {
    return {
      hook_event_name: event, session_id: "sess-1", cwd: w.outDir,
      ...(event === "PreToolUse" ? DEVIN_TOOL : {}), ...extra,
    };
  }
  return {
    conversationId: "conv-1", cwd: w.outDir, hookEventName: event, invocationNum: 0, executionNum: 0,
    lastUserInput: "", error: "", toolCall: event === "PreToolUse" ? SHELL_CALL : null, ...extra,
  };
};

function execWrapper(w: HooksWorld, input: Json): void {
  const cwd = w.devinWrappers ? w.outDir : path.join(w.outDir, ".agents");
  const r = spawnSync("node", [wrapperPath(w)], {
    cwd, input: JSON.stringify(input), encoding: "utf-8",
  });
  w.run = { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** Exports the wrapper on first use, then feeds it one payload and records what the source command saw. */
export function fire(w: HooksWorld, event: string, extra: Json = {}): void {
  if (w.outDir === undefined) {
    const hook: Hook = { event: w.hookEvent ?? event, command: w.hookCommand ?? `cat > ${SEEN}` };
    if (w.hookFailClosed) hook.failClosed = true;
    if (w.hookTimeout !== undefined) hook.timeout = w.hookTimeout;
    w.config = withConfig({ hooks: [hook] });
    if (w.devinWrappers) {
      w.outDir = tmpDir();
      w.items = devinConverter.export(w.outDir, w.config).items;
      w.status = w.items.some((i) => i.status === "blocked") ? 2 : 0;
      w.exporter = devinConverter;
    } else {
      exportAgy(w);
    }
  }
  w.seen ??= [];
  const seenFile = path.join(w.outDir, SEEN);
  fs.rmSync(seenFile, { force: true });
  execWrapper(w, payload(w, w.hookEvent ?? event, extra));
  if (fs.existsSync(seenFile)) w.seen.push(JSON.parse(fs.readFileSync(seenFile, "utf-8")) as Json);
}

const stdoutJson = (w: HooksWorld): Json => JSON.parse(w.run.stdout) as Json;

const sourceCommand = (w: HooksWorld, command: string, event?: string): void => {
  w.hookCommand = command;
  if (event) w.hookEvent = event;
};

const printing = (json: string): string => `printf '%s' '${json}'`;
const denying = (reason: string): string => `touch ${MARKER}; echo '${reason}' >&2; exit 2`;

// --- Givens: configs ---

Given(/^a hook `(\{.+\})`$/, function (this: HooksWorld, literal: string) {
  this.config = withConfig({ hooks: [parseLiteral(literal) as unknown as Hook] });
});

Given(/^a hook with matcher `([^`]+)`$/, function (this: HooksWorld, matcher: string) {
  this.config = withConfig({ hooks: [{ event: "PreToolUse", matcher, command: "./guard.sh" }] });
});

Given(/^a hook on `(\w+)`$/, function (this: HooksWorld, event: string) {
  this.config = withConfig({ hooks: [{ event, command: "./hook.sh" }] });
});

Given(
  /^a Claude `(\w+)` hook with matcher `([^`]+)` and command `([^`]+)`$/,
  function (this: HooksWorld, event: string, matcher: string, command: string) {
    this.config = withConfig({ hooks: [{ event, matcher, command }] });
  },
);

Given(/^a formatter `(\{.+\})`$/, function (this: HooksWorld, literal: string) {
  this.config = withConfig({ formatters: [parseLiteral(literal) as unknown as HarnessConfig["formatters"][number]] });
});

Given(/^a formatter with command `([^`]+)`$/, function (this: HooksWorld, command: string) {
  this.config = withConfig({ formatters: [{ glob: FORMATTER_GLOB, command }] });
});

const rule = (tool: string, pattern: string, action: string): PermissionEntry =>
  ({ tool, pattern, action }) as PermissionEntry;

Given(
  /^the permission `(\w+)\((.+)\)` with action `(allow|ask|deny)`$/,
  function (this: HooksWorld, tool: string, pattern: string, action: string) {
    this.config = withConfig({ permissions: [rule(tool, pattern, action)] });
  },
);

Given(
  /^`(\w+)\(([^)]+)\)` (allow|ask|deny) and `(\w+)\(([^)]+)\)` (allow|ask|deny)$/,
  function (this: HooksWorld, t1: string, p1: string, a1: string, t2: string, p2: string, a2: string) {
    this.config = withConfig({ permissions: [rule(t1, p1, a1), rule(t2, p2, a2)] });
  },
);

Given(/^a `(deny|ask)` permission for a tool with no Antigravity equivalent$/, function (this: HooksWorld, action: string) {
  this.config = withConfig({ permissions: [rule(UNMAPPED_TOOL, "*", action)] });
});

// --- Givens: wrappers and their source commands ---

Given(/^a `(\w+)` wrapper for command `([^`]+)`$/, function (this: HooksWorld, event: string, command: string) {
  sourceCommand(this, `${command} > ${SEEN}`, event);
});

Given(
  /^a source command that exits `(\d+)` printing `([^`]+)` on stderr$/,
  function (this: HooksWorld, code: string, text: string) {
    sourceCommand(this, `echo '${text}' >&2; exit ${code}`);
  },
);

Given(/^a source command that exits `0` with empty stdout$/, function (this: HooksWorld) {
  sourceCommand(this, "exit 0");
});

Given(/^a source command printing `(.+)`$/, function (this: HooksWorld, json: string) {
  sourceCommand(this, printing(json));
});

Given(
  /^a `UserPromptSubmit` wrapper whose command denies(?: with reason `([^`]+)`)?$/,
  function (this: HooksWorld, reason?: string) {
    sourceCommand(this, denying(reason ?? "denied"), "UserPromptSubmit");
  },
);

Given(/^a `Stop` wrapper whose command blocks with reason `([^`]+)`$/, function (this: HooksWorld, reason: string) {
  sourceCommand(this, printing(JSON.stringify({ decision: "block", reason })), "Stop");
});

Given(/^a `(\w+)` wrapper whose command prints `(.+)`$/, function (this: HooksWorld, event: string, json: string) {
  sourceCommand(this, printing(json), event);
});

// --- Whens ---

When(
  /^the wrapper receives `toolCall\.name: "(\w+)"` and `toolCall\.args\.CommandLine: "([^"]+)"`$/,
  function (this: HooksWorld, name: string, CommandLine: string) {
    fire(this, "PreToolUse", { toolCall: { id: "c1", name, args: { CommandLine } } });
  },
);

When(
  /^the wrapper receives `toolCall\.name: "(\w+)"` with `(\w+)`, and separately `(\w+)` with `(\w+)`$/,
  function (this: HooksWorld, name1: string, key1: string, name2: string, key2: string) {
    for (const [name, key] of [[name1, key1], [name2, key2]]) {
      fire(this, "PreToolUse", { toolCall: { id: "c1", name, args: { [key]: READ_PATH } } });
      assert.equal(this.run.status, 0, JSON.stringify(this.run));
    }
  },
);

When(/^the wrapper handles a `(\w+)` payload(?: with `executionNum: (\d+)`)?$/, function (this: HooksWorld, event: string, n?: string) {
  fire(this, event, n == null ? {} : { executionNum: Number(n) });
});

When(
  /^it receives a `PreInvocation` payload with `invocationNum: (\d+)`$/,
  function (this: HooksWorld, n: string) {
    fire(this, "UserPromptSubmit", { hookEventName: "PreInvocation", invocationNum: Number(n) });
  },
);

When(
  /^it receives `invocationNum: (\d+)` and `lastUserInput: "([^"]+)"`$/,
  function (this: HooksWorld, n: string, lastUserInput: string) {
    fire(this, "UserPromptSubmit", { hookEventName: "PreInvocation", invocationNum: Number(n), lastUserInput });
  },
);

When(
  /^the guard receives (?:`run_command` with )?`CommandLine: "([^"]+)"`$/,
  function (this: HooksWorld, CommandLine: string) {
    exportAgy(this);
    execWrapper(this, payload(this, "PreToolUse", { toolCall: { id: "c1", name: "run_command", args: { CommandLine } } }));
  },
);

When(/^exporting a formatter to `cursor`$/, function (this: HooksWorld) {
  this.outDir = tmpDir();
  cursorConverter.export(this.outDir, withConfig({ formatters: [{ glob: FORMATTER_GLOB, command: "ruff format" }] }), {});
});

When(
  /^converting each harness fixture to every other harness and reading the result back$/,
  function (this: HooksWorld) {
    const names = ALL_CONVERTERS.map((c) => c.name);
    const fixture = (name: string): string => path.join(FIXTURES, FIXTURE_DIRS[name]);
    const convert = (from: Converter, to: Converter) => {
      const source = from.import(fixture(from.name));
      const dir = tmpDir();
      const result = to.export(dir, source, {});
      return roundTripLoss(source, to.import(dir), result.items, to.name);
    };
    this.pairs = names.flatMap((from) =>
      names.filter((to) => to !== from).map((to) => ({
        label: `${from} -> ${to}`,
        unaccounted: convert(CONVERTERS[from], CONVERTERS[to]).unaccounted,
      })),
    );
  },
);

// --- Thens: exported files ---

Then(
  /^`\.agents\/hooks\.json` holds a named hook whose `(\w+)` group has matcher `([^`]+)`$/,
  function (this: HooksWorld, event: string, matcher: string) {
    const groups = Object.values(hooksJson(this)).flatMap((named) => (named[event] ?? []) as Json[]);
    assert.ok(groups.some((g) => g.matcher === matcher), JSON.stringify(hooksJson(this)));
  },
);

Then(/^the handler command runs a `\.agents\/hooks\/\*\.mjs` wrapper$/, function (this: HooksWorld) {
  const command = String(handlerOf(firstGroup(this)).command);
  assert.match(command, /^node hooks\/[^\s/]+\.mjs$/);
  assert.ok(fs.existsSync(wrapperPath(this)), command);
});

Then(/^the matcher contains (.+)$/, function (this: HooksWorld, names: string) {
  const matcher = String(firstGroup(this).matcher).split("|");
  for (const [, name] of names.matchAll(/`([^`]+)`/g)) assert.ok(matcher.includes(name), matcher.join("|"));
});

Then(
  /^the named hook's `(\w+)` value is an array whose first element has `type: "command"` and no `hooks` key$/,
  function (this: HooksWorld, event: string) {
    const value = firstNamed(this)[event];
    assert.ok(Array.isArray(value), JSON.stringify(value));
    assert.equal((value[0] as Json).type, "command");
    assert.ok(!("hooks" in (value[0] as Json)), JSON.stringify(value[0]));
  },
);

// --- Thens: export items ---

// A round-trip step replaces the items with the import's, so the export is repeated to read its items.
const exportedItems = (w: HooksWorld): void => {
  if (w.imported) w.items = (w.exporter ?? antigravityConverter).export(tmpDir(), w.config).items;
};

Then(/^the export item has status `(\w+)`$/, function (this: HooksWorld, status: string) {
  exportedItems(this);
  assert.equal(pick(this, () => true).status, status, JSON.stringify(this.items));
});

Then(/^the export item for `(\w+)` is not `(\w+)`$/, function (this: HooksWorld, name: string, status: string) {
  exportedItems(this);
  assert.notEqual(pick(this, (i) => i.name === name).status, status, JSON.stringify(this.items));
});

// --- Thens: imports ---

Then(
  /^the imported hook has event `(\w+)`, matcher `([^`]+)` and command `([^`]+)`$/,
  function (this: HooksWorld, event: string, matcher: string, command: string) {
    assert.deepEqual(this.imported.hooks, [{ event, matcher, command }]);
  },
);

Then(
  /^the imported config holds the formatter `([^`]+)` with command `([^`]+)`$/,
  function (this: HooksWorld, glob: string, command: string) {
    assert.deepEqual(this.imported.formatters, [{ glob, command }]);
  },
);

Then(
  /^the imported config holds that permission with action `(\w+)`$/,
  function (this: HooksWorld, action: string) {
    assert.deepEqual(this.imported.permissions, this.config.permissions.map((p) => ({ ...p, action })));
  },
);

// --- Thens: wrapper output ---

Then(
  /^the source command receives `tool_name: "(\w+)"` and `tool_input\.command: "([^"]+)"`$/,
  function (this: HooksWorld, tool: string, command: string) {
    assert.equal(this.seen.length, 1, JSON.stringify(this.run));
    assert.equal(this.seen[0].tool_name, tool);
    assert.equal((this.seen[0].tool_input as Json).command, command);
  },
);

Then(
  /^each source invocation receives `tool_name: "(\w+)"` and `tool_input\.file_path` equal to that path$/,
  function (this: HooksWorld, tool: string) {
    assert.equal(this.seen.length, 2, JSON.stringify(this.seen));
    for (const seen of this.seen) {
      assert.equal(seen.tool_name, tool);
      assert.equal((seen.tool_input as Json).file_path, READ_PATH);
    }
  },
);

Then(
  /^stdout is JSON with `decision: "(\w+)"` and `reason: "([^"]+)"`$/,
  function (this: HooksWorld, decision: string, reason: string) {
    assert.deepEqual(stdoutJson(this), { decision, reason });
  },
);

Then(/^stdout has `(\w+): "(\w+)"`$/, function (this: HooksWorld, key: string, value: string) {
  assert.equal(stdoutJson(this)[key], value, this.run.stdout);
});

Then(
  /^stdout has an `injectSteps` entry with `errorMessage\.userMessage` equal to `([^`]+)`$/,
  function (this: HooksWorld, message: string) {
    const steps = stdoutJson(this).injectSteps as Array<{ errorMessage?: { userMessage?: string } }>;
    assert.ok(steps.some((s) => s.errorMessage?.userMessage === message), this.run.stdout);
  },
);

Then(
  /^stdout has `injectSteps\[0\]\.systemMessage\.systemMessage` equal to `([^`]+)`$/,
  function (this: HooksWorld, message: string) {
    const steps = stdoutJson(this).injectSteps as Array<{ systemMessage: { systemMessage: string } }>;
    assert.equal(steps[0].systemMessage.systemMessage, message);
  },
);

Then(/^stdout is `(\{.+\})`$/, function (this: HooksWorld, text: string) {
  assert.equal(this.run.stdout, text);
});

Then(/^the wrapper prints nothing and exits `(\d+)`$/, function (this: HooksWorld, code: string) {
  assert.equal(this.run.status, Number(code), JSON.stringify(this.run));
  assert.equal(this.run.stdout, "");
});

Then(/^it prints nothing and does not run the command$/, function (this: HooksWorld) {
  assert.equal(this.run.status, 0, JSON.stringify(this.run));
  assert.equal(this.run.stdout, "");
  assert.ok(!fs.existsSync(path.join(this.outDir, MARKER)), "the source command ran");
});

Then(/^the guard prints nothing$/, function (this: HooksWorld) {
  assert.equal(this.run.status, 0, JSON.stringify(this.run));
  assert.equal(this.run.stdout, "");
});

// --- Thens: matrix and golden bytes ---

Then(/^there are (\d+) ordered pairs$/, function (this: HooksWorld, count: string) {
  assert.equal(this.pairs.length, Number(count));
});

Then(/^none reports an unaccounted loss$/, function (this: HooksWorld) {
  const lossy = this.pairs.filter((p) => p.unaccounted.length > 0);
  assert.deepEqual(lossy, [], JSON.stringify(lossy));
});

Then(
  /^the written `harnessport-format\.mjs` is byte-identical to the output before this change$/,
  function (this: HooksWorld) {
    assert.equal(fs.readFileSync(path.join(this.outDir, ".cursor/hooks/harnessport-format.mjs"), "utf-8"), CURSOR_RUNNER_BEFORE);
  },
);
