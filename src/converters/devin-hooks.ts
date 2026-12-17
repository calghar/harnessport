import * as fs from "node:fs";
import * as path from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  FORMAT_RUNNER_MARKER,
  formatRunnerSource,
  formatterItem,
  parseRunnerCommand,
  writableFormatters,
} from "./formatter-runner.js";
import type { FidelityItem, Formatter, HarnessConfig, Hook } from "../schema.js";
import type { WriteContext } from "../utils.js";
import { hookStatus, readJsonAs, slugify, writeIfNotDry, writeMergedJsonObject } from "../utils.js";

export type DevinProviderEnabled = (provider: string) => boolean;

export interface DevinExportPart {
  files: string[];
  items: FidelityItem[];
}

const TARGET = "Devin CLI";
const DEVIN_DIR = ".devin";
const HOOKS_FILE = "hooks.v1.json";
const HOOKS_DIR = "hooks";
const HOOKS_REL = `${DEVIN_DIR}/${HOOKS_DIR}`;
const WRAPPER_EXT = ".mjs";
const NAME_PREFIX = "harnessport-";
const FORMAT_STEM = FORMAT_RUNNER_MARKER.slice(0, -WRAPPER_EXT.length);
const FORMAT_MATCHER = "edit|write|apply_patch";
const ANY_MATCHER = "*";
const HOOK_CONSTANT = "HOOK";
const MCP_MARKER = "mcp__";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Canonical Claude tool to every Devin tool that can carry the same call.
const TOOL_TRANSLATIONS: Record<string, readonly string[]> = {
  Bash: ["exec"],
  Read: ["read"],
  Write: ["write", "apply_patch"],
  Edit: ["edit", "apply_patch"],
  MultiEdit: ["edit", "apply_patch"],
  Grep: ["grep"],
  Glob: ["glob"],
  WebFetch: ["webfetch"],
  WebSearch: ["web_search"],
  NotebookRead: ["notebook_read"],
  NotebookEdit: ["notebook_edit"],
};
const DEVIN_TOOL_ORDER = [
  "exec",
  "read",
  "write",
  "edit",
  "apply_patch",
  "grep",
  "glob",
  "webfetch",
  "web_search",
  "notebook_read",
  "notebook_edit",
];
const PATCH_TOOLS = new Set(["Write", "Edit", "MultiEdit"]);

type EventSpec = {
  tool: boolean;
  reason?: string;
};

const FORCE_ASK_LOSS = "Devin has no force-ask hook decision";
const CLAUDE_EVENTS: Record<string, EventSpec> = {
  PreToolUse: { tool: true, reason: FORCE_ASK_LOSS },
  PostToolUse: { tool: true, reason: "Devin's tool_response shape is not Claude's tool response shape" },
  PermissionRequest: { tool: true, reason: FORCE_ASK_LOSS },
  UserPromptSubmit: { tool: false },
  Stop: { tool: false },
  PreCompact: { tool: false, reason: "Devin supplies context-size fields rather than Claude's compaction fields" },
  SessionStart: { tool: false },
  SessionEnd: { tool: false },
};
const DEVIN_EVENTS: Record<string, EventSpec> = {
  ...CLAUDE_EVENTS,
  PostCompaction: { tool: false },
  SessionTitle: { tool: false },
};

type MatcherMap = {
  matcher?: string;
  unsupported?: string;
  patch: boolean;
};

