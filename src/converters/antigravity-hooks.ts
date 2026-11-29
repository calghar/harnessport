import * as fs from "node:fs";
import * as path from "node:path";
import { NO_PERMISSIONS } from "./types.js";
import {
  FORMAT_RUNNER_MARKER,
  GLOB_REGEXP_LINES,
  formatRunnerSource,
  formatterItem,
  parseRunnerCommand,
  writableFormatters,
} from "./formatter-runner.js";
import type { Formatter, FidelityItem, HarnessConfig, Hook, PermissionEntry } from "../schema.js";
import type { WriteContext } from "../utils.js";
import { hookStatus, permissionStatus, readJsonAs, slugify, writeIfNotDry } from "../utils.js";

// Interface fixed by openspec/changes/add-antigravity-target/design.md, decisions 1 and 6 to 11.

const TARGET = "Antigravity CLI";
const AGENTS_DIR = ".agents";
const HOOKS_DIR = "hooks";
const HOOKS_FILE = "hooks.json";
const NAME_PREFIX = "harnessport-";
const WRAPPER_EXT = ".mjs";
const FORMAT_NAME = FORMAT_RUNNER_MARKER.slice(0, -WRAPPER_EXT.length);
const PERMISSIONS_NAME = `${NAME_PREFIX}permissions`;
const HOOK_CONSTANT = "HOOK";
const PERMISSIONS_CONSTANT = "PERMISSIONS";
const MCP_TOOL = "call_mcp_tool";
const ANY_MATCHER = "*";
const GUARD_FALLBACK = "hook";
// Hooks run with cwd `.agents/`, so a relative edited path resolves against the payload cwd.
const FORMAT_FILE_EXPR =
  '((p) => typeof p === "string" && p !== "" && d.cwd && !/^([\\\\/]|[A-Za-z]:)/.test(p) ? d.cwd + "/" + p : p)(d.toolCall?.args?.Path ?? d.toolCall?.args?.TargetFile)';
const AGY_PRE = "PreToolUse";
const AGY_POST = "PostToolUse";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// --- Tool tables, embedded into every wrapper so it needs no imports beyond node: built-ins ---

const EDIT_NAMES = ["edit_file", "replace_file_content", "multi_replace_file_content"];
const TOOL_NAMES: Record<string, string[]> = {
  Bash: ["run_command"],
  Read: ["read_file", "view_file"],
  Write: ["write_file", "write_to_file"],
  Edit: EDIT_NAMES,
  MultiEdit: EDIT_NAMES,
  Grep: ["grep_search"],
  Glob: ["find_by_name"],
  WebSearch: ["search_web"],
  WebFetch: ["read_url_content"],
  Agent: ["invoke_subagent"],
};
// Claude `tool_input` key to the dotted path in `toolCall.args`.
const TOOL_KEYS: Record<string, Record<string, string>> = {
  run_command: { command: "CommandLine", working_directory: "Cwd" },
  read_file: { file_path: "Path" },
  view_file: { file_path: "AbsolutePath" },
  write_file: { file_path: "Path", content: "Content" },
  write_to_file: { file_path: "TargetFile", content: "CodeContent" },
  edit_file: { file_path: "Path", old_string: "Target", new_string: "Replacement" },
  replace_file_content: { file_path: "TargetFile", old_string: "TargetContent", new_string: "ReplacementContent" },
  search_web: { query: "query" },
  read_url_content: { url: "Url" },
  invoke_subagent: { prompt: "Subagents.0.Prompt", subagent_type: "Subagents.0.TypeName" },
};
// A permission rule on the key tool applies to calls of the listed Claude tools.
const RULE_TOOLS: Record<string, string[]> = {
  Bash: ["Bash"],
  Read: ["Read", "Grep"],
  Write: ["Write", "Edit"],
  Edit: ["Write", "Edit"],
  WebFetch: ["WebFetch"],
};
const MAPS = { tools: TOOL_NAMES, keys: TOOL_KEYS, rules: RULE_TOOLS, mcp: MCP_TOOL };
const PERMISSION_TOOLS: Record<string, string> = {
  bash: "Bash", read: "Read", write: "Write", edit: "Edit", multiedit: "Edit", webfetch: "WebFetch",
};
const FORMAT_MATCHER = [...TOOL_NAMES.Write, ...EDIT_NAMES].join("|");

