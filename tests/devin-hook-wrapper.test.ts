import { describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { exportDevinHooks } from "../src/converters/devin-hooks.js";
import type { Hook } from "../src/schema.js";
import { newWriteContext } from "../src/utils.js";

vi.setConfig({ testTimeout: 30_000 });

const WRAPPER_DIR = path.join(".devin", "hooks");
const tmpDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "harnessport-devin-wrapper-"));
const printing = (stdout: string, stderr = "", code = 0): string =>
  `process.stdout.write(${JSON.stringify(stdout)});process.stderr.write(${JSON.stringify(stderr)});process.exit(${code});`;
const RECORD_STUB =
  'import { readFileSync, writeFileSync } from "node:fs";' +
  'writeFileSync("seen.json", JSON.stringify({ input: JSON.parse(readFileSync(0, "utf-8")), project: process.env.CLAUDE_PROJECT_DIR, cwd: process.cwd() }));';

function exportWrapper(dir: string, hook: Hook): string {
  const ctx = newWriteContext();
  const result = exportDevinHooks(dir, [hook], [], ctx);
  expect(ctx.items).toEqual([]);
  expect(result.items[0].status).not.toBe("blocked");
  const files = fs.readdirSync(path.join(dir, WRAPPER_DIR)).filter((file) => file.startsWith("harnessport-") && file !== "harnessport-format.mjs");
  expect(files).toHaveLength(1);
  return path.join(dir, WRAPPER_DIR, files[0]);
}

function runWrapper(
  wrapper: string,
  dir: string,
  input: unknown,
): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync("node", [wrapper], {
    input: typeof input === "string" ? input : JSON.stringify(input),
    encoding: "utf-8",
    env: { ...process.env, DEVIN_PROJECT_DIR: dir },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function runHook(
  stub: string | undefined,
  hook: Partial<Hook>,
  inputExtra: Record<string, unknown> = {},
): { status: number | null; stdout: string; stderr: string; dir: string; wrapper: string } {
  const dir = tmpDir();
  if (stub !== undefined) fs.writeFileSync(path.join(dir, "stub.mjs"), stub);
  const wrapper = exportWrapper(dir, { event: "PreToolUse", matcher: "Bash", command: "node stub.mjs", ...hook });
  const payload = {
    hook_event_name: hook.event ?? "PreToolUse",
    session_id: "session-1",
    tool_name: "exec",
    tool_input: { command: "git push" },
    ...inputExtra,
  };
  return { ...runWrapper(wrapper, dir, payload), dir, wrapper };
}

const seen = (dir: string): { input: Record<string, unknown>; project: string; cwd: string } =>
  JSON.parse(fs.readFileSync(path.join(dir, "seen.json"), "utf-8")) as { input: Record<string, unknown>; project: string; cwd: string };

describe("Devin translation wrapper payloads", () => {
  it("translates a shell payload into Claude shape and runs in the project directory", () => {
    const result = runHook(RECORD_STUB, {});
    expect(result.status).toBe(0);
    const recorded = seen(result.dir);
    expect(recorded.input).toMatchObject({
      hook_event_name: "PreToolUse",
      session_id: "session-1",
      tool_name: "Bash",
      tool_input: { command: "git push" },
      cwd: result.dir,
    });
    expect(recorded.project).toBe(result.dir);
    expect(fs.realpathSync(recorded.cwd)).toBe(fs.realpathSync(result.dir));
  });

  it("passes documented event fields through unchanged", () => {
    const result = runHook(RECORD_STUB, { event: "SessionStart", matcher: undefined }, {
      tool_name: undefined,
      tool_input: undefined,
      source: "resume",
      prompt: "continue",
      stop_hook_active: true,
      reason: "because",
      tool_response: { success: true },
    });
    expect(seen(result.dir).input).toMatchObject({
      hook_event_name: "SessionStart",
      source: "resume",
      prompt: "continue",
      stop_hook_active: true,
      reason: "because",
      tool_response: { success: true },
    });
  });

  it("translates each documented Devin tool name to its Claude name", () => {
    const dir = tmpDir();
    fs.writeFileSync(path.join(dir, "stub.mjs"), RECORD_STUB);
    const wrapper = exportWrapper(dir, { event: "PreToolUse", command: "node stub.mjs" });
    const cases: Record<string, string> = {
      exec: "Bash", read: "Read", write: "Write", edit: "Edit", apply_patch: "Edit", grep: "Grep", glob: "Glob",
      webfetch: "WebFetch", web_search: "WebSearch", notebook_read: "NotebookRead", notebook_edit: "NotebookEdit",
    };
    for (const [devinTool, claudeTool] of Object.entries(cases)) {
      runWrapper(wrapper, dir, { hook_event_name: "PreToolUse", session_id: "s", tool_name: devinTool, tool_input: {} });
      expect(seen(dir).input.tool_name).toBe(claudeTool);
    }
  });

  it("passes MCP tool names through unchanged", () => {
    const result = runHook(RECORD_STUB, { matcher: "mcp__srv__tool" }, {
      tool_name: "mcp__srv__tool",
      tool_input: { id: 1 },
    });
    expect(seen(result.dir).input).toMatchObject({ tool_name: "mcp__srv__tool", tool_input: { id: 1 } });
  });

  it("enforces the original matcher and lets Write match apply_patch", () => {
    const dir = tmpDir();
    fs.writeFileSync(path.join(dir, "stub.mjs"), RECORD_STUB);
    const wrapper = exportWrapper(dir, { event: "PreToolUse", matcher: "Write", command: "node stub.mjs" });
    const payload = { hook_event_name: "PreToolUse", session_id: "s", tool_name: "read", tool_input: {} };
    expect(runWrapper(wrapper, dir, payload).stdout).toBe("");
    expect(fs.existsSync(path.join(dir, "seen.json"))).toBe(false);
    runWrapper(wrapper, dir, { ...payload, tool_name: "apply_patch" });
    expect(seen(dir).input.tool_name).toBe("Edit");
  });

  it("exits silently for invalid stdin", () => {
    const dir = tmpDir();
    fs.writeFileSync(path.join(dir, "stub.mjs"), printing("", "no", 2));
    const wrapper = exportWrapper(dir, { event: "PreToolUse", matcher: "Bash", command: "node stub.mjs" });
    const result = runWrapper(wrapper, dir, "not json");
    expect(result.status).toBe(0);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("stdin is not a JSON object");
  });
});

describe("Devin translation wrapper decisions", () => {
  it("maps exit 2 to block with stderr as the reason and still exits 0", () => {
    const result = runHook(printing("", "no pushes", 2), {});
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ decision: "block", reason: "no pushes" });
  });

  it("maps JSON deny to block", () => {
    const output = { hookSpecificOutput: { permissionDecision: "deny", permissionDecisionReason: "policy" } };
    const result = runHook(printing(JSON.stringify(output)), {});
    expect(JSON.parse(result.stdout)).toEqual({ decision: "block", reason: "policy" });
  });

  it("maps allow to approve and passes updatedInput through", () => {
    const output = { hookSpecificOutput: { permissionDecision: "allow", updatedInput: { command: "git status" } } };
    const result = runHook(printing(JSON.stringify(output)), {});
    expect(JSON.parse(result.stdout)).toEqual({
      decision: "approve",
      hookSpecificOutput: { hookEventName: "PreToolUse", updatedInput: { command: "git status" } },
    });
  });

  it("keeps empty output, empty objects, and ask silent", () => {
    for (const output of ["", "{}", JSON.stringify({ hookSpecificOutput: { permissionDecision: "ask" } })]) {
      const result = runHook(printing(output), {});
      expect(result.status).toBe(0);
      expect(result.stdout).toBe("");
    }
  });

  it("passes additionalContext through", () => {
    const output = { hookSpecificOutput: { additionalContext: "hello" } };
    const result = runHook(printing(JSON.stringify(output)), { event: "SessionStart", matcher: undefined }, {
      tool_name: undefined,
      tool_input: undefined,
      source: "startup",
    });
    expect(JSON.parse(result.stdout)).toEqual({
      hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: "hello" },
    });
  });

  it("blocks a failing command only when failClosed", () => {
    const open = runHook(printing("", "boom", 1), {});
    expect(open.status).toBe(0);
    expect(open.stdout).toBe("");
    expect(open.stderr).toContain("boom");
    const closed = runHook(printing("", "boom", 1), { failClosed: true });
    expect(closed.status).toBe(0);
    expect(JSON.parse(closed.stdout).decision).toBe("block");
  });

  it("treats a source timeout as a failure and blocks failClosed", () => {
    const dir = tmpDir();
    fs.writeFileSync(path.join(dir, "stub.mjs"), "setTimeout(() => {}, 5000);");
    const wrapper = exportWrapper(dir, {
      event: "PreToolUse", matcher: "Bash", command: "node", args: ["stub.mjs"], timeout: 1, failClosed: true,
    });
    const result = runWrapper(wrapper, dir, {
      hook_event_name: "PreToolUse", session_id: "s", tool_name: "exec", tool_input: {},
    });
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout).decision).toBe("block");
  });
});