function mapMatcher(matcher: string | undefined): MatcherMap {
  if (matcher === undefined || matcher === "" || matcher === ANY_MATCHER) return { patch: false };
  const canonical = new Set<string>();
  const mcpBranches: string[] = [];
  let unsupported: string | undefined;
  let wholeRegexMcp = false;

  for (const branch of matcher.split("|")) {
    if (branch.includes(MCP_MARKER)) {
      mcpBranches.push(branch);
      continue;
    }
    if (Object.hasOwn(TOOL_TRANSLATIONS, branch)) {
      canonical.add(branch);
      continue;
    }
    let regex: RegExp;
    try {
      regex = new RegExp(branch);
    } catch {
      unsupported = branch;
      break;
    }
    const matches = Object.keys(TOOL_TRANSLATIONS).filter((tool) => regex.test(tool));
    if (matches.length === 0) {
      unsupported = branch;
      break;
    }
    for (const tool of matches) canonical.add(tool);
  }

  if (unsupported !== undefined && /[()^$[\]{}?+]/.test(matcher)) {
    try {
      const whole = new RegExp(matcher);
      const matches = Object.keys(TOOL_TRANSLATIONS).filter((tool) => whole.test(tool));
      if (matches.length > 0) {
        unsupported = undefined;
        wholeRegexMcp = matcher.includes(MCP_MARKER);
        for (const tool of matches) canonical.add(tool);
      }
    } catch {
      // Keep the branch error.
    }
  }
  if (unsupported !== undefined) return { unsupported, patch: false };

  const devinNames = new Set<string>();
  for (const tool of canonical) {
    for (const name of TOOL_TRANSLATIONS[tool]) devinNames.add(name);
  }
  const ordered = DEVIN_TOOL_ORDER.filter((name) => devinNames.has(name));
  const regexMeta = /[.*+?^${}()|[\]\\]/;
  const exactMcp: string[] = [];
  const regexMcp: string[] = [];
  for (const branch of wholeRegexMcp ? [matcher] : mcpBranches) {
    if (regexMeta.test(branch)) regexMcp.push(branch);
    else exactMcp.push(branch);
  }
  const exactNames = [...ordered, ...exactMcp];
  const exactGroup = exactNames.length > 0 ? `^(?:${exactNames.join("|")})$` : undefined;
  const parts = [...(exactGroup ? [exactGroup] : []), ...regexMcp];
  if (parts.length === 0) return { unsupported: matcher, patch: false };
  return {
    matcher: parts.join("|"),
    patch: [...canonical].some((tool) => PATCH_TOOLS.has(tool)),
  };
}

// --- Generated wrapper source ---

const WRAPPER_COMMON = String.raw`
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
const out = (o) => { process.stdout.write(JSON.stringify(o)); };
const warn = (m) => { process.stderr.write("harnessport: " + m + "\n"); };
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const projectDir = () => process.env.DEVIN_PROJECT_DIR || process.cwd();
function readPayload() {
  try { const d = JSON.parse(readFileSync(0, "utf-8")); if (isObject(d)) return d; } catch (e) { /* reported below */ }
  warn("stdin is not a JSON object");
}
function runSource(input) {
  const cwd = projectDir();
  const opts = {
    input: typeof input === "string" ? input : JSON.stringify(input),
    encoding: "utf-8",
    cwd,
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd },
  };
  if (typeof HOOK.timeout === "number") opts.timeout = HOOK.timeout * 1000;
  return HOOK.args && HOOK.args.length > 0
    ? spawnSync(HOOK.command, HOOK.args, opts)
    : spawnSync(HOOK.command, { ...opts, shell: true });
}
function failed(r) {
  const stderr = r && typeof r.stderr === "string" ? r.stderr.trim() : "";
  const why = !r ? "command did not start"
    : r.error ? r.error.message
    : r.status === null ? "terminated by " + r.signal
    : "exited " + r.status + (stderr === "" ? "" : " " + stderr);
  if (HOOK.failClosed) out({ decision: "block", reason: "command failed: " + why });
  else warn(why);
}
function parseStdout(r) {
  const text = (r.stdout || "").trim();
  if (text === "") return {};
  try { const p = JSON.parse(text); if (isObject(p)) return p; } catch (e) { /* warned below */ }
  warn(text);
  return {};
}
`;

