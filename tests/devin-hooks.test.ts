import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { exportDevinHooks, importDevinHooks } from "../src/converters/devin-hooks.js";
import { copilotConverter } from "../src/converters/copilot.js";
import type { HarnessConfig, Hook } from "../src/schema.js";
import { newWriteContext } from "../src/utils.js";

const HOOKS_FILE = path.join(".devin", "hooks.v1.json");
const WRAPPER_DIR = path.join(".devin", "hooks");

const tmpDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "harnessport-devin-hooks-"));
const readJson = (dir: string, rel = HOOKS_FILE): Record<string, unknown> =>
  JSON.parse(fs.readFileSync(path.join(dir, rel), "utf-8")) as Record<string, unknown>;
const groups = (table: Record<string, unknown>, event: string): Array<Record<string, unknown>> =>
  table[event] as Array<Record<string, unknown>>;
const handlers = (group: Record<string, unknown>): Array<Record<string, unknown>> =>
  group.hooks as Array<Record<string, unknown>>;

function exportHooks(dir: string, hooks: Hook[]) {
  const ctx = newWriteContext();
  const result = exportDevinHooks(dir, hooks, [], ctx);
  return { ...result, ctxItems: ctx.items };
}

function writeJson(dir: string, rel: string, value: unknown): void {
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

const baseConfig = (hooks: Hook[]): HarnessConfig => ({
  rules: [], agents: [], skills: [], commands: [], mcpServers: [], permissions: [], hooks, formatters: [], items: [],
});

describe("Devin hook export", () => {
  it("writes a Devin-dialect hook directly when it has no args or failClosed requirement", () => {
    const dir = tmpDir();
    const { items } = exportHooks(dir, [
      { event: "PreToolUse", matcher: "exec", command: "./devin-guard.sh", dialect: "devin", timeout: 7 },
    ]);
    const entry = handlers(groups(readJson(dir), "PreToolUse")[0])[0];
    expect(entry).toEqual({ type: "command", command: "./devin-guard.sh", timeout: 7 });
    expect(fs.existsSync(path.join(dir, WRAPPER_DIR))).toBe(false);
    expect(items).toMatchObject([{ kind: "hook", name: "PreToolUse", status: "exact" }]);
  });

  it("uses a pass-through wrapper for a Devin hook with args and failClosed metadata", () => {
    const dir = tmpDir();
    const hook: Hook = {
      event: "PreToolUse", matcher: "exec", command: "node", args: ["guard.mjs"], timeout: 4, failClosed: true, dialect: "devin",
    };
    const { items } = exportHooks(dir, [hook]);
    const entry = handlers(groups(readJson(dir), "PreToolUse")[0])[0];
    expect(String(entry.command)).toContain(".devin/hooks/harnessport-guard.mjs");
    expect(entry.timeout).toBe(5);
    const wrapper = fs.readFileSync(path.join(dir, WRAPPER_DIR, "harnessport-guard.mjs"), "utf-8");
    const metadata = JSON.parse(wrapper.split(/\r?\n/, 1)[0].slice("const HOOK = ".length, -1)) as Record<string, unknown>;
    expect(metadata).toMatchObject({
      command: "node", sourceEvent: "PreToolUse", matcher: "exec", args: ["guard.mjs"], timeout: 4, failClosed: true, dialect: "devin",
    });
    expect(items).toMatchObject([{ status: "exact" }]);
    expect(importDevinHooks(dir).hooks).toEqual([{ ...hook }]);
  });

  it("writes a Claude hook through a wrapper with exact translated tool coverage", () => {
    const dir = tmpDir();
    const hook: Hook = { event: "PreToolUse", matcher: "Write|Edit", command: "./guard.sh", timeout: 3, failClosed: true };
    const { items } = exportHooks(dir, [hook]);
    const group = groups(readJson(dir), "PreToolUse")[0];
    const writtenMatcher = String(group.matcher);
    expect(writtenMatcher).toBe("^(?:write|edit|apply_patch)$");
    expect(new RegExp(writtenMatcher).test("mcp__srv__write")).toBe(false);
    const entry = handlers(group)[0];
    expect(String(entry.command)).toContain(".devin/hooks/harnessport-guard.mjs");
    expect(entry.timeout).toBe(4);
    expect(items[0].status).toBe("lossy");
    expect(items[0].reason).toContain("force-ask");
    expect(items[0].reason).toContain("apply_patch");
    expect(importDevinHooks(dir).hooks).toEqual([hook]);
  });

  it("translates the full documented tool matcher table and passes MCP names through", () => {
    const dir = tmpDir();
    const matcher = "Bash|Read|Write|Edit|Grep|Glob|WebFetch|WebSearch|NotebookRead|NotebookEdit|mcp__srv__tool";
    exportHooks(dir, [{ event: "PreToolUse", matcher, command: "./guard.sh" }]);
    expect(groups(readJson(dir), "PreToolUse")[0].matcher).toBe(
      "^(?:exec|read|write|edit|apply_patch|grep|glob|webfetch|web_search|notebook_read|notebook_edit|mcp__srv__tool)$",
    );
  });

  it("supports grouped core and MCP matcher regexes", () => {
    const dir = tmpDir();
    exportHooks(dir, [{ event: "PreToolUse", matcher: "^(Write|mcp__srv__tool)$", command: "./guard.sh" }]);
    const written = new RegExp(String(groups(readJson(dir), "PreToolUse")[0].matcher));
    expect(written.test("write")).toBe(true);
    expect(written.test("apply_patch")).toBe(true);
    expect(written.test("mcp__srv__tool")).toBe(true);
    expect(written.test("edit")).toBe(false);
  });

  it("reports an untranslatable matcher token with the shared hook status", () => {
    const { items } = exportHooks(tmpDir(), [
      { event: "PreToolUse", matcher: "UnknownTool", command: "./guard.sh" },
      { event: "PostToolUse", matcher: "UnknownTool", command: "./post.sh" },
    ]);
    expect(items.map((item) => item.status)).toEqual(["blocked", "dropped"]);
    expect(items[0].reason).toContain("UnknownTool");
  });

  it("preserves hand-written entries and unrelated keys while replacing generated entries", () => {
    const dir = tmpDir();
    writeJson(dir, HOOKS_FILE, {
      unrelated: { keep: true },
      SessionEnd: [{ hooks: [{ type: "command", command: "./by-hand.sh" }] }],
    });
    const first = { event: "PreToolUse", matcher: "Bash", command: "./guard.sh" };
    exportHooks(dir, [first]);
    exportHooks(dir, [{ ...first, matcher: "Read" }]);
    const table = readJson(dir);
    expect(table.unrelated).toEqual({ keep: true });
    expect(handlers(groups(table, "SessionEnd")[0])[0].command).toBe("./by-hand.sh");
    const preGroups = groups(table, "PreToolUse");
    expect(preGroups).toHaveLength(1);
    expect(preGroups[0].matcher).toBe("^(?:read)$");
  });

  it("preserves a hand-written group in the same event while adding a generated group", () => {
    const dir = tmpDir();
    writeJson(dir, HOOKS_FILE, {
      PreToolUse: [{ matcher: "exec", hooks: [{ type: "command", command: "./by-hand.sh" }] }],
    });
    exportHooks(dir, [{ event: "PreToolUse", matcher: "Bash", command: "./guard.sh" }]);
    const preGroups = groups(readJson(dir), "PreToolUse");
    expect(preGroups).toHaveLength(2);
    expect(handlers(preGroups[0])[0].command).toBe("./by-hand.sh");
    expect(String(handlers(preGroups[1])[0].command)).toContain(".devin/hooks/");
  });

  it("deduplicates an unchanged direct hook on repeated export", () => {
    const dir = tmpDir();
    const hook: Hook = { event: "SessionEnd", command: "./done.sh", dialect: "devin" };
    exportHooks(dir, [hook]);
    exportHooks(dir, [hook]);
    expect(groups(readJson(dir), "SessionEnd")).toHaveLength(1);
  });

  it("maps events safely", () => {
    const dir = tmpDir();
    const { items } = exportHooks(dir, [
      { event: "Notification", command: "./n.sh" },
      { event: "PermissionRequest", matcher: "Bash", command: "./p.sh" },
      { event: "PostToolUse", matcher: "Bash", command: "./post.sh" },
      { event: "PostToolUseFailure", command: "./failure.sh" },
      { event: "SessionTitle", command: "./title.sh", dialect: "devin" },
      { event: "PostCompaction", command: "./compact.sh", dialect: "devin" },
    ]);
    expect(items.map((item) => item.status)).toEqual(["dropped", "lossy", "lossy", "dropped", "exact", "exact"]);
    expect(items[2].reason).toContain("tool_response");
    expect(groups(readJson(dir), "PermissionRequest")).toHaveLength(1);
    expect(groups(readJson(dir), "SessionTitle")).toHaveLength(1);
    expect(groups(readJson(dir), "PostCompaction")).toHaveLength(1);
  });

  it("does not invent Devin-only events for Claude hooks", () => {
    const { items } = exportHooks(tmpDir(), [{ event: "SessionTitle", command: "./title.sh" }]);
    expect(items).toMatchObject([{ name: "SessionTitle", status: "dropped" }]);
  });

  it("omits a Claude matcher on a non-tool event and reports the loss", () => {
    const dir = tmpDir();
    const { items } = exportHooks(dir, [{ event: "SessionStart", matcher: "Bash", command: "./start.sh" }]);
    expect(groups(readJson(dir), "SessionStart")[0]).not.toHaveProperty("matcher");
    expect(items).toMatchObject([{ status: "lossy" }]);
    expect(items[0].reason).toContain("non-tool");
  });

  it("uses the shared hook-status rule for Copilot-dialect hooks", () => {
    const { items } = exportHooks(tmpDir(), [
      { event: "PreToolUse", command: "./guard.sh", dialect: "copilot" },
      { event: "SessionStart", command: "./start.sh", dialect: "copilot" },
    ]);
    expect(items.map((item) => item.status)).toEqual(["blocked", "dropped"]);
    expect(items[0].reason).toContain('dialect "copilot"');
  });

  it("Copilot reports a Devin dialect by name", () => {
    const dir = tmpDir();
    const result = copilotConverter.export(dir, baseConfig([
      { event: "PreToolUse", command: "./guard.sh", dialect: "devin" },
    ]));
    const item = result.items.find((candidate) => candidate.kind === "hook");
    expect(item?.status).toBe("blocked");
    expect(item?.reason).toContain('dialect "devin"');
  });
});

describe("Devin hook import", () => {
  it("imports native command hooks with the devin dialect", () => {
    const dir = tmpDir();
    writeJson(dir, HOOKS_FILE, {
      PreToolUse: [{ matcher: "exec", hooks: [{ type: "command", command: "./guard.sh", timeout: 9 }] }],
    });
    expect(importDevinHooks(dir).hooks).toEqual([
      { event: "PreToolUse", matcher: "exec", command: "./guard.sh", timeout: 9, dialect: "devin" },
    ]);
  });

  it("turns a matcher list into an alternation matching every entry", () => {
    const dir = tmpDir();
    writeJson(dir, HOOKS_FILE, {
      PreToolUse: [{ matcher: ["exec", "edit"], hooks: [{ type: "command", command: "./guard.sh" }] }],
    });
    const [hook] = importDevinHooks(dir).hooks;
    expect(hook.matcher).toBe("exec|edit");
    expect(new RegExp(hook.matcher ?? "").test("exec")).toBe(true);
    expect(new RegExp(hook.matcher ?? "").test("edit")).toBe(true);
  });

  it("reads native config hooks, deduplicates identical entries, and drops prompt hooks", () => {
    const dir = tmpDir();
    const table = {
      PreToolUse: [
        { matcher: "exec", hooks: [{ type: "command", command: "./guard.sh" }] },
        { matcher: "exec", hooks: [{ type: "prompt", prompt: "review this" }] },
      ],
    };
    writeJson(dir, HOOKS_FILE, table);
    writeJson(dir, path.join(".devin", "config.json"), { hooks: table });
    writeJson(dir, path.join(".devin", "config.local.json"), { hooks: table });
    const result = importDevinHooks(dir);
    expect(result.hooks).toEqual([{ event: "PreToolUse", matcher: "exec", command: "./guard.sh", dialect: "devin" }]);
    expect(result.items.filter((item) => item.status === "dropped")).toHaveLength(3);
    expect(result.items[0].reason).toContain('type "prompt"');
  });

  it("imports Claude settings hooks by default and honors providerEnabled", () => {
    const dir = tmpDir();
    writeJson(dir, path.join(".claude", "settings.json"), {
      hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "./guard.sh", timeout: 2 }] }] },
    });
    writeJson(dir, path.join(".claude", "settings.local.json"), {
      hooks: { SessionStart: [{ hooks: [{ type: "command", command: "./start.sh", onFailure: "block" }] }] },
    });
    const enabled = importDevinHooks(dir);
    expect(enabled.hooks).toEqual([
      { event: "PreToolUse", matcher: "Bash", command: "./guard.sh", timeout: 2 },
      { event: "SessionStart", command: "./start.sh", failClosed: true },
    ]);
    const disabled = importDevinHooks(dir, { providerEnabled: () => false });
    expect(disabled.hooks).toEqual([]);
  });

  it("does not read legacy cognition hooks", () => {
    const dir = tmpDir();
    writeJson(dir, path.join(".cognition", "config.json"), {
      hooks: { SessionStart: [{ hooks: [{ type: "command", command: "./legacy.sh" }] }] },
    });
    expect(importDevinHooks(dir).hooks).toEqual([]);
  });
});