const parseMcpTool = (tool: string): { server: string; tool: string } | undefined => {
  const match = /^mcp__(.+?)__(.+)$/.exec(tool);
  return match ? { server: match[1], tool: match[2] } : undefined;
};

// --- Wrapper sources ---

const COMMON = String.raw`
import { readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
const out = (o) => { process.stdout.write(JSON.stringify(o)); };
const warn = (m) => { process.stderr.write("harnessport: " + m + "\n"); };
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const get = (o, p) => p.split(".").reduce((v, k) => (v == null ? undefined : v[k]), o);
const claudeTool = (call) => call.name === MAPS.mcp
  ? "mcp__" + call.args?.ServerName + "__" + call.args?.ToolName
  : Object.keys(MAPS.tools).find((t) => MAPS.tools[t].includes(call.name)) ?? call.name;
function toolInput(call, cwd) {
  if (!Object.hasOwn(MAPS.keys, call.name)) return call.args ?? {};
  const input = {};
  for (const [k, p] of Object.entries(MAPS.keys[call.name])) { const v = get(call.args, p); if (v !== undefined) input[k] = v; }
  if (typeof input.file_path === "string" && !isAbsolute(input.file_path)) input.file_path = resolve(cwd, input.file_path);
  return input;
}
function readPayload() {
  try { const d = JSON.parse(readFileSync(0, "utf-8")); if (isObject(d)) return d; } catch (e) { /* reported below */ }
  warn("stdin is not a JSON object");
}
const cwdOf = (d) => (typeof d.cwd === "string" && d.cwd !== "" ? d.cwd : process.cwd());
`;

const HOOK_BODY = String.raw`
import { spawnSync } from "node:child_process";
const EV = HOOK.sourceEvent;
const TOOL_EVENTS = ["PreToolUse", "PostToolUse", "PostToolUseFailure", "SubagentStart"];
const listed = (matcher, name) => !matcher || matcher === "*" || matcher.split("|").includes(name);
const put = (o, p, v) => {
  const ks = p.split(".");
  ks.slice(0, -1).reduce((c, k, i) => (c[k] ??= /^\d+$/.test(ks[i + 1]) ? [] : {}), o)[ks.at(-1)] = v;
};
function overwrite(call, updated) {
  const keys = Object.hasOwn(MAPS.keys, call.name) ? MAPS.keys[call.name] : {};
  const over = {};
  for (const [k, v] of Object.entries(updated)) put(over, Object.hasOwn(keys, k) ? keys[k] : k, v);
  return over;
}
function block(msg) {
  if (EV === "PreToolUse" || EV === "SubagentStart") out({ decision: "deny", reason: msg });
  else if (EV === "Stop") out({ decision: "continue", reason: msg });
  else if (EV === "UserPromptSubmit") out({ injectSteps: [{ errorMessage: { userMessage: msg } }], terminationBehavior: "terminate" });
  else warn(msg);
}
function main() {
  const d = readPayload();
  if (!d) return;
  const call = isObject(d.toolCall) ? d.toolCall : undefined;
  if (TOOL_EVENTS.includes(EV) && !call) return;
  const failed = typeof d.error === "string" && d.error !== "";
  if ((EV === "PostToolUse" && failed) || (EV === "PostToolUseFailure" && !failed)) return;
  if (EV === "UserPromptSubmit" && d.invocationNum !== 0) return;
  const cwd = cwdOf(d);
  const input = { session_id: d.conversationId, cwd, hook_event_name: EV, transcript_path: d.transcriptPath };
  if (call) {
    input.tool_name = claudeTool(call);
    input.tool_input = toolInput(call, cwd);
    if (call.name === MAPS.mcp && !listed(HOOK.matcher, input.tool_name)) return;
    if (EV === "SubagentStart" && !listed(HOOK.matcher, input.tool_input.subagent_type)) return;
  }
  if (EV === "PostToolUse") input.tool_response = {};
  if (EV === "PostToolUseFailure") input.error = d.error;
  if (EV === "UserPromptSubmit") input.prompt = d.lastUserInput;
  if (EV === "Stop") input.stop_hook_active = d.continuationActive ?? d.executionNum > 0;
  const opts = { input: JSON.stringify(input), encoding: "utf-8", cwd, env: { ...process.env, CLAUDE_PROJECT_DIR: cwd } };
  const r = HOOK.args ? spawnSync(HOOK.command, HOOK.args, opts) : spawnSync(HOOK.command, { ...opts, shell: true });
  if (r.error || r.status === null || (r.status !== 0 && r.status !== 2)) {
    const why = r.error ? r.error.message : r.status === null ? "terminated by " + r.signal : "exited " + r.status + " " + r.stderr.trim();
    return HOOK.failClosed ? block("command failed: " + why) : warn(why);
  }
  let o = {};
  const text = r.stdout.trim();
  if (text !== "") { try { const p = JSON.parse(text); if (isObject(p)) o = p; } catch (e) { warn(text); } }
  const hso = isObject(o.hookSpecificOutput) ? o.hookSpecificOutput : {};
  const decision = hso.permissionDecision ?? o.permissionDecision ?? o.decision;
  const reason = hso.permissionDecisionReason ?? o.permissionDecisionReason ?? o.reason;
  const stderr = r.stderr.trim();
  if (r.status === 2 || decision === "deny" || decision === "block") return block(reason ?? (stderr || "blocked by hook"));
  if (stderr !== "") warn(stderr);
  if (EV === "PreToolUse" || EV === "SubagentStart") {
    if (decision === "ask") return out({ decision: "force_ask", reason: reason ?? "confirmation required" });
    const updated = hso.updatedInput ?? o.updatedInput;
    if (EV === "PreToolUse" && decision === "allow" && isObject(updated)) return out({ decision: "allow", overwrite: overwrite(call, updated) });
  }
  const context = hso.additionalContext ?? o.additionalContext;
  if (EV === "SessionStart" && typeof context === "string") out({ injectSteps: [{ systemMessage: { systemMessage: context } }] });
}
main();
`;