const CLAUDE_WRAPPER_BODY = `
const TOOL_EVENTS = ["PreToolUse", "PostToolUse", "PermissionRequest"];
const PASS_FIELDS = ["tool_response", "prompt", "stop_hook_active", "source", "reason"];
const hit = (name) => {
  if (!HOOK.matcher || HOOK.matcher === "*" || HOOK.matcher === "") return true;
  try { return new RegExp(HOOK.matcher).test(name); } catch (e) { return HOOK.matcher.split("|").includes(name); }
};
const matcherHit = (canonical, devinTool) =>
  hit(canonical) ||
  (canonical === "Edit" && hit("MultiEdit")) ||
  (devinTool === "apply_patch" && (hit("Write") || hit("Edit") || hit("MultiEdit")));
function specificOutput(target, hso) {
  const specific = { hookEventName: HOOK.sourceEvent };
  if (hso.additionalContext !== undefined) specific.additionalContext = hso.additionalContext;
  if (isObject(hso.updatedInput)) specific.updatedInput = hso.updatedInput;
  if (Object.keys(specific).length > 1) target.hookSpecificOutput = specific;
}
function main() {
  const d = readPayload();
  if (!d) return;
  const ev = HOOK.sourceEvent;
  const isToolEvent = TOOL_EVENTS.includes(ev);
  if (isToolEvent && typeof d.tool_name !== "string") return;
  const cwd = projectDir();
  const input = { hook_event_name: ev, session_id: d.session_id, cwd };
  if (typeof d.tool_name === "string") {
    const canonical = MAPS[d.tool_name] ?? d.tool_name;
    if (isToolEvent && !matcherHit(canonical, d.tool_name)) return;
    input.tool_name = canonical;
    input.tool_input = isObject(d.tool_input) ? d.tool_input : {};
  }
  for (const key of PASS_FIELDS) if (d[key] !== undefined) input[key] = d[key];
  let r;
  try { r = runSource(input); } catch (e) { r = { error: e, status: null, stdout: "", stderr: "" }; }
  if (!r || r.error || r.status === null || (r.status !== 0 && r.status !== 2)) return failed(r);
  const o = parseStdout(r);
  const hso = isObject(o.hookSpecificOutput) ? o.hookSpecificOutput : {};
  const decision = hso.permissionDecision ?? o.permissionDecision ?? o.decision;
  const reason = hso.permissionDecisionReason ?? o.permissionDecisionReason ?? o.reason;
  const stderr = (r.stderr || "").trim();
  if (r.status === 2 || decision === "deny" || decision === "block") {
    return out({ decision: "block", reason: reason ?? (stderr || "blocked by hook") });
  }
  if (decision === "ask") return;
  if (stderr !== "") warn(stderr);
  const output = {};
  if (decision === "allow" || decision === "approve") {
    output.decision = "approve";
    if (reason !== undefined) output.reason = reason;
  }
  specificOutput(output, hso);
  if (Object.keys(output).length > 0) out(output);
}
try { main(); } catch (e) { warn(e && e.message ? e.message : String(e)); }
`;

const PASSTHROUGH_WRAPPER_BODY = `
const TOOL_EVENTS = ["PreToolUse", "PostToolUse", "PermissionRequest"];
const matcherHit = (name) => {
  if (!HOOK.matcher || HOOK.matcher === "*" || HOOK.matcher === "") return true;
  try { return new RegExp(HOOK.matcher).test(name); } catch (e) { return HOOK.matcher.split("|").includes(name); }
};
function specificOutput(target, hso) {
  const specific = { hookEventName: HOOK.sourceEvent };
  if (hso.additionalContext !== undefined) specific.additionalContext = hso.additionalContext;
  if (isObject(hso.updatedInput)) specific.updatedInput = hso.updatedInput;
  if (hso.sessionTitle !== undefined) specific.sessionTitle = hso.sessionTitle;
  if (Object.keys(specific).length > 1) target.hookSpecificOutput = specific;
}
function main() {
  const raw = readFileSync(0, "utf-8");
  let d;
  try { d = JSON.parse(raw); } catch (e) { return warn("stdin is not a JSON object"); }
  if (!isObject(d)) return warn("stdin is not a JSON object");
  const ev = HOOK.sourceEvent;
  if (TOOL_EVENTS.includes(ev)) {
    if (typeof d.tool_name !== "string" || !matcherHit(d.tool_name)) return;
  }
  let r;
  try { r = runSource(raw); } catch (e) { r = { error: e, status: null, stdout: "", stderr: "" }; }
  if (!r || r.error || r.status === null || (r.status !== 0 && r.status !== 2)) return failed(r);
  const o = parseStdout(r);
  const hso = isObject(o.hookSpecificOutput) ? o.hookSpecificOutput : {};
  const stderr = (r.stderr || "").trim();
  const reason = typeof o.reason === "string" ? o.reason : undefined;
  if (r.status === 2 || o.decision === "block") {
    return out({ decision: "block", reason: reason ?? (stderr || "blocked by hook") });
  }
  if (stderr !== "") warn(stderr);
  const output = {};
  if (o.decision === "approve") {
    output.decision = "approve";
    if (reason !== undefined) output.reason = reason;
  }
  specificOutput(output, hso);
  if (Object.keys(output).length > 0) out(output);
}
try { main(); } catch (e) { warn(e && e.message ? e.message : String(e)); }
`;

