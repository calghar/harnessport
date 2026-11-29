import { describe, it, expect, vi } from "vitest";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { exportAntigravityHooks, importAntigravityHooks } from "../src/converters/antigravity-hooks.js";
import { cursorConverter } from "../src/converters/cursor.js";
import { formatRunnerSource } from "../src/converters/formatter-runner.js";
import type { Formatter, HarnessConfig, Hook, PermissionEntry } from "../src/schema.js";
import { newWriteContext } from "../src/utils.js";

// Each case spawns Node wrapper processes; 5 s was too tight under load.
vi.setConfig({ testTimeout: 30_000 });

const HOOKS_JSON = ".agents/hooks.json";
const WRAPPER_DIR = ".agents/hooks";
const GUARD_FILE = "harnessport-guard.mjs";
const STUB_FILE = "harnessport-stub.mjs";
const PERMISSIONS_FILE = "harnessport-permissions.mjs";
const RUNNER_FILE = "harnessport-format.mjs";
const SHELL_CALL = { id: "c1", name: "run_command", args: { CommandLine: "git push" } };
const FILE_TOOLS = ["write_file", "write_to_file", "edit_file", "replace_file_content", "multi_replace_file_content"];
const NATIVE_FIXTURE = fileURLToPath(new URL("./fixtures/antigravity-project", import.meta.url));

const tmpDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "harnessport-agy-"));
const read = (dir: string, rel: string): string => fs.readFileSync(path.join(dir, rel), "utf-8");
const readJson = (dir: string, rel: string): Record<string, unknown> => JSON.parse(read(dir, rel)) as Record<string, unknown>;
const configWith = (parts: { hooks?: Hook[]; formatters?: Formatter[]; permissions?: PermissionEntry[] }): HarnessConfig => ({
  rules: [], agents: [], skills: [], commands: [], mcpServers: [], permissions: parts.permissions ?? [],
  hooks: parts.hooks ?? [], formatters: parts.formatters ?? [], items: [],
});
const guardHook = (extra: Partial<Hook> = {}): Hook => ({
  event: "PreToolUse", matcher: "Bash", command: "node stub.mjs", ...extra,
});

function exportParts(parts: Parameters<typeof configWith>[0], dir = tmpDir()) {
  const ctx = newWriteContext();
  const result = exportAntigravityHooks(dir, configWith(parts), ctx);
  return { dir, ...result, ctxItems: ctx.items };
}

const printing = (stdout: string, stderr = "", code = 0): string =>
  `process.stdout.write(${JSON.stringify(stdout)});process.stderr.write(${JSON.stringify(stderr)});process.exit(${code});`;
const ECHO_STUB =
  'import { readFileSync, writeFileSync } from "node:fs";' +
  'const text = readFileSync(0, "utf-8");writeFileSync("seen.json", text);process.stdout.write(text);';
const RECORD_STUB =
  'import { readFileSync, writeFileSync } from "node:fs";' +
  'writeFileSync("seen.json", JSON.stringify({ input: JSON.parse(readFileSync(0, "utf-8")), project: process.env.CLAUDE_PROJECT_DIR, cwd: process.cwd() }));';

/** Antigravity stdin for a wrapper run; `cwd` is the temp project, as agy sends it. */
const payload = (dir: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  conversationId: "conv-1", cwd: dir, hookEventName: "PreToolUse", modelName: "m", transcriptPath: "/t.jsonl",
  workspacePaths: [dir], lastUserInput: "do it", invocationNum: 0, executionNum: 0, error: "",
  toolCall: SHELL_CALL, ...extra,
});