const GUARD_BODY = String.raw`
import { homedir } from "node:os";
import { relative } from "node:path";
${GLOB_REGEXP_LINES.join("\n")}
const SEPARATORS = /&&|\|\||[;|&\n\x60()]|\$\(/;
const words = (s) => s.trim().split(/\s+/);
const bashHit = (pat, cmd) => {
  if (pat === "*") return true;
  const want = words(pat.replace(/[: ]\*$/, ""));
  const got = words(cmd);
  return want.length <= got.length && (/[: ]\*$/.test(pat) || want.length === got.length) && want.every((w, i) => w === got[i]);
};
const fileHit = (pat, file, cwd) => {
  const glob = pat.startsWith("~/") ? homedir() + pat.slice(1) : pat.replace(/^\.\//, "");
  return [file, relative(cwd, file)].some((c) => toRegExp(glob).test(c));
};
const hostOf = (url) => { try { return new URL(url).hostname; } catch (e) { return undefined; } };
const domainHit = (pat, url) => {
  const host = hostOf(url);
  const domain = pat.slice("domain:".length);
  return pat === "*" || (host !== undefined && (host === domain || host.endsWith("." + domain)));
};
function hit(e, tool, input, call, cwd) {
  if (e.tool.startsWith("mcp__")) return tool === e.tool;
  if (!(MAPS.rules[e.tool] ?? []).includes(tool)) return false;
  if (e.tool === "Bash") {
    const cmd = input.command;
    if (typeof cmd !== "string") return false;
    const parts = cmd.split(SEPARATORS);
    return e.action === "allow" ? parts.length === 1 && bashHit(e.pattern, cmd) : parts.some((p) => p.trim() !== "" && bashHit(e.pattern, p));
  }
  if (e.tool === "WebFetch") return typeof input.url === "string" && domainHit(e.pattern, input.url);
  const file = input.file_path ?? call.args?.SearchPath;
  return typeof file === "string" && fileHit(e.pattern, resolve(cwd, file), cwd);
}
function main() {
  const d = readPayload();
  if (!d || !isObject(d.toolCall)) return;
  const call = d.toolCall;
  const cwd = cwdOf(d);
  const tool = claudeTool(call);
  const input = toolInput(call, cwd);
  for (const action of ["deny", "ask", "allow"]) {
    const e = PERMISSIONS.find((r) => r.action === action && hit(r, tool, input, call, cwd));
    if (!e) continue;
    const rule = e.tool + "(" + e.pattern + ")";
    if (action === "deny") return out({ decision: "deny", reason: "denied by permission rule " + rule });
    if (action === "ask") return out({ decision: "force_ask", reason: "permission rule " + rule + " requires confirmation" });
    return out({ decision: "allow", permissionOverrides: [rule] });
  }
}
main();
`;

