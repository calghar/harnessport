import * as fs from "node:fs";
import * as path from "node:path";
import type { FidelityItem, PermissionAction, PermissionEntry } from "../schema.js";
import {
  permissionStatus,
  readJsonAs,
  writeMergedJsonObject,
  type WriteContext,
} from "../utils.js";
import { NO_PERMISSIONS } from "./types.js";

export interface DevinExportPart {
  files: string[];
  items: FidelityItem[];
}

export interface DevinPermissionExportOptions {
  exportedMcpServers?: boolean;
}

type JsonObject = Record<string, unknown>;

interface SourcePermission {
  entry: PermissionEntry;
  filePath: string;
}

interface RenderedPermission {
  action: PermissionAction;
  form: string;
}

const DEVIN_DIR = ".devin";
const COGNITION_DIR = ".cognition";
const CONFIG_FILE = "config.json";
const LOCAL_CONFIG_FILE = "config.local.json";
const ACTIONS = ["allow", "ask", "deny"] as const satisfies readonly PermissionAction[];
const ACTION_STRICTNESS: Record<PermissionAction, number> = { allow: 0, ask: 1, deny: 2 };
const BARE_TOOLS: Readonly<Record<string, string>> = {
  exec: "Bash",
  read: "Read",
  edit: "Edit",
  grep: "Grep",
  glob: "Glob",
};
const SCOPED_FORM = /^([A-Za-z]+)\((.*)\)$/;
const MCP_TOOL = /^mcp__(?:\*|.+?__.+)$/;
// Canonical built-in names match case-insensitively because exporters like OpenCode emit lowercase; mcp__ names never fold.
const CANONICAL_BUILTIN_TOOLS: Readonly<Record<string, string>> = {
  bash: "Bash",
  read: "Read",
  write: "Write",
  edit: "Edit",
  grep: "Grep",
  glob: "Glob",
  webfetch: "WebFetch",
};
const BASH_PREFIX = /^(.+):\*$/;
const COMMAND_TOKEN_UNSAFE = /[*?[\]{}$`"'\\|&;<>()~=]/;
const DROP_REASON = "the Devin permission entry has no documented canonical mapping";
const UNMAPPABLE_LIMITATION = "has no documented permission form for this tool or pattern";
const CONFIG_WRITE_REFUSED = "the Devin config file could not be written, so this permission was not written";

const isRecord = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function permissionName(entry: PermissionEntry): string {
  return `${entry.tool}(${entry.pattern})`;
}

function fidelityItem(
  phase: FidelityItem["phase"],
  name: string,
  status: FidelityItem["status"],
  reason?: string,
): FidelityItem {
  return { phase, kind: "permission", name, status, reason };
}

function exportItem(
  entry: PermissionEntry,
  status: FidelityItem["status"],
  reason?: string,
): FidelityItem {
  return fidelityItem("export", permissionName(entry), status, reason);
}

function directoryExists(dirPath: string): boolean {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function configPaths(rootDir: string): { project: string; local: string } {
  const base = directoryExists(path.join(rootDir, DEVIN_DIR)) ? DEVIN_DIR : COGNITION_DIR;
  return {
    project: path.join(rootDir, base, CONFIG_FILE),
    local: path.join(rootDir, base, LOCAL_CONFIG_FILE),
  };
}

function normalizeGlob(glob: string): string {
  return glob === "**" ? "*" : glob;
}

function parsePermissionToken(token: string, action: PermissionAction): PermissionEntry[] | undefined {
  const bareTool = BARE_TOOLS[token];
  if (bareTool !== undefined) return [{ tool: bareTool, pattern: "*", action }];
  if (MCP_TOOL.test(token)) return [{ tool: token, pattern: "*", action }];

  const match = SCOPED_FORM.exec(token);
  if (!match) return undefined;
  const [, tool, scope] = match;
  if (scope === "") return undefined;

  if (tool === "Exec") {
    return [{
      tool: "Bash",
      pattern: scope === "*" ? "*" : `${scope}:*`,
      action,
    }];
  }
  if (tool === "Read") {
    return [{ tool: "Read", pattern: normalizeGlob(scope), action }];
  }
  if (tool === "Write") {
    const pattern = normalizeGlob(scope);
    return [
      { tool: "Edit", pattern, action },
      { tool: "Write", pattern, action },
    ];
  }
  if (tool === "Fetch") {
    return [{ tool: "WebFetch", pattern: scope, action }];
  }
  return undefined;
}

function parseConfigPermissions(
  filePath: string,
): { rules: SourcePermission[]; items: FidelityItem[] } {
  const json = readJsonAs(filePath, isRecord);
  const rules: SourcePermission[] = [];
  const items: FidelityItem[] = [];
  const permissions = json?.permissions;
  if (!isRecord(permissions)) return { rules, items };

  for (const action of ACTIONS) {
    const tokens = permissions[action];
    if (!Array.isArray(tokens)) continue;
    for (const rawToken of tokens) {
      if (typeof rawToken !== "string") {
        items.push(fidelityItem(
          "import",
          `${filePath} non-string permission`,
          "dropped",
          DROP_REASON,
        ));
        continue;
      }
      const parsed = parsePermissionToken(rawToken, action);
      if (parsed === undefined) {
        items.push(fidelityItem("import", rawToken, "dropped", DROP_REASON));
        continue;
      }
      rules.push(...parsed.map((entry) => ({ entry, filePath })));
    }
  }
  return { rules, items };
}

function normalizedKey(entry: PermissionEntry): string {
  return JSON.stringify([entry.tool, entry.pattern]);
}

function shadowedItem(
  source: SourcePermission,
  winner: PermissionEntry,
  scope: string,
): FidelityItem {
  return fidelityItem(
    "import",
    permissionName(source.entry),
    "lossy",
    `shadowed by the ${winner.action} rule for the same normalized tool and pattern in ${scope}`,
  );
}

function resolveActionShadowing(
  rules: readonly SourcePermission[],
): { winners: SourcePermission[]; items: FidelityItem[] } {
  const groups = new Map<string, SourcePermission[]>();
  for (const rule of rules) {
    const key = normalizedKey(rule.entry);
    groups.set(key, [...(groups.get(key) ?? []), rule]);
  }

  const winners: SourcePermission[] = [];
  const items: FidelityItem[] = [];
  for (const group of groups.values()) {
    const winner = group.reduce((strictest, candidate) =>
      ACTION_STRICTNESS[candidate.entry.action] > ACTION_STRICTNESS[strictest.entry.action]
        ? candidate
        : strictest
    );
    winners.push(winner);
    for (const shadowed of group) {
      if (shadowed !== winner && shadowed.entry.action !== winner.entry.action) {
        items.push(shadowedItem(shadowed, winner.entry, shadowed.filePath));
      }
    }
  }
  return { winners, items };
}

function mergeProjectLevels(
  local: readonly SourcePermission[],
  project: readonly SourcePermission[],
): { permissions: PermissionEntry[]; items: FidelityItem[] } {
  const winners = [...local];
  const items: FidelityItem[] = [];
  const localByKey = new Map(local.map((rule) => [normalizedKey(rule.entry), rule]));

  for (const rule of project) {
    const localWinner = localByKey.get(normalizedKey(rule.entry));
    if (localWinner !== undefined) {
      items.push(fidelityItem(
        "import",
        permissionName(rule.entry),
        "lossy",
        `shadowed by the project-local ${localWinner.entry.action} rule for the same normalized tool and pattern`,
      ));
    } else {
      winners.push(rule);
    }
  }
  return { permissions: winners.map((rule) => rule.entry), items };
}

export function importDevinPermissions(
  rootDir: string,
): { permissions: PermissionEntry[]; items: FidelityItem[] } {
  const paths = configPaths(rootDir);
  const project = parseConfigPermissions(paths.project);
  const local = parseConfigPermissions(paths.local);
  const projectResolved = resolveActionShadowing(project.rules);
  const localResolved = resolveActionShadowing(local.rules);
  const merged = mergeProjectLevels(localResolved.winners, projectResolved.winners);
  return {
    permissions: merged.permissions,
    items: [
      ...local.items,
      ...project.items,
      ...localResolved.items,
      ...projectResolved.items,
      ...merged.items,
    ],
  };
}

function canonicalBuiltinTool(tool: string): string {
  return CANONICAL_BUILTIN_TOOLS[tool.toLowerCase()] ?? tool;
}

function unmappableItem(entry: PermissionEntry): FidelityItem {
  return permissionStatus(entry, NO_PERMISSIONS, "Devin CLI", UNMAPPABLE_LIMITATION);
}

function firstCommandToken(pattern: string): string | undefined {
  const token = pattern.trimStart().split(/\s/, 1)[0];
  return token !== "" && !COMMAND_TOKEN_UNSAFE.test(token) ? token : undefined;
}

function renderBash(entry: PermissionEntry): { rendered?: RenderedPermission; item: FidelityItem } {
  if (entry.pattern === "*") {
    return {
      rendered: { action: entry.action, form: "exec" },
      item: exportItem(entry, "exact"),
    };
  }

  const prefix = BASH_PREFIX.exec(entry.pattern)?.[1];
  if (prefix !== undefined) {
    return {
      rendered: { action: entry.action, form: `Exec(${prefix})` },
      item: exportItem(entry, "exact"),
    };
  }

  if (entry.action === "allow") {
    return {
      item: exportItem(
        entry,
        "dropped",
        "Devin command permissions are prefix-based, so writing this patterned allow would grant more than the source rule",
      ),
    };
  }

  const token = firstCommandToken(entry.pattern);
  if (token === undefined) {
    return {
      item: exportItem(
        entry,
        "blocked",
        "no command token can be identified for a safe Devin Exec broadening; refusing to weaken this rule",
      ),
    };
  }
  return {
    rendered: { action: entry.action, form: `Exec(${token})` },
    item: exportItem(
      entry,
      "lossy",
      `broadened to Exec(${token}), which covers every ${token} command rather than only the source pattern`,
    ),
  };
}

function renderWriteOrEdit(entry: PermissionEntry): { rendered?: RenderedPermission; item: FidelityItem } {
  const tool = canonicalBuiltinTool(entry.tool);
  if (tool === "Edit" && entry.pattern === "*") {
    return {
      rendered: { action: entry.action, form: "edit" },
      item: exportItem(entry, "exact"),
    };
  }
  if (entry.pattern === "") return { item: unmappableItem(entry) };

  const normalizedForm = entry.pattern === "*" ? "**" : entry.pattern;
  if (entry.action === "allow") {
    const other = tool === "Edit" ? "write" : "edit";
    return {
      item: exportItem(
        entry,
        "dropped",
        `Devin Write scopes also grant ${other} access, so this singleton allow was not written`,
      ),
    };
  }

  const other = tool === "Edit" ? "write" : "edit";
  return {
    rendered: { action: entry.action, form: `Write(${normalizedForm})` },
    item: exportItem(
      entry,
      "lossy",
      `Devin Write scopes also cover ${other} operations, so this rule is broader than the source`,
    ),
  };
}

function renderSingleton(entry: PermissionEntry): { rendered?: RenderedPermission; item: FidelityItem } {
  const tool = canonicalBuiltinTool(entry.tool);
  if (tool === "Bash") return renderBash(entry);
  if (tool === "Edit" || tool === "Write") return renderWriteOrEdit(entry);

  if (tool === "Read" && entry.pattern !== "") {
    const form = entry.pattern === "*" ? "read" : `Read(${entry.pattern})`;
    return {
      rendered: { action: entry.action, form },
      item: exportItem(entry, "exact"),
    };
  }

  if (tool === "WebFetch") {
    const exact =
      entry.pattern === "*" ||
      entry.pattern.startsWith("domain:") ||
      entry.pattern.startsWith("http://") ||
      entry.pattern.startsWith("https://");
    if (exact) {
      return {
        rendered: { action: entry.action, form: `Fetch(${entry.pattern})` },
        item: exportItem(entry, "exact"),
      };
    }
  }

  if ((tool === "Grep" || tool === "Glob") && entry.pattern === "*") {
    return {
      rendered: { action: entry.action, form: tool.toLowerCase() },
      item: exportItem(entry, "exact"),
    };
  }

  if (MCP_TOOL.test(entry.tool) && entry.pattern === "*") {
    return {
      rendered: { action: entry.action, form: entry.tool },
      item: exportItem(entry, "exact"),
    };
  }

  return { item: unmappableItem(entry) };
}

interface WritePairGroup {
  edits: number[];
  writes: number[];
}

function writePairAssignments(permissions: readonly PermissionEntry[]): Map<number, boolean> {
  const groups = new Map<string, WritePairGroup>();
  permissions.forEach((entry, index) => {
    const tool = canonicalBuiltinTool(entry.tool);
    if ((tool !== "Edit" && tool !== "Write") || entry.pattern === "") return;
    const key = JSON.stringify([entry.action, entry.pattern]);
    const group = groups.get(key) ?? { edits: [], writes: [] };
    if (tool === "Edit") group.edits.push(index);
    else group.writes.push(index);
    groups.set(key, group);
  });

  const assignments = new Map<number, boolean>();
  for (const group of groups.values()) {
    if (group.edits.length === 0 || group.writes.length === 0) continue;
    const emitter = Math.min(group.edits[0] ?? 0, group.writes[0] ?? 0);
    for (const index of [...group.edits, ...group.writes]) {
      assignments.set(index, index === emitter);
    }
  }
  return assignments;
}

function renderPermissions(
  permissions: readonly PermissionEntry[],
): { rendered: RenderedPermission[]; items: FidelityItem[] } {
  const pairs = writePairAssignments(permissions);
  const rendered: RenderedPermission[] = [];
  const items: FidelityItem[] = [];

  permissions.forEach((entry, index) => {
    const paired = pairs.get(index);
    if (paired !== undefined) {
      if (paired) {
        const pattern = entry.pattern === "*" ? "**" : entry.pattern;
        rendered.push({ action: entry.action, form: `Write(${pattern})` });
      }
      items.push(exportItem(entry, "exact"));
      return;
    }

    const result = renderSingleton(entry);
    if (result.rendered !== undefined) rendered.push(result.rendered);
    items.push(result.item);
  });
  return { rendered, items };
}

function permissionsObject(rendered: readonly RenderedPermission[]): JsonObject {
  const result: JsonObject = {};
  for (const action of ACTIONS) {
    const forms: string[] = [];
    for (const entry of rendered) {
      if (entry.action === action && !forms.includes(entry.form)) forms.push(entry.form);
    }
    if (forms.length > 0) result[action] = forms;
  }
  return result;
}

function readJsonObjectSilent(filePath: string): JsonObject | undefined {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function legacyMcpCoexistenceItem(): FidelityItem {
  return {
    phase: "export",
    kind: "mcp",
    name: "mcpServers",
    status: "lossy",
    reason: "the legacy mcpServers key coexists with exported MCP servers; Devin startup migration can replace a same-named exported server",
  };
}

function blockUnwrittenItems(items: readonly FidelityItem[]): FidelityItem[] {
  return items.map((item) =>
    item.kind === "permission" && (item.status === "exact" || item.status === "lossy")
      ? { ...item, status: "blocked", reason: CONFIG_WRITE_REFUSED }
      : item
  );
}

export function exportDevinPermissions(
  rootDir: string,
  permissions: PermissionEntry[],
  ctx: WriteContext,
  options: DevinPermissionExportOptions = {},
): DevinExportPart {
  const rendered = renderPermissions(permissions);
  if (rendered.rendered.length === 0) return { files: [], items: rendered.items };

  const filePath = path.join(rootDir, DEVIN_DIR, CONFIG_FILE);
  const owned = { permissions: permissionsObject(rendered.rendered) };
  const written = writeMergedJsonObject(filePath, owned, ctx, "permission");
  const files = written ? [filePath] : [];
  const items = written ? [...rendered.items] : blockUnwrittenItems(rendered.items);

  const existing = readJsonObjectSilent(filePath);
  if (written && existing?.mcpServers !== undefined && options.exportedMcpServers === true) {
    items.push(legacyMcpCoexistenceItem());
  }
  return { files, items };
}