/** Workspace hooks run with cwd `.agents/`, so the test does too. */
function runFile(dir: string, file: string, input: unknown) {
  const r = spawnSync("node", [path.join(dir, WRAPPER_DIR, file)], {
    cwd: path.join(dir, ".agents"), input: typeof input === "string" ? input : JSON.stringify(input), encoding: "utf-8",
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** Exports one hook around `stub` (a node script in the project) and runs its wrapper. */
function runHook(stub: string | undefined, hook: Partial<Hook>, extra: Record<string, unknown> = {}, dir = tmpDir()) {
  if (stub !== undefined) fs.writeFileSync(path.join(dir, "stub.mjs"), stub);
  exportParts({ hooks: [guardHook(hook)] }, dir);
  return { dir, ...runFile(dir, STUB_FILE, payload(dir, extra)) };
}
const seen = (dir: string): { input: Record<string, unknown>; project: string; cwd: string } =>
  JSON.parse(read(dir, "seen.json")) as { input: Record<string, unknown>; project: string; cwd: string };

function runGuard(permissions: PermissionEntry[], extra: Record<string, unknown>) {
  const dir = tmpDir();
  exportParts({ permissions }, dir);
  return runFile(dir, PERMISSIONS_FILE, payload(dir, extra));
}
const commandCall = (CommandLine: string): Record<string, unknown> => ({ toolCall: { id: "c", name: "run_command", args: { CommandLine } } });
const perm = (tool: string, pattern: string, action: PermissionEntry["action"]): PermissionEntry => ({ tool, pattern, action });

describe("Hooks are written as named hooks with wrapper scripts", () => {
  it("A guardrail on shell commands", () => {
    const { dir, files, items } = exportParts({ hooks: [{ event: "PreToolUse", matcher: "Bash", command: "./guard.sh" }] });
    expect(readJson(dir, HOOKS_JSON)).toEqual({
      "harnessport-guard": {
        PreToolUse: [{ matcher: "run_command", hooks: [{ type: "command", command: `node hooks/${GUARD_FILE}` }] }],
      },
    });
    expect(fs.existsSync(path.join(dir, WRAPPER_DIR, GUARD_FILE))).toBe(true);
    expect(files).toEqual(expect.arrayContaining([path.join(dir, WRAPPER_DIR, GUARD_FILE), path.join(dir, HOOKS_JSON)]));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "hook", name: "PreToolUse", status: "exact" });
    expect(items[0].reason).toContain("node");
  });

  it("A guardrail on shell commands writes the timeout in seconds only when the source has one", () => {
    const { dir } = exportParts({ hooks: [{ event: "PreToolUse", matcher: "Bash", command: "./guard.sh", timeout: 10 }] });
    const entry = readJson(dir, HOOKS_JSON)["harnessport-guard"] as { PreToolUse: Array<{ hooks: unknown[] }> };
    expect(entry.PreToolUse[0].hooks).toEqual([{ type: "command", command: `node hooks/${GUARD_FILE}`, timeout: 10 }]);
  });

  it("A file tool matcher names both spellings", () => {
    const { dir, items } = exportParts({ hooks: [{ event: "PreToolUse", matcher: "Write|Edit", command: "./guard.sh" }] });
    const named = readJson(dir, HOOKS_JSON)["harnessport-guard"] as { PreToolUse: Array<{ matcher: string }> };
    const names = named.PreToolUse[0].matcher.split("|");
    expect(names).toEqual(expect.arrayContaining(["write_file", "write_to_file", "edit_file", "replace_file_content"]));
    expect(items[0].status).toBe("lossy");
  });

  it("A Stop hook uses a flat list", () => {
    const { dir } = exportParts({ hooks: [{ event: "Stop", command: "./done.sh" }] });
    const named = readJson(dir, HOOKS_JSON)["harnessport-done"] as { Stop: Array<Record<string, unknown>> };
    expect(Array.isArray(named.Stop)).toBe(true);
    expect(named.Stop[0]).toMatchObject({ type: "command", command: "node hooks/harnessport-done.mjs" });
    expect(named.Stop[0]).not.toHaveProperty("hooks");
  });

  it("flat events never carry a hooks group and tool events always do", () => {
    const hooks: Hook[] = [
      { event: "SessionStart", command: "./a.sh" },
      { event: "UserPromptSubmit", command: "./b.sh" },
      { event: "PostToolUse", matcher: "Bash", command: "./c.sh" },
    ];
    const json = readJson(exportParts({ hooks }).dir, HOOKS_JSON) as Record<string, Record<string, Array<Record<string, unknown>>>>;
    expect(json["harnessport-a"].SessionStart[0]).not.toHaveProperty("hooks");
    expect(json["harnessport-b"].PreInvocation[0]).not.toHaveProperty("hooks");
    expect(json["harnessport-c"].PostToolUse[0]).toHaveProperty("hooks");
  });

  it("hooks with one command basename get numeric suffixes", () => {
    const { dir } = exportParts({ hooks: [guardHook({ command: "./g.sh" }), guardHook({ command: "./g.sh", matcher: "Read" })] });
    expect(Object.keys(readJson(dir, HOOKS_JSON))).toEqual(["harnessport-g", "harnessport-g-2"]);
    expect(fs.existsSync(path.join(dir, WRAPPER_DIR, "harnessport-g-2.mjs"))).toBe(true);
  });

  it("an existing different hooks.json is kept and every written entry is blocked", () => {
    const dir = tmpDir();
    fs.mkdirSync(path.join(dir, ".agents"), { recursive: true });
    fs.writeFileSync(path.join(dir, HOOKS_JSON), "{}\n");
    const { items } = exportParts({
      hooks: [guardHook()], formatters: [{ glob: "*.py", command: "ruff format" }], permissions: [perm("Bash", "git push:*", "deny")],
    }, dir);
    expect(read(dir, HOOKS_JSON)).toBe("{}\n");
    expect(items.map((i) => i.status)).toEqual(["blocked", "blocked", "blocked"]);
  });

  it("a dry run writes nothing and still reports", () => {
    const dir = tmpDir();
    const ctx = newWriteContext({ dryRun: true });
    const { items } = exportAntigravityHooks(dir, configWith({ hooks: [guardHook()] }), ctx);
    expect(fs.existsSync(path.join(dir, ".agents"))).toBe(false);
    expect(items[0].status).toBe("exact");
  });
});

describe("Events without an Antigravity equivalent are reported", () => {
  it("A Notification hook", () => {
    const { items, dir } = exportParts({ hooks: [{ event: "Notification", command: "./n.sh" }] });
    expect(items).toMatchObject([{ kind: "hook", name: "Notification", status: "dropped" }]);
    expect(fs.existsSync(path.join(dir, HOOKS_JSON))).toBe(false);
  });

  it("A PermissionRequest guardrail", () => {
    const { items } = exportParts({ hooks: [{ event: "PermissionRequest", command: "./p.sh" }] });
    expect(items).toMatchObject([{ kind: "hook", name: "PermissionRequest", status: "blocked" }]);
  });

  it("SubagentStop, SessionEnd and PreCompact are dropped, and a failClosed PreCompact is blocked", () => {
    const { items } = exportParts({
      hooks: [
        { event: "SubagentStop", command: "./a.sh" },
        { event: "SessionEnd", command: "./b.sh" },
        { event: "PreCompact", command: "./c.sh" },
        { event: "PreCompact", command: "./d.sh", failClosed: true },
      ],
    });
    expect(items.map((i) => i.status)).toEqual(["dropped", "dropped", "dropped", "blocked"]);
  });

  it("An unmappable matcher token is reported with hookStatus", () => {
    const { items } = exportParts({
      hooks: [guardHook({ matcher: "Bash|NotebookEdit" }), { event: "PostToolUse", matcher: "NotebookEdit", command: "./a.sh" }],
    });
    expect(items[0]).toMatchObject({ status: "blocked" });
    expect(items[0].reason).toContain("has no verified tool for `NotebookEdit`");
    expect(items[1]).toMatchObject({ status: "dropped" });
  });
});

describe("The wrapper translates Antigravity payloads", () => {
  it("A shell command is translated", () => {
    const r = runHook(ECHO_STUB, {});
    expect(r.status).toBe(0);
    expect(readJson(r.dir, "seen.json")).toMatchObject({
      tool_name: "Bash", tool_input: { command: "git push" }, hook_event_name: "PreToolUse", session_id: "conv-1", cwd: r.dir,
    });
  });

  it("runs the command in the payload cwd with CLAUDE_PROJECT_DIR set", () => {
    const r = runHook(RECORD_STUB, {});
    const s = seen(r.dir);
    expect(fs.realpathSync(s.cwd)).toBe(fs.realpathSync(r.dir));
    expect(s.project).toBe(r.dir);
  });

  it("A file tool is translated under either name", () => {
    const dir = tmpDir();
    const cases = [
      { name: "read_file", args: { Path: "/abs/a.ts" } },
      { name: "view_file", args: { AbsolutePath: "/abs/a.ts" } },
    ];
    for (const call of cases) {
      const r = runHook(RECORD_STUB, { matcher: "Read" }, { toolCall: { id: "c", ...call } }, dir);
      expect(r.status).toBe(0);
      expect(seen(dir).input).toMatchObject({ tool_name: "Read", tool_input: { file_path: "/abs/a.ts" } });
    }
  });

  it("maps edit, write and MCP calls and resolves relative paths against the payload cwd", () => {
    const dir = tmpDir();
    const cases: Array<[Record<string, unknown>, Record<string, unknown>]> = [
      [{ name: "edit_file", args: { Path: "src/a.ts", Target: "x", Replacement: "y" } }, { tool_name: "Edit", tool_input: { file_path: path.join(dir, "src/a.ts"), old_string: "x", new_string: "y" } }],
      [{ name: "write_to_file", args: { TargetFile: "/abs/b.ts", CodeContent: "c" } }, { tool_name: "Write", tool_input: { file_path: "/abs/b.ts", content: "c" } }],
      [{ name: "call_mcp_tool", args: { ServerName: "srv", ToolName: "t", Arguments: { a: 1 } } }, { tool_name: "mcp__srv__t", tool_input: { ServerName: "srv", ToolName: "t", Arguments: { a: 1 } } }],
      [{ name: "invoke_subagent", args: { Subagents: [{ Prompt: "p", TypeName: "gp" }] } }, { tool_name: "Agent", tool_input: { prompt: "p", subagent_type: "gp" } }],
      [{ name: "mystery_tool", args: { z: 1 } }, { tool_name: "mystery_tool", tool_input: { z: 1 } }],
    ];
    for (const [call, expected] of cases) {
      runHook(RECORD_STUB, { matcher: undefined }, { toolCall: { id: "c", ...call } }, dir);
      expect(seen(dir).input).toMatchObject(expected);
    }
  });

  it("Exit 2 denies", () => {
    const r = runHook(printing("", "no pushes", 2), {});
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({ decision: "deny", reason: "no pushes" });
  });

  it("a JSON deny or legacy block denies with the reason", () => {
    for (const out of [
      { hookSpecificOutput: { permissionDecision: "deny", permissionDecisionReason: "policy" } },
      { decision: "block", reason: "policy" },
    ]) {
      const r = runHook(printing(JSON.stringify(out)), {});
      expect(r.status).toBe(0);
      expect(JSON.parse(r.stdout)).toEqual({ decision: "deny", reason: "policy" });
    }
  });

  it("Silence stays silent", () => {
    for (const out of ["", "{}", JSON.stringify({ decision: "approve" })]) {
      const r = runHook(printing(out), {});
      expect(r.status).toBe(0);
      expect(r.stdout).toBe("");
    }
  });

  it("Ask becomes force_ask", () => {
    const r = runHook(printing(JSON.stringify({ hookSpecificOutput: { permissionDecision: "ask" } })), {});
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ decision: "force_ask" });
  });

  it("an allow with updatedInput overwrites with Antigravity argument names", () => {
    const out = { hookSpecificOutput: { permissionDecision: "allow", updatedInput: { command: "ls -la" } } };
    const r = runHook(printing(JSON.stringify(out)), {});
    expect(JSON.parse(r.stdout)).toEqual({ decision: "allow", overwrite: { CommandLine: "ls -la" } });
  });

  it("exits 0 and prints only the failure when the command crashes, unless failClosed", () => {
    const open = runHook(printing("", "boom", 1), {});
    expect(open.status).toBe(0);
    expect(open.stdout).toBe("");
    expect(open.stderr).toContain("boom");
    const closed = runHook(printing("", "boom", 1), { failClosed: true });
    expect(closed.status).toBe(0);
    expect(JSON.parse(closed.stdout)).toMatchObject({ decision: "deny" });
    for (const args of [undefined, ["x"]]) {
      const missing = runHook(undefined, { command: "./nope/stub.sh", args, failClosed: true });
      expect(missing.status).toBe(0);
      expect(JSON.parse(missing.stdout)).toMatchObject({ decision: "deny" });
    }
  });

  it("passes non-JSON stdout to stderr as no opinion", () => {
    const r = runHook(printing("Warning: x"), {});
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("Warning: x");
  });

  it("exits silently when toolCall is null or stdin is not JSON", () => {
    const dir = tmpDir();
    fs.writeFileSync(path.join(dir, "stub.mjs"), printing("", "no", 2));
    exportParts({ hooks: [guardHook()] }, dir);
    for (const input of [payload(dir, { toolCall: null }), "not json"]) {
      const r = runFile(dir, STUB_FILE, input);
      expect(r.status).toBe(0);
      expect(r.stdout).toBe("");
    }
  });

  it("filters call_mcp_tool on the server and tool", () => {
    const dir = tmpDir();
    fs.writeFileSync(path.join(dir, "stub.mjs"), printing("", "no", 2));
    exportParts({ hooks: [guardHook({ matcher: "mcp__srv__t" })] }, dir);
    const call = (ToolName: string) => ({ toolCall: { id: "c", name: "call_mcp_tool", args: { ServerName: "srv", ToolName } } });
    expect(JSON.parse(runFile(dir, STUB_FILE, payload(dir, call("t"))).stdout)).toMatchObject({ decision: "deny" });
    expect(runFile(dir, STUB_FILE, payload(dir, call("other"))).stdout).toBe("");
  });
});