const MAPS_LINE = `const MAPS = ${JSON.stringify(MAPS)};`;

const hookWrapperSource = (hook: Hook, event: string): string =>
  `const ${HOOK_CONSTANT} = ${JSON.stringify({
    command: hook.command,
    sourceEvent: hook.event,
    ...(hook.matcher && { matcher: hook.matcher }),
    ...(hook.args && { args: hook.args }),
    ...(hook.timeout !== undefined && { timeout: hook.timeout }),
    ...(hook.failClosed !== undefined && { failClosed: hook.failClosed }),
    event,
  })};\n${MAPS_LINE}${COMMON}${HOOK_BODY}`;

const guardWrapperSource = (rules: PermissionEntry[]): string =>
  `const ${PERMISSIONS_CONSTANT} = ${JSON.stringify(rules)};\n${MAPS_LINE}${COMMON}${GUARD_BODY}`;

// --- Event and matcher mapping ---

const REASON_NODE = "needs `node` on PATH";
const REASON_AUTH = "hooks do not fire under every `agy` authentication mode (CLI issue #893)";
const REASON_NAMES = "the matcher lists several Antigravity tool names, which differ across `agy` versions";
const REASON_MCP = "the `call_mcp_tool` argument spelling is unverified; the wrapper filters on the server and tool";
const REASON_FOREIGN = "Antigravity hook payloads differ from the Claude contract, so a hand-written hook cannot be reused as is";
const REASON_HOOKS_REFUSED = "`.agents/hooks.json` already exists with different content; this entry was not written";
const REASON_WRAPPER_REFUSED = "a different wrapper file already exists at this path; this entry was not written";
const REASON_FORMAT_NAMES = "matcher names differ across `agy` versions; both are written";
const REASON_PERMISSION =
  `enforced by a PreToolUse hook; ${REASON_AUTH} and \`ask\` is denied in headless mode`;

type EventSpec = {
  agy: string;
  shape: "matcher" | "flat";
  fixedMatcher?: string;
  status: "exact" | "lossy";
  reason?: string;
};
const EVENTS: Record<string, EventSpec> = {
  PreToolUse: { agy: AGY_PRE, shape: "matcher", status: "exact" },
  PostToolUse: { agy: AGY_POST, shape: "matcher", status: "lossy", reason: "the payload has no tool output and the hook cannot inject context" },
  PostToolUseFailure: { agy: AGY_POST, shape: "matcher", status: "lossy", reason: "the failure is the `error` string only" },
  Stop: { agy: "Stop", shape: "flat", status: "lossy", reason: "also fires when the agent is not idle" },
  SessionStart: { agy: "SessionStart", shape: "flat", status: "lossy", reason: "fires once per conversation, no `source` field" },
  SubagentStart: { agy: AGY_PRE, shape: "matcher", fixedMatcher: "invoke_subagent", status: "lossy", reason: "before spawn only" },
  UserPromptSubmit: { agy: "PreInvocation", shape: "flat", status: "lossy", reason: "runs per model call, gated on `invocationNum` 0; enforcement UNVERIFIED on 1.5.x" },
};
const eventSpec = (event: string): EventSpec | undefined => (Object.hasOwn(EVENTS, event) ? EVENTS[event] : undefined);

/** Antigravity matcher plus the lossy reasons, or the first token with no tool. */
function mapMatcher(matcher: string | undefined): { matcher: string; reasons: string[] } | { blocked: string } {
  if (matcher === undefined || matcher === "" || matcher === ANY_MATCHER) return { matcher: ANY_MATCHER, reasons: [] };
  const tokens = matcher.split("|");
  const bad = tokens.find((t) => !Object.hasOwn(TOOL_NAMES, t) && !parseMcpTool(t));
  if (bad !== undefined) return { blocked: bad };
  const names = [...new Set(tokens.flatMap((t) => (Object.hasOwn(TOOL_NAMES, t) ? TOOL_NAMES[t] : [MCP_TOOL])))];
  return {
    matcher: names.join("|"),
    reasons: [...(names.length > 1 ? [REASON_NAMES] : []), ...(tokens.some(parseMcpTool) ? [REASON_MCP] : [])],
  };
}

