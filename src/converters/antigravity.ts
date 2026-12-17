import * as fs from "node:fs";
import * as path from "node:path";
import type { Converter, ExportOptions, ExportResult } from "./types.js";
import { ALL_ACTIONS } from "./types.js";
import type { Agent, Command, FidelityItem, HarnessConfig, McpServer, Rule, Skill } from "../schema.js";
import type { WriteContext } from "../utils.js";
import {
  exactItems,
  exportRulesToFile,
  exportSkillsToDir,
  getGlobs,
  getRecord,
  getString,
  getStringArray,
  getStringOrFallback,
  getStringRecord,
  importSkillsFromDir,
  listMdFiles,
  listSubdirs,
  newWriteContext,
  readFileIfExists,
  readJsonAs,
  readMarkdownFile,
  serializeFrontmatter,
  takeReadProblems,
  uniqueSlugs,
  writeIfNotDry,
} from "../utils.js";
import { exportAntigravityHooks, importAntigravityHooks } from "./antigravity-hooks.js";

const DIR = ".agents";
const LEGACY_DIR = ".agent";
const AGENTS_MD = "AGENTS.md";
const GEMINI_MD = "GEMINI.md";
const MCP_FILE = path.join(DIR, "mcp_config.json");
const RULE_BYTE_LIMIT = 24_000;
const ENV_VAR_MARKER = "${";

const TRIGGER = {
  alwaysOn: "always_on",
  glob: "glob",
  modelDecision: "model_decision",
  manual: "manual",
} as const;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const item = (
  phase: FidelityItem["phase"],
  kind: FidelityItem["kind"],
  name: string,
  status: FidelityItem["status"],
  reason: string,
): FidelityItem => ({ phase, kind, name, status, reason });

// --- Import ---

/** Instruction files load as always-on rules; content-identical copies import once. */
function importInstructionFiles(rootDir: string): Rule[] {
  const seen = new Set<string>();
  return [AGENTS_MD, GEMINI_MD, path.join(DIR, AGENTS_MD), path.join(DIR, GEMINI_MD)].flatMap((source) => {
    const content = readFileIfExists(path.join(rootDir, source));
    if (!content || seen.has(content.trim())) return [];
    seen.add(content.trim());
    return [{ content, source, alwaysApply: true }];
  });
}

function importRuleFiles(rootDir: string, items: FidelityItem[]): Rule[] {
  return [DIR, LEGACY_DIR]
    .flatMap((dir) => listMdFiles(path.join(rootDir, dir, "rules")))
    .flatMap((filePath): Rule[] => {
      const parsed = readMarkdownFile(filePath, "rule");
      if (!parsed) return [];
      const { data, content } = parsed;
      const source = path.basename(filePath);
      const ignored = (why: string): Rule[] => {
        items.push(item("import", "rule", source, "dropped", `Antigravity ignores a rule file ${why}`));
        return [];
      };
      const globs = getGlobs(data);
      const description = getString(data, "description");
      switch (getString(data, "trigger")) {
        case TRIGGER.alwaysOn:
          return [{ content, source, alwaysApply: true }];
        case TRIGGER.glob:
          return globs ? [{ content, source, globs }] : ignored("with trigger glob and no globs");
        case TRIGGER.modelDecision:
          return description ? [{ content, source, description }] : ignored("with trigger model_decision and no description");
        case TRIGGER.manual:
          items.push(item("import", "rule", source, "lossy", "trigger manual cannot be @-mentioned in the CLI; imported without an activation"));
          return [{ content, source }];
        default:
          return ignored("without a valid trigger");
      }
    });
}

function importAgents(rootDir: string, items: FidelityItem[]): Agent[] {
  const dir = path.join(rootDir, DIR, "agents");
  const entries: Array<[string, string]> = [
    ...listMdFiles(dir).map((f): [string, string] => [f, path.basename(f, ".md")]),
    ...listSubdirs(dir).map((d): [string, string] => [path.join(d, "agent.md"), path.basename(d)]),
  ];
  return entries.flatMap(([filePath, fallback]) => {
    const parsed = readMarkdownFile(filePath, "agent");
    if (!parsed) return [];
    const { data, content } = parsed;
    const name = getStringOrFallback(data, "name", fallback);
    if (data.model !== undefined || data.tools !== undefined) {
      items.push(item("import", "agent", name, "lossy", "model and tools hold Antigravity tiers and tool names, so they were not imported"));
    }
    return [{ name, description: getString(data, "description"), body: content }];
  });
}