describe("Other events map to their closest Antigravity event", () => {
  it("maps each Claude event to its Antigravity event, lossy with a reason", () => {
    const cases: Array<[Hook, string, string | undefined]> = [
      [{ event: "PostToolUse", matcher: "Bash", command: "./a.sh" }, "PostToolUse", "run_command"],
      [{ event: "PostToolUseFailure", matcher: "Bash", command: "./a.sh" }, "PostToolUse", "run_command"],
      [{ event: "Stop", command: "./a.sh" }, "Stop", undefined],
      [{ event: "SessionStart", command: "./a.sh" }, "SessionStart", undefined],
      [{ event: "SubagentStart", command: "./a.sh" }, "PreToolUse", "invoke_subagent"],
      [{ event: "UserPromptSubmit", command: "./a.sh" }, "PreInvocation", undefined],
    ];
    for (const [hook, agy, matcher] of cases) {
      const { dir, items } = exportParts({ hooks: [hook] });
      const events = readJson(dir, HOOKS_JSON)["harnessport-a"] as Record<string, Array<Record<string, unknown>>>;
      expect(Object.keys(events), hook.event).toEqual([agy]);
      expect(events[agy][0].matcher, hook.event).toBe(matcher);
      expect(items[0].status, hook.event).toBe("lossy");
      expect(items[0].reason, hook.event).toContain("authentication");
      expect(items[0].reason, hook.event).toContain("`node` on PATH");
    }
  });

  it("Prompt guard runs once per turn", () => {
    const stub = `import { writeFileSync } from "node:fs";writeFileSync("ran", "1");process.stderr.write("no");process.exit(2);`;
    const r = runHook(stub, { event: "UserPromptSubmit", matcher: undefined }, { hookEventName: "PreInvocation", invocationNum: 3, toolCall: null });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("");
    expect(fs.existsSync(path.join(r.dir, "ran"))).toBe(false);
  });

  it("Prompt guard blocks", () => {
    const stub = 'import { readFileSync, writeFileSync } from "node:fs";' +
      'writeFileSync("seen.json", JSON.stringify({ input: JSON.parse(readFileSync(0, "utf-8")) }));process.stderr.write("no");process.exit(2);';
    const r = runHook(stub, { event: "UserPromptSubmit", matcher: undefined }, { hookEventName: "PreInvocation", invocationNum: 0, lastUserInput: "do it", toolCall: null });
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({ injectSteps: [{ errorMessage: { userMessage: "no" } }], terminationBehavior: "terminate" });
    expect(seen(r.dir).input).toMatchObject({ prompt: "do it", hook_event_name: "UserPromptSubmit" });
  });

  it("Stop block continues", () => {
    const r = runHook(printing(JSON.stringify({ decision: "block", reason: "not done" })), { event: "Stop", matcher: undefined }, { hookEventName: "Stop", toolCall: null, executionNum: 0 });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('{"decision":"continue","reason":"not done"}');
  });

  it("Stop passes stop_hook_active from executionNum", () => {
    const r = runHook(RECORD_STUB, { event: "Stop", matcher: undefined }, { toolCall: null, executionNum: 2 });
    expect(seen(r.dir).input).toMatchObject({ hook_event_name: "Stop", stop_hook_active: true });
  });

  it("Stop prefers continuationActive over executionNum", () => {
    const active = runHook(RECORD_STUB, { event: "Stop", matcher: undefined }, { toolCall: null, executionNum: 0, continuationActive: true });
    expect(seen(active.dir).input).toMatchObject({ stop_hook_active: true });
    const idle = runHook(RECORD_STUB, { event: "Stop", matcher: undefined }, { toolCall: null, executionNum: 2, continuationActive: false });
    expect(seen(idle.dir).input).toMatchObject({ stop_hook_active: false });
  });

  it("Session context is injected", () => {
    const out = JSON.stringify({ hookSpecificOutput: { additionalContext: "hello" } });
    const r = runHook(printing(out), { event: "SessionStart", matcher: undefined }, { hookEventName: "SessionStart", toolCall: null });
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout).injectSteps[0].systemMessage.systemMessage).toBe("hello");
  });

  it("a PostToolUse source hook runs on success only and a PostToolUseFailure one on error only", () => {
    for (const [event, error, runs] of [
      ["PostToolUse", "", true], ["PostToolUse", "boom", false], ["PostToolUseFailure", "boom", true], ["PostToolUseFailure", "", false],
    ] as const) {
      const dir = tmpDir();
      runHook(RECORD_STUB, { event, matcher: "Bash" }, { error }, dir);
      expect(fs.existsSync(path.join(dir, "seen.json")), `${event} error=${error}`).toBe(runs);
      if (runs) expect(seen(dir).input).toMatchObject({ hook_event_name: event, ...(event === "PostToolUse" ? { tool_response: {} } : { error }) });
    }
  });

  it("a SubagentStart wrapper filters on the agent type", () => {
    const call = (TypeName: string) => ({ toolCall: { id: "c", name: "invoke_subagent", args: { Subagents: [{ Prompt: "p", TypeName }] } } });
    const dir = tmpDir();
    fs.writeFileSync(path.join(dir, "stub.mjs"), printing("", "no", 2));
    exportParts({ hooks: [guardHook({ event: "SubagentStart", matcher: "reviewer" })] }, dir);
    expect(JSON.parse(runFile(dir, STUB_FILE, payload(dir, call("reviewer"))).stdout)).toMatchObject({ decision: "deny" });
    expect(runFile(dir, STUB_FILE, payload(dir, call("other"))).stdout).toBe("");
  });
});