const HOOK_INTERPRETERS = new Set(["bash", "sh", "python", "python3", "node", "bun"]);

function hookCommandBasename(hookCommand: string): string | undefined {
  const words = hookCommand.match(/"[^"]*"|'[^']*'|\S+/g)?.map((word) => word.replace(/^(['"])(.*)\1$/, "$2")) ?? [];
  if (words.length === 0) return undefined;
  let script: string | undefined;
  if (HOOK_INTERPRETERS.has(path.basename(words[0]))) {
    if (words.includes("-c") || words.includes("-e")) return undefined;
    script = words.slice(1).find((word) => !word.startsWith("-"));
  } else if (words[0].includes("/") || path.extname(words[0]) !== "") {
    script = words[0];
  }
  if (!script) return undefined;
  const filename = path.basename(script);
  const name = slugify(filename.slice(0, filename.length - path.extname(filename).length));
  return name && name !== "-" ? name : undefined;
}

// --- Permissions ---

const LIMIT_TOOL = (tool: string): string => `has no verified Antigravity equivalent for the \`${tool}\` tool`;
const LIMIT_PATTERN = (pattern: string): string =>
  `cannot match the pattern \`${pattern}\` with word-prefix, glob or domain rules`;

/** The canonical rule, or the limitation clause saying why the guard cannot hold it. */
function mapPermission(entry: PermissionEntry): PermissionEntry | string {
  const { pattern } = entry;
  if (parseMcpTool(entry.tool)) return pattern === "*" ? entry : LIMIT_PATTERN(pattern);
  const tool = Object.hasOwn(PERMISSION_TOOLS, entry.tool.toLowerCase()) ? PERMISSION_TOOLS[entry.tool.toLowerCase()] : undefined;
  if (!tool) return LIMIT_TOOL(entry.tool);
  const rule = { ...entry, tool };
  if (tool === "Bash") {
    const stripped = pattern.replace(/[: ]\*$/, "");
    return pattern === "*" || (stripped.trim() !== "" && !/[*?[\]{}]/.test(stripped)) ? rule : LIMIT_PATTERN(pattern);
  }
  if (tool === "WebFetch") return pattern === "*" || /^domain:[^\s/]+$/.test(pattern) ? rule : LIMIT_PATTERN(pattern);
  return pattern === "" ? LIMIT_PATTERN(pattern) : rule;
}

// --- Export ---

const hookItem = (name: string, status: "exact" | "lossy", reasons: string[]): FidelityItem => ({
  phase: "export",
  kind: "hook",
  name,
  status,
  reason: [...reasons, REASON_NODE].join("; "),
});

const nodeCommand = (file: string): string => `node ${HOOKS_DIR}/${file}`;