const REVERSE_TOOLS: Record<string, string> = {
  exec: "Bash",
  read: "Read",
  write: "Write",
  edit: "Edit",
  apply_patch: "Edit",
  grep: "Grep",
  glob: "Glob",
  webfetch: "WebFetch",
  web_search: "WebSearch",
  notebook_read: "NotebookRead",
  notebook_edit: "NotebookEdit",
};
const MAPS_LINE = `const MAPS = ${JSON.stringify(REVERSE_TOOLS)};`;

function wrapperMetadata(hook: Hook): Record<string, unknown> {
  return {
    command: hook.command,
    sourceEvent: hook.event,
    event: hook.event,
    dialect: hook.dialect ?? "claude",
    ...(hook.matcher !== undefined && { matcher: hook.matcher }),
    ...(hook.args !== undefined && { args: hook.args }),
    ...(hook.timeout !== undefined && { timeout: hook.timeout }),
    ...(hook.failClosed !== undefined && { failClosed: hook.failClosed }),
  };
}

const hookWrapperSource = (hook: Hook): string => {
  const body = (hook.dialect ?? "claude") === "devin" ? PASSTHROUGH_WRAPPER_BODY : CLAUDE_WRAPPER_BODY;
  const maps = (hook.dialect ?? "claude") === "devin" ? "" : `${MAPS_LINE}\n`;
  return `const ${HOOK_CONSTANT} = ${JSON.stringify(wrapperMetadata(hook))};\n${maps}${WRAPPER_COMMON}${body}`;
};

// --- Export ---

const shellWords = (command: string): string[] =>
  command.match(/"[^"]*"|'[^']*'|\S+/g)?.map((word) => word.replace(/^(['"])(.*)\1$/, "$2")) ?? [];

function hookCommandBasename(command: string, args: string[] | undefined): string | undefined {
  const words = shellWords(command);
  if (words.length === 0) return undefined;
  const interpreters = new Set(["bash", "sh", "python", "python3", "node", "bun"]);
  let script: string | undefined;
  if (interpreters.has(path.basename(words[0]))) {
    if (words.includes("-c") || words.includes("-e")) return undefined;
    script = words.slice(1).find((word) => !word.startsWith("-")) ??
      args?.find((word) => !word.startsWith("-"));
  } else if (words[0].includes("/") || path.extname(words[0]) !== "") {
    script = words[0];
  }
  if (!script) return undefined;
  const filename = path.basename(script);
  const stem = slugify(filename.slice(0, filename.length - path.extname(filename).length));
  return stem !== "" && stem !== "-" ? stem : undefined;
}

const hookItem = (hook: Hook, reasons: string[]): FidelityItem => ({
  phase: "export",
  kind: "hook",
  name: hook.event,
  status: reasons.length > 0 ? "lossy" : "exact",
  ...(reasons.length > 0 && { reason: reasons.join("; ") }),
});

const blockedItem = (event: string, reason: string): FidelityItem => ({
  phase: "export",
  kind: "hook",
  name: event,
  status: "blocked",
  reason,
});

function handlerFor(command: string, timeout?: number): Record<string, unknown> {
  return { type: "command", command, ...(timeout !== undefined && { timeout }) };
}

function groupFor(matcher: string | undefined, handlers: Array<Record<string, unknown>>): Record<string, unknown> {
  return { ...(matcher !== undefined && { matcher }), hooks: handlers };
}