function importCommands(rootDir: string): Command[] {
  return listMdFiles(path.join(rootDir, DIR, "workflows")).flatMap((filePath) => {
    const parsed = readMarkdownFile(filePath, "command");
    if (!parsed) return [];
    return [{ name: path.basename(filePath, ".md"), description: getString(parsed.data, "description"), body: parsed.content }];
  });
}

function importMcp(rootDir: string, items: FidelityItem[]): McpServer[] {
  const json = readJsonAs(path.join(rootDir, MCP_FILE), isRecord);
  const servers = json && getRecord(json, "mcpServers");
  if (!servers) return [];
  return Object.entries(servers).flatMap(([name, cfg]): McpServer[] => {
    if (!isRecord(cfg)) return [];
    const unsupported = (why: string): McpServer[] => {
      items.push(item("import", "mcp", name, "dropped", why));
      return [];
    };
    if (getString(cfg, "httpUrl") || getString(cfg, "type") === "sse") {
      return unsupported("Antigravity httpUrl and SSE servers have no equivalent transport in the canonical config");
    }
    // Absent disabled means enabled in Antigravity, so every imported server is exactly one of true/false.
    const enabled = { enabled: cfg.disabled !== true };
    const url = getString(cfg, "serverUrl") ?? getString(cfg, "url");
    if (url) return [{ name, type: "http", url, headers: getStringRecord(cfg, "headers"), ...enabled }];
    const command = getString(cfg, "command");
    if (command) {
      return [{ name, type: "stdio", command, args: getStringArray(cfg, "args"), env: getStringRecord(cfg, "env"), ...enabled }];
    }
    return unsupported("has no serverUrl, url or command");
  });
}

// --- Export ---

// alwaysApply true wins; then globs, then description; a rule with none of them is always-on.
const isAlwaysOn = (r: Rule): boolean => r.alwaysApply === true || (!r.globs && !r.description);

function exportScopedRules(rootDir: string, rules: Rule[], ctx: WriteContext): { files: string[]; items: FidelityItem[] } {
  const slugs = uniqueSlugs(rules.map((r) => (r.source ? path.basename(r.source, path.extname(r.source)) : "rule")));
  const files: string[] = [];
  const items: FidelityItem[] = [];
  rules.forEach((rule, i) => {
    const filePath = path.join(rootDir, DIR, "rules", `${slugs[i]}.md`);
    const frontmatter = rule.globs
      ? { trigger: TRIGGER.glob, globs: rule.globs }
      : { trigger: TRIGGER.modelDecision, description: rule.description };
    const content = serializeFrontmatter(frontmatter, rule.content);
    if (writeIfNotDry(filePath, content, ctx)) files.push(filePath);

    const lost: string[] = [];
    if (Buffer.byteLength(content) > RULE_BYTE_LIMIT) {
      lost.push(`exceeds the Antigravity ${RULE_BYTE_LIMIT.toLocaleString("en-US")}-byte limit per rule file`);
    }
    if (rule.globs && rule.description) lost.push("description is not written for a glob rule");
    const name = rule.source ?? slugs[i];
    items.push(lost.length ? item("export", "rule", name, "lossy", lost.join("; ")) : { phase: "export", kind: "rule", name, status: "exact" });
  });
  return { files, items };
}

function exportRules(rootDir: string, rules: Rule[], ctx: WriteContext): { files: string[]; items: FidelityItem[] } {
  const always = rules.filter(isAlwaysOn);
  const scoped = exportScopedRules(rootDir, rules.filter((r) => !isAlwaysOn(r)), ctx);
  return {
    files: [...exportRulesToFile(path.join(rootDir, AGENTS_MD), always, ctx), ...scoped.files],
    items: [...exactItems("rule", always.map((r) => r.source ?? "project-rules")), ...scoped.items],
  };
}

/** Commands join the skill list so `uniqueSlugs` sees both sets of names. */
function exportSkillsAndCommands(
  rootDir: string,
  skills: Skill[],
  commands: Command[],
  ctx: WriteContext,
): { files: string[]; items: FidelityItem[] } {
  const asSkills = commands.map(({ name, description, body }) => ({ name, description, body }));
  const files = exportSkillsToDir(path.join(rootDir, DIR, "skills"), [...skills, ...asSkills], ctx);
  const commandItems = commands.map((c) => {
    const lost = [...(c.allowedTools?.length ? ["allowedTools"] : []), ...(c.agent ? ["agent"] : [])];
    const base = `Antigravity has no command directory; written as a skill invoked as /${c.name}`;
    return item("export", "command", c.name, "lossy", lost.length ? `${base}; ${lost.join(" and ")} dropped` : base);
  });
  return { files, items: [...exactItems("skill", skills.map((s) => s.name)), ...commandItems] };
}