describe("Generated wrappers import back as Claude hooks", () => {
  it("A hook round-trips", () => {
    const hook: Hook = { event: "PreToolUse", matcher: "Bash", command: "./guard.sh" };
    const { dir } = exportParts({ hooks: [hook] });
    const imported = importAntigravityHooks(dir);
    expect(imported.hooks).toEqual([hook]);
    expect(imported.items).toEqual([]);
  });

  it("keeps timeout, failClosed and args", () => {
    const hook: Hook = { event: "PreToolUse", matcher: "Bash|Read", command: "node", args: ["a.mjs"], timeout: 10, failClosed: true };
    const { dir } = exportParts({ hooks: [hook] });
    expect(importAntigravityHooks(dir).hooks).toEqual([hook]);
  });

  it("round-trips every mapped Claude event", () => {
    const hooks: Hook[] = [
      { event: "PostToolUse", matcher: "Write|Edit", command: "./a.sh" },
      { event: "PostToolUseFailure", matcher: "Bash", command: "./b.sh" },
      { event: "Stop", command: "./c.sh", failClosed: true },
      { event: "SessionStart", command: "./d.sh" },
      { event: "SubagentStart", command: "./e.sh" },
      { event: "UserPromptSubmit", command: "./f.sh", timeout: 5 },
    ];
    const { dir } = exportParts({ hooks });
    expect(importAntigravityHooks(dir).hooks).toEqual(hooks);
  });

  it("reports a hand-written hook as dropped and leaves the fixture alone", () => {
    const imported = importAntigravityHooks(NATIVE_FIXTURE);
    expect(imported.hooks).toEqual([]);
    expect(imported.items).toEqual([
      expect.objectContaining({
        phase: "import", kind: "hook", name: "PostToolUse", status: "dropped",
        reason: "Antigravity hook payloads differ from the Claude contract, so a hand-written hook cannot be reused as is",
      }),
    ]);
  });

  it("reports a wrapper whose metadata line was edited as dropped", () => {
    const { dir } = exportParts({ hooks: [guardHook()] });
    const file = path.join(dir, WRAPPER_DIR, STUB_FILE);
    fs.writeFileSync(file, `// edited\n${fs.readFileSync(file, "utf-8")}`);
    const imported = importAntigravityHooks(dir);
    expect(imported.hooks).toEqual([]);
    expect(imported.items).toMatchObject([{ status: "dropped" }]);
  });
});