export function exportAntigravityHooks(
  rootDir: string,
  config: HarnessConfig,
  ctx: WriteContext,
): { files: string[]; items: FidelityItem[] } {
  const files: string[] = [];
  const items: FidelityItem[] = [];
  const live: FidelityItem[] = [];
  const named: Record<string, Record<string, unknown>> = {};
  const hooksDir = path.join(rootDir, AGENTS_DIR, HOOKS_DIR);
  const used = new Set([FORMAT_NAME, PERMISSIONS_NAME]);
  let unnamed = 0;

  const allocate = (hook: Hook): string => {
    const stem = hookCommandBasename(hook.command);
    unnamed += stem ? 0 : 1;
    const base = `${NAME_PREFIX}${stem ?? `${GUARD_FALLBACK}-${unnamed}`}`;
    let name = base;
    for (let suffix = 2; used.has(name); suffix += 1) name = `${base}-${suffix}`;
    used.add(name);
    return name;
  };
  const writeWrapper = (file: string, source: string): boolean => {
    const wrapper = path.join(hooksDir, file);
    const ok = writeIfNotDry(wrapper, source, ctx);
    if (ok) files.push(wrapper);
    return ok;
  };
  const handler = (file: string, timeout?: number, suffix = ""): Record<string, unknown> => ({
    type: "command",
    command: `${nodeCommand(file)}${suffix}`,
    ...(timeout !== undefined && { timeout }),
  });

  for (const hook of config.hooks) {
    const spec = eventSpec(hook.event);
    if (!spec) {
      items.push(
        hook.event === "PreCompact" && hook.failClosed
          ? { phase: "export", kind: "hook", name: hook.event, status: "blocked", reason: `${TARGET} has no PreCompact event; this guardrail was not written` }
          : hookStatus(hook, TARGET, `has no ${hook.event} event`),
      );
      continue;
    }
    if (hook.dialect && hook.dialect !== "claude") {
      items.push(hookStatus(hook, TARGET, `does not accept hooks of dialect "${hook.dialect}"`));
      continue;
    }
    const mapped = spec.fixedMatcher ? { matcher: spec.fixedMatcher, reasons: [] } : spec.shape === "matcher" ? mapMatcher(hook.matcher) : undefined;
    if (mapped && "blocked" in mapped) {
      items.push(hookStatus(hook, TARGET, `has no verified tool for \`${mapped.blocked}\``));
      continue;
    }
    const lossy = spec.status === "lossy" || (mapped?.reasons.length ?? 0) > 0;
    const reasons = [...(spec.reason ? [spec.reason] : []), ...(mapped?.reasons ?? []), ...(lossy ? [REASON_AUTH] : [])];
    const name = allocate(hook);
    const file = `${name}${WRAPPER_EXT}`;
    if (!writeWrapper(file, hookWrapperSource(hook, spec.agy))) {
      items.push({ phase: "export", kind: "hook", name: hook.event, status: "blocked", reason: REASON_WRAPPER_REFUSED });
      continue;
    }
    const entry = handler(file, hook.timeout);
    named[name] = { [spec.agy]: mapped ? [{ matcher: mapped.matcher, hooks: [entry] }] : [entry] };
    const item = hookItem(hook.event, lossy ? "lossy" : "exact", reasons);
    items.push(item);
    live.push(item);
  }

  const rules: PermissionEntry[] = [];
  const ruleItems: FidelityItem[] = [];
  for (const permission of config.permissions) {
    const rule = mapPermission(permission);
    if (typeof rule === "string") {
      items.push(permissionStatus(permission, NO_PERMISSIONS, TARGET, rule));
      continue;
    }
    rules.push(rule);
    ruleItems.push({
      phase: "export",
      kind: "permission",
      name: `${permission.tool}(${permission.pattern})`,
      status: "lossy",
      reason: `${REASON_PERMISSION}; ${REASON_NODE}`,
    });
  }
  if (rules.length > 0) {
    const file = `${PERMISSIONS_NAME}${WRAPPER_EXT}`;
    if (writeWrapper(file, guardWrapperSource(rules))) {
      named[PERMISSIONS_NAME] = { [AGY_PRE]: [{ matcher: ANY_MATCHER, hooks: [handler(file)] }] };
      items.push(...ruleItems);
      live.push(...ruleItems);
    } else {
      items.push(...ruleItems.map((item): FidelityItem => ({ ...item, status: "blocked", reason: REASON_WRAPPER_REFUSED })));
    }
  }

  const formatters = writableFormatters(config);
  items.push(...config.formatters.filter((f) => !formatters.includes(f)).map(formatterItem));
  let formatItems: FidelityItem[] = [];
  if (formatters.length > 0) {
    const runnerOk = writeWrapper(FORMAT_RUNNER_MARKER, formatRunnerSource(FORMAT_FILE_EXPR));
    formatItems = formatters.map((fmt): FidelityItem =>
      runnerOk
        ? { ...formatterItem(fmt), status: "lossy", reason: `${REASON_FORMAT_NAMES}; ${REASON_NODE}` }
        : { ...formatterItem(fmt), status: "blocked", reason: REASON_WRAPPER_REFUSED },
    );
    if (runnerOk) {
      named[FORMAT_NAME] = {
        [AGY_POST]: [{ matcher: FORMAT_MATCHER, hooks: formatters.map((fmt) => handler(FORMAT_RUNNER_MARKER, undefined, ` "${fmt.glob}" ${fmt.command}`)) }],
      };
      live.push(...formatItems);
    }
    items.push(...formatItems);
  }

  if (Object.keys(named).length === 0) return { files, items };
  const hooksFile = path.join(rootDir, AGENTS_DIR, HOOKS_FILE);
  if (writeIfNotDry(hooksFile, `${JSON.stringify(named, null, 2)}\n`, ctx)) {
    files.push(hooksFile);
  } else {
    for (const item of live) {
      item.status = "blocked";
      item.reason = REASON_HOOKS_REFUSED;
    }
  }
  return { files, items };
}