describe("Devin pass-through wrapper", () => {
  it("supplies args without translating the Devin payload", () => {
    const dir = tmpDir();
    fs.writeFileSync(path.join(dir, "stub.mjs"), RECORD_STUB);
    const wrapper = exportWrapper(dir, {
      event: "PreToolUse", matcher: "exec", command: "node", args: ["stub.mjs"], dialect: "devin",
    });
    const result = runWrapper(wrapper, dir, {
      hook_event_name: "PreToolUse", session_id: "s", tool_name: "exec", tool_input: { command: "ls" },
    });
    expect(result.status).toBe(0);
    expect(seen(dir).input).toMatchObject({ tool_name: "exec", tool_input: { command: "ls" }, session_id: "s" });
  });

  it("turns a failing pass-through command into block when failClosed", () => {
    const result = runHook(printing("", "boom", 1), { dialect: "devin", matcher: "exec", failClosed: true });
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout).decision).toBe("block");
  });

  it("passes documented Devin output fields through", () => {
    const output = {
      decision: "approve",
      reason: "ok",
      hookSpecificOutput: { additionalContext: "ctx", updatedInput: { command: "ls" }, sessionTitle: "title", extra: "drop" },
      extra: "drop",
    };
    const result = runHook(printing(JSON.stringify(output)), {
      dialect: "devin", matcher: "exec", args: ["stub.mjs"], command: "node",
    });
    expect(JSON.parse(result.stdout)).toEqual({
      decision: "approve",
      reason: "ok",
      hookSpecificOutput: {
        hookEventName: "PreToolUse", additionalContext: "ctx", updatedInput: { command: "ls" }, sessionTitle: "title",
      },
    });
  });
});