describe("Formatters run as a post-edit hook", () => {
  const FORMATTER: Formatter = { glob: "*.py", command: "ruff format" };

  it("A formatter is written and imported", () => {
    const { dir, items } = exportParts({ formatters: [FORMATTER] });
    const imported = importAntigravityHooks(dir);
    expect(imported.formatters).toEqual([FORMATTER]);
    expect(imported.hooks).toEqual([]);
    expect(items).toMatchObject([{ kind: "formatter", name: "*.py", status: "lossy" }]);
    const named = readJson(dir, HOOKS_JSON)["harnessport-format"] as { PostToolUse: Array<{ matcher: string; hooks: Array<{ command: string }> }> };
    expect(named.PostToolUse[0].matcher.split("|")).toEqual(FILE_TOOLS);
    expect(named.PostToolUse[0].hooks[0].command).toBe(`node hooks/${RUNNER_FILE} "*.py" ruff format`);
  });

  it("A formatter needing a shell", () => {
    const { items, dir } = exportParts({ formatters: [{ glob: "*.py", command: "black . && isort ." }] });
    expect(items).toMatchObject([{ kind: "formatter", status: "dropped" }]);
    expect(fs.existsSync(path.join(dir, HOOKS_JSON))).toBe(false);
  });

  it("round-trips several formatters in order", () => {
    const formatters = [FORMATTER, { glob: "src/**/*.ts", command: "prettier --write" }];
    expect(importAntigravityHooks(exportParts({ formatters }).dir).formatters).toEqual(formatters);
  });

  it("the runner formats the edited path under either argument spelling and skips other files", () => {
    const dir = tmpDir();
    const fmt = path.join(dir, "fmt.mjs");
    fs.writeFileSync(fmt, 'import { appendFileSync } from "node:fs";appendFileSync(process.argv[1] + ".log", process.argv[2] + "\\n");');
    exportParts({ formatters: [{ glob: "*.py", command: `node ${fmt}` }] }, dir);
    const target = path.join(dir, "a.py");
    const call = (args: Record<string, string>) => ({ toolCall: { id: "c", name: "write_file", args } });
    const r1 = spawnSync("node", [path.join(dir, WRAPPER_DIR, RUNNER_FILE), "*.py", "node", fmt], { input: JSON.stringify(call({ Path: target })), encoding: "utf-8" });
    const r2 = spawnSync("node", [path.join(dir, WRAPPER_DIR, RUNNER_FILE), "*.py", "node", fmt], { input: JSON.stringify(call({ TargetFile: target })), encoding: "utf-8" });
    const r3 = spawnSync("node", [path.join(dir, WRAPPER_DIR, RUNNER_FILE), "*.py", "node", fmt], { input: JSON.stringify(call({ Path: path.join(dir, "a.ts") })), encoding: "utf-8" });
    expect([r1.status, r2.status, r3.status]).toEqual([0, 0, 0]);
    expect(fs.readFileSync(`${fmt}.log`, "utf-8")).toBe(`${target}\n${target}\n`);
  });

  it("the runner resolves a relative edited path against the payload cwd", () => {
    const dir = tmpDir();
    const fmt = path.join(dir, "fmt.mjs");
    fs.writeFileSync(fmt, 'import { appendFileSync } from "node:fs";appendFileSync(process.argv[1] + ".log", process.argv[2] + "\\n");');
    exportParts({ formatters: [{ glob: "*.py", command: `node ${fmt}` }] }, dir);
    const input = JSON.stringify({ cwd: dir, toolCall: { id: "c", name: "write_file", args: { Path: "src/a.py" } } });
    const r = spawnSync("node", [path.join(dir, WRAPPER_DIR, RUNNER_FILE), "*.py", "node", fmt], { input, encoding: "utf-8" });
    expect(r.status).toBe(0);
    expect(fs.readFileSync(`${fmt}.log`, "utf-8")).toBe(`${dir}/src/a.py\n`);
  });
});