function readExistingHookTable(filePath: string): Record<string, unknown> {
  if (!fs.existsSync(filePath)) return {};
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

const generatedCommand = (handler: unknown): boolean =>
  isRecord(handler) && typeof handler.command === "string" && handler.command.includes(`${HOOKS_REL}/${NAME_PREFIX}`);

function mergeGroups(existing: unknown, additions: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  const current = Array.isArray(existing) ? existing : [];
  const preserved: unknown[] = [];
  for (const group of current) {
    if (!isRecord(group) || !Array.isArray(group.hooks)) {
      preserved.push(group);
      continue;
    }
    const handlers = group.hooks.filter((handler) => !generatedCommand(handler));
    if (group.hooks.length === 0) preserved.push(group);
    else if (handlers.length > 0) preserved.push({ ...group, hooks: handlers });
  }
  const merged = preserved as Array<Record<string, unknown>>;
  for (const group of additions) {
    if (!merged.some((existingGroup) => isDeepStrictEqual(existingGroup, group))) merged.push(group);
  }
  return merged;
}

const wrapperCommand = (file: string): string => `node ${HOOKS_REL}/${file}`;

export function exportDevinHooks(
  rootDir: string,
  hooks: Hook[],
  formatters: Formatter[],
  ctx: WriteContext,
): DevinExportPart {
  const files: string[] = [];
  const items: FidelityItem[] = [];
  const live: FidelityItem[] = [];
  const additions = new Map<string, Array<Record<string, unknown>>>();
  const hooksDir = path.join(rootDir, DEVIN_DIR, HOOKS_DIR);
  const hooksFile = path.join(rootDir, DEVIN_DIR, HOOKS_FILE);
  const existing = readExistingHookTable(hooksFile);
  const used = new Set([FORMAT_STEM]);
  let unnamed = 0;

  const conflicted = (event: string): boolean => existing[event] !== undefined && !Array.isArray(existing[event]);
  const addGroup = (event: string, group: Record<string, unknown>): void => {
    const groups = additions.get(event) ?? [];
    groups.push(group);
    additions.set(event, groups);
  };
  const allocate = (hook: Hook): string => {
    const stem = hookCommandBasename(hook.command, hook.args);
    unnamed += stem ? 0 : 1;
    const base = `${NAME_PREFIX}${stem ?? `hook-${unnamed}`}`;
    let name = base;
    for (let suffix = 2; used.has(name); suffix += 1) name = `${base}-${suffix}`;
    used.add(name);
    return name;
  };
  const writeWrapper = (file: string, source: string): boolean => {
    const wrapper = path.join(hooksDir, file);
    const replaceable = generatedWrapperMetadata(wrapper) !== undefined;
    const written = writeIfNotDry(wrapper, source, ctx, { allowExpectedOverwrite: replaceable });
    if (written) files.push(wrapper);
    return written;
  };

  for (const hook of hooks) {
    const dialect = hook.dialect ?? "claude";
    if (dialect === "copilot") {
      items.push(hookStatus(hook, TARGET, 'does not accept hooks of dialect "copilot"'));
      continue;
    }
    if (dialect !== "claude" && dialect !== "devin") {
      items.push(hookStatus(hook, TARGET, `does not accept hooks of dialect "${dialect}"`));
      continue;
    }
    const events = dialect === "devin" ? DEVIN_EVENTS : CLAUDE_EVENTS;
    const spec = Object.hasOwn(events, hook.event) ? events[hook.event] : undefined;
    if (!spec) {
      items.push(hookStatus(hook, TARGET, `has no ${hook.event} event`));
      continue;
    }
    if (conflicted(hook.event)) {
      items.push(blockedItem(hook.event, `the existing ${hook.event} value is not a hook list; refusing to merge generated entries`));
      continue;
    }

    const reasons = [...(spec.reason && dialect === "claude" ? [spec.reason] : [])];
    let entryMatcher: string | undefined;
    if (spec.tool && dialect === "claude") {
      const mapped = mapMatcher(hook.matcher);
      if (mapped.unsupported !== undefined) {
        items.push(hookStatus(hook, TARGET, `has no Devin tool translation for matcher token \`${mapped.unsupported}\``));
        continue;
      }
      entryMatcher = mapped.matcher;
      if (mapped.patch) {
        reasons.push("Devin's apply_patch tool does not preserve Claude's write/edit distinction");
      }
    } else if (hook.matcher !== undefined) {
      if (!spec.tool && dialect === "claude") reasons.push("Devin does not apply matchers to non-tool events");
      if (dialect === "devin") entryMatcher = hook.matcher;
    }

    const writeDirect = dialect === "devin" && hook.failClosed !== true && (hook.args?.length ?? 0) === 0;
    let command = hook.command;
    let timeout = hook.timeout;
    if (!writeDirect) {
      const name = allocate(hook);
      const file = `${name}${WRAPPER_EXT}`;
      if (!writeWrapper(file, hookWrapperSource(hook))) {
        items.push(blockedItem(hook.event, "a different wrapper file already exists at this path; this entry was not written"));
        continue;
      }
      command = wrapperCommand(file);
      if (hook.timeout !== undefined && hook.failClosed === true) timeout = hook.timeout + 1;
    }

    const handler = handlerFor(command, timeout);
    addGroup(hook.event, groupFor(entryMatcher, [handler]));
    const item = hookItem(hook, reasons);
    items.push(item);
    live.push(item);
  }

  const emptyConfig: HarnessConfig = {
    rules: [], agents: [], skills: [], commands: [], mcpServers: [], permissions: [], hooks: [], formatters, items: [],
  };
  const shellFree = writableFormatters(emptyConfig);
  const shellDropped = formatters.filter((formatter) => !shellFree.includes(formatter));
  items.push(...shellDropped.map(formatterItem));
  if (shellFree.length > 0) {
    if (conflicted("PostToolUse")) {
      for (const formatter of shellFree) {
        items.push({
          phase: "export",
          kind: "formatter",
          name: formatter.glob,
          status: "blocked",
          reason: "the existing PostToolUse value is not a hook list; refusing to merge generated entries",
        });
      }
    } else {
      const runnerWritten = writeWrapper(FORMAT_RUNNER_MARKER, formatRunnerSource("tool_input?.file_path"));
      const formatterItems = shellFree.map((formatter): FidelityItem => {
        const item = formatterItem(formatter);
        return runnerWritten
          ? item
          : { ...item, status: "blocked", reason: "a different formatter runner already exists at this path; this entry was not written" };
      });
      items.push(...formatterItems);
      if (runnerWritten) {
        const handlers = shellFree.map((formatter) =>
          handlerFor(`${wrapperCommand(FORMAT_RUNNER_MARKER)} "${formatter.glob}" ${formatter.command}`),
        );
        addGroup("PostToolUse", groupFor(FORMAT_MATCHER, handlers));
        live.push(...formatterItems);
      }
    }
  }

  if (additions.size === 0) return { files, items };
  const owned: Record<string, unknown> = {};
  for (const [event, groups] of additions) owned[event] = mergeGroups(existing[event], groups);
  if (writeMergedJsonObject(hooksFile, owned, ctx, "hook")) {
    files.push(hooksFile);
  } else {
    for (const item of live) {
      item.status = "blocked";
      item.reason = "existing hook JSON could not be merged safely; this entry was not written";
    }
  }
  return { files, items };
}

// --- Import ---

function generatedWrapperMetadata(filePath: string): unknown {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return undefined;
  const firstLine = fs.readFileSync(filePath, "utf-8").split(/\r?\n/, 1)[0];
  const prefix = `const ${HOOK_CONSTANT} = `;
  if (!firstLine.startsWith(prefix) || !firstLine.endsWith(";")) return undefined;
  try {
    return JSON.parse(firstLine.slice(prefix.length, -1));
  } catch {
    return undefined;
  }
}

function wrapperPath(command: string, rootDir: string): string | undefined {
  const match = /^node\s+(?:"([^"]+)"|(\S+))(?:\s|$)/.exec(command.trim());
  if (!match) return undefined;
  let file = match[1] ?? match[2];
  if (!file.includes(`${HOOKS_REL}/`)) return undefined;
  if (file.startsWith("$DEVIN_PROJECT_DIR/")) file = file.slice("$DEVIN_PROJECT_DIR/".length);
  if (file.startsWith("${DEVIN_PROJECT_DIR}/")) file = file.slice("${DEVIN_PROJECT_DIR}/".length);
  return path.isAbsolute(file) ? file : path.join(rootDir, file);
}