function exportAgents(rootDir: string, agents: Agent[], ctx: WriteContext): { files: string[]; items: FidelityItem[] } {
  const slugs = uniqueSlugs(agents.map((a) => a.name));
  const files: string[] = [];
  const items = agents.map((agent, i): FidelityItem => {
    const filePath = path.join(rootDir, DIR, "agents", `${slugs[i]}.md`);
    const frontmatter = { name: agent.name, description: agent.description, subagent: true };
    if (writeIfNotDry(filePath, serializeFrontmatter(frontmatter, agent.body), ctx)) files.push(filePath);

    const lost = [
      ...(agent.model === undefined ? [] : ["model"]),
      ...(agent.tools === undefined ? [] : ["tools"]),
      ...(agent.skills?.length ? ["skills"] : []),
      ...(agent.mode === undefined ? [] : ["mode"]),
      ...(agent.temperature === undefined ? [] : ["temperature"]),
      ...(agent.permissions === undefined ? [] : ["permissions"]),
    ];
    return lost.length
      ? item("export", "agent", agent.name, "lossy", `dropped ${lost.join(", ")}; Antigravity skips an agent file whose model or tools value is not its own`)
      : { phase: "export", kind: "agent", name: agent.name, status: "exact" };
  });
  return { files, items };
}

/** Remote servers carry `serverUrl` and `headers` only; the CLI refuses a remote entry with a command. */
function mcpEntry(server: McpServer): Record<string, unknown> {
  const body =
    server.type === "http"
      ? { serverUrl: server.url, headers: server.headers }
      : { command: server.command, args: server.args, env: server.env };
  return { ...body, ...(server.enabled === false && { disabled: true }) };
}

function exportMcp(rootDir: string, servers: McpServer[], ctx: WriteContext): { files: string[]; items: FidelityItem[] } {
  if (servers.length === 0) return { files: [], items: [] };
  const filePath = path.join(rootDir, MCP_FILE);
  const mcpServers = Object.fromEntries(servers.map((s) => [s.name, mcpEntry(s)]));
  const wrote = writeIfNotDry(filePath, `${JSON.stringify({ mcpServers }, null, 2)}\n`, ctx);
  const items = servers.map((s): FidelityItem => {
    const carried = Object.values((s.type === "http" ? s.headers : s.env) ?? {});
    return carried.some((v) => v.includes(ENV_VAR_MARKER))
      ? item("export", "mcp", s.name, "lossy", `Antigravity does not expand ${ENV_VAR_MARKER}VAR} in env or headers; the literal text is sent`)
      : { phase: "export", kind: "mcp", name: s.name, status: "exact" };
  });
  return { files: wrote ? [filePath] : [], items };
}

export const antigravityConverter: Converter = {
  name: "antigravity",
  label: "Antigravity CLI",
  capabilities: {
    rule: "full",
    agent: "full",
    skill: "full",
    command: "full",
    mcp: "full",
    permission: "full",
    hook: "full",
    formatter: "full",
  },
  permissionActions: ALL_ACTIONS,

  detect(rootDir: string): boolean {
    return [DIR, LEGACY_DIR].some((dir) => {
      const p = path.join(rootDir, dir);
      return fs.existsSync(p) && fs.statSync(p).isDirectory();
    });
  },

  import(rootDir: string): HarnessConfig {
    const hooks = importAntigravityHooks(rootDir);
    const items: FidelityItem[] = [];
    const config: HarnessConfig = {
      rules: [...importInstructionFiles(rootDir), ...importRuleFiles(rootDir, items)],
      agents: importAgents(rootDir, items),
      skills: [DIR, LEGACY_DIR].flatMap((dir) => importSkillsFromDir(path.join(rootDir, dir, "skills"))),
      commands: importCommands(rootDir),
      mcpServers: importMcp(rootDir, items),
      permissions: hooks.permissions,
      hooks: hooks.hooks,
      formatters: hooks.formatters,
      items: [],
    };
    config.items = [...takeReadProblems(), ...items, ...hooks.items];
    return config;
  },

  export(rootDir: string, config: HarnessConfig, options: ExportOptions = {}): ExportResult {
    const ctx = newWriteContext(options);
    const hooks = exportAntigravityHooks(rootDir, config, ctx);
    const parts = [
      exportRules(rootDir, config.rules, ctx),
      exportSkillsAndCommands(rootDir, config.skills, config.commands, ctx),
      exportAgents(rootDir, config.agents, ctx),
      exportMcp(rootDir, config.mcpServers, ctx),
    ];
    return {
      filesWritten: [...parts.flatMap((p) => p.files), ...hooks.files],
      items: [...config.items, ...parts.flatMap((p) => p.items), ...hooks.items, ...ctx.items],
    };
  },
};