describe("Permissions are enforced by a guard hook", () => {
  const DENY_PUSH = perm("Bash", "git push:*", "deny");

  it("A deny rule blocks", () => {
    const r = runGuard([DENY_PUSH], commandCall("git push origin main"));
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ decision: "deny" });
    expect(JSON.parse(r.stdout).reason).toContain("Bash(git push:*)");
  });

  it("Deny outranks allow", () => {
    const r = runGuard([perm("Bash", "git:*", "allow"), DENY_PUSH], commandCall("git push"));
    expect(JSON.parse(r.stdout)).toMatchObject({ decision: "deny" });
  });

  it("A non-matching command passes silently", () => {
    const r = runGuard([DENY_PUSH], commandCall("ls"));
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("");
  });

  it("an ask rule prints force_ask and an allow-only match prints allow with the rule", () => {
    const rules = [perm("Bash", "git:*", "allow"), perm("Bash", "git commit:*", "ask")];
    expect(JSON.parse(runGuard(rules, commandCall("git commit -m x")).stdout)).toMatchObject({ decision: "force_ask" });
    expect(JSON.parse(runGuard(rules, commandCall("git status")).stdout)).toEqual({ decision: "allow", permissionOverrides: ["Bash(git:*)"] });
  });

  it("matches word by word and honours exact-only patterns", () => {
    expect(runGuard([perm("Bash", "git:*", "deny")], commandCall("gitk")).stdout).toBe("");
    expect(runGuard([perm("Bash", "git push *", "deny")], commandCall("git   push -f")).stdout).not.toBe("");
    expect(runGuard([perm("Bash", "git status", "deny")], commandCall("git status -s")).stdout).toBe("");
    expect(runGuard([perm("Bash", "git status", "deny")], commandCall("git status")).stdout).not.toBe("");
  });

  it("denies a compound command that contains a denied one and never allows a compound command", () => {
    expect(JSON.parse(runGuard([DENY_PUSH], commandCall("ls && git push")).stdout)).toMatchObject({ decision: "deny" });
    expect(JSON.parse(runGuard([DENY_PUSH], commandCall("echo $(git push)")).stdout)).toMatchObject({ decision: "deny" });
    expect(runGuard([perm("Bash", "ls:*", "allow")], commandCall("ls; rm -rf /")).stdout).toBe("");
  });

  it("applies Read, Write and WebFetch rules to the matching tools", () => {
    const rules = [perm("Read", "**/.env", "deny"), perm("Write", "src/**", "ask"), perm("WebFetch", "domain:evil.example", "deny")];
    const call = (name: string, args: Record<string, string>) => ({ toolCall: { id: "c", name, args } });
    expect(JSON.parse(runGuard(rules, call("view_file", { AbsolutePath: "/p/app/.env" })).stdout)).toMatchObject({ decision: "deny" });
    expect(JSON.parse(runGuard(rules, call("grep_search", { SearchPath: "/p/app/.env" })).stdout)).toMatchObject({ decision: "deny" });
    expect(runGuard(rules, call("read_file", { Path: "/p/app/main.ts" })).stdout).toBe("");
    expect(JSON.parse(runGuard(rules, call("replace_file_content", { TargetFile: "src/a.ts" })).stdout)).toMatchObject({ decision: "force_ask" });
    expect(JSON.parse(runGuard(rules, call("read_url_content", { Url: "https://api.evil.example/x" })).stdout)).toMatchObject({ decision: "deny" });
    expect(runGuard(rules, call("read_url_content", { Url: "https://good.example/x" })).stdout).toBe("");
  });

  it("asks for an MCP tool", () => {
    const call = (ToolName: string) => ({ toolCall: { id: "c", name: "call_mcp_tool", args: { ServerName: "srv", ToolName } } });
    expect(JSON.parse(runGuard([perm("mcp__srv__tool", "*", "ask")], call("tool")).stdout)).toMatchObject({ decision: "force_ask" });
    expect(runGuard([perm("mcp__srv__tool", "*", "ask")], call("other")).stdout).toBe("");
  });

  it("registers the guard as one named hook on every tool", () => {
    const { dir } = exportParts({ permissions: [DENY_PUSH, perm("Bash", "ls:*", "allow")] });
    expect(readJson(dir, HOOKS_JSON)).toEqual({
      "harnessport-permissions": {
        PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: `node hooks/${PERMISSIONS_FILE}` }] }],
      },
    });
    expect(read(dir, `${WRAPPER_DIR}/${PERMISSIONS_FILE}`).split("\n", 1)[0]).toMatch(/^const PERMISSIONS = \[.*\];$/);
  });

  it("A rule that cannot be expressed is blocked", () => {
    const { items, dir } = exportParts({
      permissions: [perm("WebSearch", "*", "deny"), perm("WebSearch", "*", "ask"), perm("WebSearch", "*", "allow"), perm("Bash", "rm -rf *.log", "deny"), perm("Bash", "rm -rf *.log", "allow")],
    });
    expect(items.map((i) => i.status)).toEqual(["blocked", "blocked", "dropped", "blocked", "dropped"]);
    expect(fs.existsSync(path.join(dir, HOOKS_JSON))).toBe(false);
  });

  it("an unexpressible rule is never written as an allow", () => {
    const { dir } = exportParts({ permissions: [perm("WebSearch", "*", "deny"), DENY_PUSH] });
    const metadata = read(dir, `${WRAPPER_DIR}/${PERMISSIONS_FILE}`).split("\n", 1)[0];
    expect(JSON.parse(metadata.slice("const PERMISSIONS = ".length, -1))).toEqual([DENY_PUSH]);
  });

  it("Exported permissions carry the caveat", () => {
    const { items } = exportParts({ permissions: [DENY_PUSH] });
    expect(items).toMatchObject([{ kind: "permission", name: "Bash(git push:*)", status: "lossy" }]);
    expect(items[0].reason).toContain("authentication");
    expect(items[0].reason).toContain("headless");
  });

  it("treats a lower-case tool name as the Claude tool", () => {
    const { items, dir } = exportParts({ permissions: [perm("bash", "npm run:*", "allow")] });
    expect(items).toMatchObject([{ status: "lossy" }]);
    expect(importAntigravityHooks(dir).permissions).toEqual([perm("Bash", "npm run:*", "allow")]);
  });

  it("A guard imports back", () => {
    const permissions = [DENY_PUSH, perm("Bash", "git:*", "allow"), perm("mcp__srv__tool", "*", "ask")];
    const { dir } = exportParts({ permissions });
    const imported = importAntigravityHooks(dir);
    expect(imported.permissions).toEqual(permissions);
    expect(imported.hooks).toEqual([]);
  });

  it("imports hooks, formatters and permissions from one hooks.json", () => {
    const hook: Hook = { event: "Stop", command: "./done.sh" };
    const formatter: Formatter = { glob: "*.py", command: "ruff format" };
    const permission = perm("Bash", "git push:*", "deny");
    const { dir } = exportParts({ hooks: [hook], formatters: [formatter], permissions: [permission] });
    const imported = importAntigravityHooks(dir);
    expect(imported).toMatchObject({ hooks: [hook], formatters: [formatter], permissions: [permission], items: [] });
  });
});

describe("Existing exports stay byte-identical", () => {
  // The Cursor runner as generated before Antigravity support.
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

  it("Cursor formatter runner is unchanged", () => {
    const dir = tmpDir();
    cursorConverter.export(dir, configWith({ formatters: [{ glob: "*.py", command: "ruff format" }] }), {});
    expect(read(dir, ".cursor/hooks/harnessport-format.mjs")).toBe(CURSOR_RUNNER_BEFORE);
    expect(formatRunnerSource("file_path")).toBe(CURSOR_RUNNER_BEFORE);
  });

  it("an expression over the payload parses it once and a single use is inlined", () => {
    expect(formatRunnerSource("d.file_path")).toBe(CURSOR_RUNNER_BEFORE);
    const antigravity = read(exportParts({ formatters: [{ glob: "*.py", command: "ruff format" }] }).dir, `${WRAPPER_DIR}/${RUNNER_FILE}`);
    expect(antigravity).toContain('try { const d = JSON.parse(readFileSync(0, "utf-8")); file = ');
    expect(antigravity.match(/JSON\.parse\(readFileSync/g)).toHaveLength(1);
  });
});