function metadataHook(metadata: unknown): Hook | undefined {
  if (!isRecord(metadata) || typeof metadata.command !== "string" || metadata.command === "") return undefined;
  const event = typeof metadata.sourceEvent === "string"
    ? metadata.sourceEvent
    : typeof metadata.event === "string"
      ? metadata.event
      : undefined;
  if (event === undefined || (!Object.hasOwn(DEVIN_EVENTS, event) && !Object.hasOwn(CLAUDE_EVENTS, event))) return undefined;
  const hook: Hook = { event, command: metadata.command };
  if (typeof metadata.matcher === "string") hook.matcher = metadata.matcher;
  if (Array.isArray(metadata.args) && metadata.args.every((arg) => typeof arg === "string")) hook.args = metadata.args as string[];
  if (typeof metadata.timeout === "number") hook.timeout = metadata.timeout;
  if (typeof metadata.failClosed === "boolean") hook.failClosed = metadata.failClosed;
  if (metadata.dialect === "devin") hook.dialect = "devin";
  return hook;
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function matcherFrom(value: unknown): string | undefined {
  if (typeof value === "string") return value === "" ? undefined : value;
  if (Array.isArray(value)) {
    const entries = value.filter((entry): entry is string => typeof entry === "string" && entry !== "");
    return entries.length > 0 ? entries.map(escapeRegExp).join("|") : undefined;
  }
  return undefined;
}

type HookTable = Record<string, unknown>;

function hookTable(filePath: string, nested: boolean): HookTable | undefined {
  const json = readJsonAs(filePath, isRecord);
  if (!json) return undefined;
  if (!nested) return json;
  return isRecord(json.hooks) ? json.hooks : undefined;
}

const promptDrop = (event: string, type: unknown): FidelityItem => ({
  phase: "import",
  kind: "hook",
  name: event,
  status: "dropped",
  reason: `hook type "${String(type)}" is not a command hook`,
});

function readEntries(
  table: HookTable,
  native: boolean,
  rootDir: string,
  output: { hooks: Hook[]; formatters: Formatter[]; items: FidelityItem[] },
  seenHooks: Set<string>,
  seenFormatters: Set<string>,
): void {
  for (const [event, rawGroups] of Object.entries(table)) {
    if (!Array.isArray(rawGroups)) continue;
    for (const rawGroup of rawGroups) {
      if (!isRecord(rawGroup) || !Array.isArray(rawGroup.hooks)) continue;
      const matcher = matcherFrom(rawGroup.matcher);
      for (const rawHandler of rawGroup.hooks) {
        if (!isRecord(rawHandler)) continue;
        const type = rawHandler.type ?? "command";
        if (type !== "command") {
          output.items.push(promptDrop(event, type));
          continue;
        }
        if (typeof rawHandler.command !== "string" || rawHandler.command === "") continue;
        const command = rawHandler.command;
        const runner = command.includes(FORMAT_RUNNER_MARKER) ? parseRunnerCommand(command) : undefined;
        if (runner) {
          const key = JSON.stringify(runner);
          if (!seenFormatters.has(key)) {
            seenFormatters.add(key);
            output.formatters.push(runner);
          }
          continue;
        }

        let hook: Hook | undefined;
        const file = wrapperPath(command, rootDir);
        if (file) hook = metadataHook(generatedWrapperMetadata(file));
        if (!hook) {
          hook = { event, command };
          if (matcher !== undefined) hook.matcher = matcher;
          if (typeof rawHandler.timeout === "number") hook.timeout = rawHandler.timeout;
          if (Array.isArray(rawHandler.args) && rawHandler.args.every((arg) => typeof arg === "string")) {
            hook.args = rawHandler.args as string[];
          }
          if (rawHandler.onFailure === "block") hook.failClosed = true;
          if (native) hook.dialect = "devin";
        }

        const key = JSON.stringify(hook);
        if (!seenHooks.has(key)) {
          seenHooks.add(key);
          output.hooks.push(hook);
        }
      }
    }
  }
}

export function importDevinHooks(
  rootDir: string,
  options: { providerEnabled?: DevinProviderEnabled } = {},
): { hooks: Hook[]; formatters: Formatter[]; items: FidelityItem[] } {
  const output: { hooks: Hook[]; formatters: Formatter[]; items: FidelityItem[] } = { hooks: [], formatters: [], items: [] };
  const seenHooks = new Set<string>();
  const seenFormatters = new Set<string>();
  const nativeSources: Array<[string, boolean]> = [
    [path.join(rootDir, DEVIN_DIR, HOOKS_FILE), false],
    [path.join(rootDir, DEVIN_DIR, "config.json"), true],
    [path.join(rootDir, DEVIN_DIR, "config.local.json"), true],
  ];
  for (const [filePath, nested] of nativeSources) {
    const table = hookTable(filePath, nested);
    if (table) readEntries(table, true, rootDir, output, seenHooks, seenFormatters);
  }

  const claudeEnabled = options.providerEnabled?.("claude") ?? true;
  if (claudeEnabled) {
    for (const fileName of ["settings.json", "settings.local.json"]) {
      const table = hookTable(path.join(rootDir, ".claude", fileName), true);
      if (table) readEntries(table, false, rootDir, output, seenHooks, seenFormatters);
    }
  }
  return output;
}