// --- Import ---

function generatedWrapperMetadata(filePath: string, constant: string): unknown {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return undefined;
  const firstLine = fs.readFileSync(filePath, "utf-8").split(/\r?\n/, 1)[0];
  const prefix = `const ${constant} = `;
  if (!firstLine.startsWith(prefix) || !firstLine.endsWith(";")) return undefined;
  try {
    return JSON.parse(firstLine.slice(prefix.length, -1));
  } catch {
    return undefined;
  }
}

function wrapperPath(cmd: string, agentsDir: string): string | undefined {
  const match = /^node\s+(?:"([^"]+)"|(\S+))$/.exec(cmd.trim());
  if (!match) return undefined;
  const file = match[1] ?? match[2];
  return path.isAbsolute(file) ? file : path.join(agentsDir, file);
}

function toHook(metadata: unknown): Hook | undefined {
  if (!isRecord(metadata) || typeof metadata.command !== "string" || metadata.command === "") return undefined;
  if (typeof metadata.sourceEvent !== "string" || !eventSpec(metadata.sourceEvent)) return undefined;
  const { args, matcher, timeout, failClosed } = metadata;
  return {
    event: metadata.sourceEvent,
    command: metadata.command,
    ...(typeof matcher === "string" && { matcher }),
    ...(Array.isArray(args) && args.every((arg) => typeof arg === "string") && { args: args as string[] }),
    ...(typeof timeout === "number" && { timeout }),
    ...(typeof failClosed === "boolean" && { failClosed }),
  };
}

function toPermissions(metadata: unknown): PermissionEntry[] | undefined {
  if (!Array.isArray(metadata)) return undefined;
  const rules = metadata.filter(
    (r): r is PermissionEntry =>
      isRecord(r) && typeof r.tool === "string" && typeof r.pattern === "string" && ["allow", "ask", "deny"].includes(String(r.action)),
  );
  return rules.length === metadata.length ? rules : undefined;
}

const handlersOf = (groups: unknown): Array<Record<string, unknown>> =>
  (Array.isArray(groups) ? groups : []).flatMap((group: unknown) =>
    isRecord(group) && Array.isArray(group.hooks) ? group.hooks : [group],
  ).filter(isRecord);

export function importAntigravityHooks(rootDir: string): {
  hooks: Hook[];
  formatters: Formatter[];
  permissions: PermissionEntry[];
  items: FidelityItem[];
} {
  const agentsDir = path.join(rootDir, AGENTS_DIR);
  const json = readJsonAs(path.join(agentsDir, HOOKS_FILE), isRecord);
  const hooks: Hook[] = [];
  const formatters: Formatter[] = [];
  const permissions: PermissionEntry[] = [];
  const items: FidelityItem[] = [];
  const seen = new Set<string>();
  for (const events of Object.values(json ?? {})) {
    if (!isRecord(events)) continue;
    for (const [event, groups] of Object.entries(events)) {
      for (const entry of handlersOf(groups)) {
        if (typeof entry.command !== "string") continue;
        const runner = entry.command.includes(FORMAT_RUNNER_MARKER) ? parseRunnerCommand(entry.command) : undefined;
        const file = runner ? undefined : wrapperPath(entry.command, agentsDir);
        const hook = file ? toHook(generatedWrapperMetadata(file, HOOK_CONSTANT)) : undefined;
        const guard = file ? toPermissions(generatedWrapperMetadata(file, PERMISSIONS_CONSTANT)) : undefined;
        const key = JSON.stringify(runner ?? hook ?? file);
        if (!runner && !hook && !guard) {
          items.push({ phase: "import", kind: "hook", name: event, status: "dropped", reason: REASON_FOREIGN });
        } else if (!seen.has(key)) {
          seen.add(key);
          if (runner) formatters.push(runner);
          if (hook) hooks.push(hook);
          if (guard) permissions.push(...guard);
        }
      }
    }
  }
  return { hooks, formatters, permissions, items };
}
