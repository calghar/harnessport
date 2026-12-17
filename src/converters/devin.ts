import * as fs from "node:fs";
import * as path from "node:path";
import type { Converter, ExportOptions, ExportResult } from "./types.js";
import { ALL_ACTIONS } from "./types.js";
import type {
  Agent,
  Command,
  FidelityItem,
  HarnessConfig,
  Rule,
  Skill,
} from "../schema.js";
import type { WriteContext } from "../utils.js";
import {
  getGlobs,
  getString,
  getStringOrFallback,
  listMdFiles,
  listMdFilesRecursive,
  listSubdirs,
  newWriteContext,
  readFileIfExists,
  readMarkdownFile,
  serializeFrontmatter,
  takeReadProblems,
  writeIfNotDry,
} from "../utils.js";
import {
  importDevinCompatRules,
  importDevinCompatSkills,
  readDevinCompatConfig,
  type DevinCompatProvider,
} from "./devin-compat.js";
import { exportDevinHooks, importDevinHooks } from "./devin-hooks.js";
import { exportDevinMcp, importDevinMcp } from "./devin-mcp.js";
import { exportDevinPermissions, importDevinPermissions } from "./devin-permissions.js";

const DEVIN_DIR = ".devin";
const LEGACY_COGNITION_DIR = ".cognition";
const SHARED_AGENTS_DIR = ".agents";

const TRIGGER = {
  alwaysOn: "always_on",
  glob: "glob",
  modelDecision: "model_decision",
  agent: "agent",
  manual: "manual",
} as const;

const SIMPLE_TOOL_TO_DEVIN: Readonly<Record<string, string>> = {
  Read: "read",
  Write: "write",
  Edit: "edit",
  Grep: "grep",
  Glob: "glob",
  Bash: "exec",
};

const DEVIN_TOOL_TO_SIMPLE: Readonly<Record<string, string>> = {
  read: "Read",
  write: "Write",
  edit: "Edit",
  grep: "Grep",
  glob: "Glob",
  exec: "Bash",
};

const SKILL_SUPPORTED_FIELDS = new Set(["name", "description"]);
const AGENT_SUPPORTED_FIELDS = new Set(["name", "description", "model", "allowed-tools", "tools"]);
const DIRECTORY_AGENT_FILES = ["AGENT.md", "AGENTS.md", "agent.md", "agents.md"] as const;
const BUILT_IN_AGENT_NAMES = new Set(["subagent_explore", "subagent_general"]);

const NATIVE_SKILL_LOCATIONS = [DEVIN_DIR, LEGACY_COGNITION_DIR, SHARED_AGENTS_DIR] as const;
const NATIVE_AGENT_LOCATIONS = [DEVIN_DIR, LEGACY_COGNITION_DIR, SHARED_AGENTS_DIR] as const;

type RelativePath = readonly string[];

const DETECTION_DIRECTORIES: readonly RelativePath[] = [
  [DEVIN_DIR],
  [LEGACY_COGNITION_DIR],
  [SHARED_AGENTS_DIR, "skills"],
  [SHARED_AGENTS_DIR, "agents"],
];

const DETECTION_FILES: readonly RelativePath[] = [
  ["AGENTS.md"],
  ["AGENTS.local.md"],
  ["AGENT.md"],
  [".windsurfrules"],
];

const DUAL_ACTIVATION_REASON = "Devin activates a rule with globs and a description both by glob and by agent decision; canonical activation precedence cannot represent that pair";
const MANUAL_REASON = "Devin treats this rule as manual invocation, which has no canonical activation";
const CROSS_LOCATION_SKILL_REASON = "Devin loads a skill with this effective name from both native and compatibility locations; provider-qualified invocation names cannot be represented canonically";

function pathExists(rootDir: string, segments: RelativePath): boolean {
  return fs.existsSync(path.join(rootDir, ...segments));
}

function directoryExists(rootDir: string, segments: RelativePath): boolean {
  try {
    return fs.statSync(path.join(rootDir, ...segments)).isDirectory();
  } catch {
    return false;
  }
}

function fidelityItem(
  phase: FidelityItem["phase"],
  kind: FidelityItem["kind"],
  name: string,
  status: FidelityItem["status"],
  reason?: string,
): FidelityItem {
  return reason === undefined
    ? { phase, kind, name, status }
    : { phase, kind, name, status, reason };
}

function nonEmptyString(value: string | undefined): string | undefined {
  return value !== undefined && value.trim().length > 0 ? value : undefined;
}

function sourceStem(source: string | undefined, fallback: string): string {
  if (!source) return fallback;
  const stem = path.basename(source, path.extname(source));
  return stem.length > 0 ? stem : fallback;
}

interface OutputName {
  directory: string;
  renamed: boolean;
}

function devinOutputBase(name: string): string {
  const base = name.toLowerCase().replaceAll(/[^a-z0-9_-]/g, "-");
  return base.length > 0 ? base : "item";
}

function allocateOutputNames(names: readonly string[]): OutputName[] {
  const used = new Set<string>();
  return names.map((name) => {
    const base = devinOutputBase(name);
    let directory = base;
    let suffix = 2;
    while (used.has(directory)) {
      directory = `${base}-${suffix}`;
      suffix += 1;
    }
    used.add(directory);
    return { directory, renamed: directory !== base };
  });
}

function collisionReason(outputName: string): string {
  return `another exported item already claimed this output name; written to "${outputName}" instead`;
}

// --- Rules ---

function exportRules(
  rootDir: string,
  rules: Rule[],
  ctx: WriteContext,
): { files: string[]; items: FidelityItem[] } {
  const names = allocateOutputNames(rules.map((rule) => sourceStem(rule.source, "rule")));
  const files: string[] = [];
  const items: FidelityItem[] = [];

  rules.forEach((rule, index) => {
    const globs = nonEmptyString(rule.globs);
    const description = nonEmptyString(rule.description);
    const reasons: string[] = [];
    let frontmatter: Record<string, unknown>;

    if (rule.alwaysApply === true) {
      frontmatter = { trigger: TRIGGER.alwaysOn };
      if (globs || description) {
        reasons.push("globs and description are omitted because always_on takes precedence in Devin");
      }
    } else if (globs) {
      frontmatter = { trigger: TRIGGER.glob, globs };
      if (description) reasons.push("description is omitted because Devin would treat it as a second activation");
    } else if (description) {
      frontmatter = { trigger: TRIGGER.modelDecision, description };
    } else {
      frontmatter = { trigger: TRIGGER.manual };
      reasons.push("manual invocation has no canonical representation");
    }

    if (names[index].renamed) reasons.push(collisionReason(names[index].directory));
    const filePath = path.join(rootDir, DEVIN_DIR, "rules", `${names[index].directory}.md`);
    if (writeIfNotDry(filePath, serializeFrontmatter(frontmatter, rule.content), ctx)) files.push(filePath);

    const name = rule.source ?? names[index].directory;
    items.push(
      reasons.length > 0
        ? fidelityItem("export", "rule", name, "lossy", reasons.join("; "))
        : fidelityItem("export", "rule", name, "exact"),
    );
  });

  return { files, items };
}

export interface DevinRuleActivation {
  fields: Pick<Rule, "alwaysApply" | "globs" | "description">;
  reasons: string[];
}

function inferRuleActivation(
  globs: string | undefined,
  description: string | undefined,
  reasons: string[],
): DevinRuleActivation {
  if (globs) {
    if (description) reasons.push(DUAL_ACTIVATION_REASON);
    return { fields: { globs, ...(description ? { description } : {}) }, reasons };
  }
  if (description) return { fields: { description }, reasons };
  reasons.push(MANUAL_REASON);
  return { fields: {}, reasons };
}

export function parseDevinRuleActivation(data: Record<string, unknown>): DevinRuleActivation {
  const globs = nonEmptyString(getGlobs(data));
  const description = nonEmptyString(getString(data, "description"));
  const rawTrigger = data.trigger;
  const trigger = typeof rawTrigger === "string" ? rawTrigger : undefined;
  const reasons: string[] = [];

  switch (trigger) {
    case TRIGGER.alwaysOn: {
      const ignored = [...(globs ? ["globs"] : []), ...(description ? ["description"] : [])];
      if (ignored.length > 0) reasons.push(`Devin ignores ${ignored.join(" and ")} on an always_on rule`);
      return { fields: { alwaysApply: true }, reasons };
    }
    case TRIGGER.glob:
      if (!globs) {
        reasons.push("trigger glob without globs falls back to manual invocation, which has no canonical activation");
        return { fields: {}, reasons };
      }
      if (description) reasons.push(DUAL_ACTIVATION_REASON);
      return { fields: { globs, ...(description ? { description } : {}) }, reasons };
    case TRIGGER.modelDecision:
    case TRIGGER.agent:
      if (!description) {
        reasons.push("an agent-requested rule without a description falls back to manual invocation, which has no canonical activation");
        return { fields: {}, reasons };
      }
      if (globs) reasons.push("Devin ignores globs on an agent-requested rule");
      return { fields: { description }, reasons };
    case TRIGGER.manual:
      reasons.push(MANUAL_REASON);
      return { fields: {}, reasons };
    default:
      if (rawTrigger !== undefined) {
        reasons.push(`unknown trigger "${String(rawTrigger)}" is not represented canonically; activation was inferred from the remaining frontmatter`);
      }
      return inferRuleActivation(globs, description, reasons);
  }
}

function importRules(rootDir: string, items: FidelityItem[]): Rule[] {
  const globalRules = readFileIfExists(path.join(rootDir, DEVIN_DIR, "global_rules.md"));
  const global = globalRules === undefined
    ? []
    : [{ content: globalRules, source: "global_rules.md", alwaysApply: true }];

  const ruleFiles = listMdFilesRecursive(path.join(rootDir, DEVIN_DIR, "rules")).sort();
  const rules = ruleFiles.flatMap((filePath): Rule[] => {
    const parsed = readMarkdownFile(filePath, "rule");
    if (!parsed) return [];
    const source = path.basename(filePath);
    const activation = parseDevinRuleActivation(parsed.data);
    if (activation.reasons.length > 0) {
      items.push(fidelityItem("import", "rule", source, "lossy", activation.reasons.join("; ")));
    }
    return [{ content: parsed.content, source, ...activation.fields }];
  });

  return [...global, ...rules];
}

// --- Skills and commands ---

function translateTools(tools: readonly string[] | undefined): {
  translated: string[] | undefined;
  omitted: string[];
} {
  if (tools === undefined) return { translated: undefined, omitted: [] };
  const translated: string[] = [];
  const omitted: string[] = [];
  for (const tool of tools) {
    const mapped = SIMPLE_TOOL_TO_DEVIN[tool];
    if (mapped) translated.push(mapped);
    else omitted.push(tool);
  }
  return { translated, omitted };
}

function lossReasonsForTools(omitted: readonly string[]): string[] {
  return omitted.length > 0
    ? [`allowed-tools entries omitted because scoped or unknown names have no Devin equivalent: ${omitted.join(", ")}`]
    : [];
}

function toolsFrontmatterValue(
  sourceTools: readonly string[] | undefined,
  translated: string[] | undefined,
): string[] | undefined {
  if (sourceTools !== undefined && sourceTools.length > 0 && translated?.length === 0) return undefined;
  return translated;
}

function exportSkillsAndCommands(
  rootDir: string,
  skills: Skill[],
  commands: Command[],
  ctx: WriteContext,
): { files: string[]; items: FidelityItem[] } {
  type Entry =
    | { kind: "skill"; value: Skill }
    | { kind: "command"; value: Command };
  const entries: Entry[] = [
    ...skills.map((value): Entry => ({ kind: "skill", value })),
    ...commands.map((value): Entry => ({ kind: "command", value })),
  ];
  const names = allocateOutputNames(entries.map((entry) => entry.value.name));
  const files: string[] = [];
  const items: FidelityItem[] = [];

  entries.forEach((entry, index) => {
    const output = names[index];
    const reasons: string[] = [];
    const frontmatter: Record<string, unknown> = {
      name: entry.value.name,
      description: entry.value.description,
    };

    if (entry.kind === "command") {
      const tools = translateTools(entry.value.allowedTools);
      frontmatter["allowed-tools"] = toolsFrontmatterValue(entry.value.allowedTools, tools.translated);
      frontmatter.agent = entry.value.agent;
      reasons.push(...lossReasonsForTools(tools.omitted));
      if (entry.value.agent !== undefined) {
        reasons.push("agent selection is not guaranteed equivalent between OpenCode agents and Devin subagent profiles");
      }
    }
    if (output.renamed) reasons.push(collisionReason(output.directory));

    const filePath = path.join(rootDir, DEVIN_DIR, "skills", output.directory, "SKILL.md");
    if (writeIfNotDry(filePath, serializeFrontmatter(frontmatter, entry.value.body), ctx)) files.push(filePath);
    items.push(
      reasons.length > 0
        ? fidelityItem("export", entry.kind, entry.value.name, "lossy", reasons.join("; "))
        : fidelityItem("export", entry.kind, entry.value.name, "exact"),
    );
  });

  return { files, items };
}

function unsupportedSkillFields(data: Record<string, unknown>): string[] {
  return Object.keys(data).filter((key) => !SKILL_SUPPORTED_FIELDS.has(key)).sort();
}

function importNativeSkills(rootDir: string, items: FidelityItem[]): Skill[] {
  const winners = new Map<string, Skill>();

  for (const location of NATIVE_SKILL_LOCATIONS) {
    const skillsDir = path.join(rootDir, location, "skills");
    for (const skillDir of listSubdirs(skillsDir).sort()) {
      const filePath = path.join(skillDir, "SKILL.md");
      if (!fs.existsSync(filePath)) continue;
      const parsed = readMarkdownFile(filePath, "skill");
      if (!parsed) continue;
      const name = getStringOrFallback(parsed.data, "name", path.basename(skillDir));
      if (winners.has(name)) {
        items.push(
          fidelityItem(
            "import",
            "skill",
            name,
            "dropped",
            `hidden by the same-named skill earlier in Devin's native location precedence; Devin does not load ${filePath}`,
          ),
        );
        continue;
      }

      winners.set(name, {
        name,
        description: getString(parsed.data, "description"),
        body: parsed.content,
      });
      const unsupported = unsupportedSkillFields(parsed.data);
      if (unsupported.length > 0) {
        items.push(
          fidelityItem(
            "import",
            "skill",
            name,
            "lossy",
            `unsupported skill frontmatter fields have no canonical representation: ${unsupported.join(", ")}`,
          ),
        );
      }
    }
  }

  return [...winners.values()];
}

// --- Agents ---

function exportAgents(
  rootDir: string,
  agents: Agent[],
  ctx: WriteContext,
): { files: string[]; items: FidelityItem[] } {
  const names = allocateOutputNames(agents.map((agent) => agent.name));
  const files: string[] = [];
  const items: FidelityItem[] = [];

  agents.forEach((agent, index) => {
    const output = names[index];
    const tools = translateTools(agent.tools);
    const reasons = lossReasonsForTools(tools.omitted);
    const unrepresentable = [
      ...(agent.skills?.length ? ["skills"] : []),
      ...(agent.mode !== undefined ? ["mode"] : []),
      ...(agent.temperature !== undefined ? ["temperature"] : []),
      ...(agent.permissions !== undefined ? ["permissions"] : []),
    ];
    if (unrepresentable.length > 0) {
      reasons.push(`dropped ${unrepresentable.join(", ")}; Devin custom subagents have no equivalent fields`);
    }
    if (BUILT_IN_AGENT_NAMES.has(agent.name)) {
      reasons.push("this name conflicts with a built-in Devin subagent profile, so Devin skips the custom profile");
    }
    if (output.renamed) reasons.push(collisionReason(output.directory));

    const frontmatter: Record<string, unknown> = {
      name: agent.name,
      description: agent.description,
      model: agent.model,
      "allowed-tools": toolsFrontmatterValue(agent.tools, tools.translated),
    };
    const filePath = path.join(rootDir, DEVIN_DIR, "agents", `${output.directory}.md`);
    if (writeIfNotDry(filePath, serializeFrontmatter(frontmatter, agent.body), ctx)) files.push(filePath);
    items.push(
      reasons.length > 0
        ? fidelityItem("export", "agent", agent.name, "lossy", reasons.join("; "))
        : fidelityItem("export", "agent", agent.name, "exact"),
    );
  });

  return { files, items };
}

function readToolList(data: Record<string, unknown>, key: string): string[] | undefined {
  const value = data[key];
  if (Array.isArray(value)) return value.filter((entry): entry is string => typeof entry === "string");
  if (typeof value === "string") return value.split(",").map((entry) => entry.trim()).filter(Boolean);
  return undefined;
}

function importAgentTools(data: Record<string, unknown>): string[] | undefined {
  const native = readToolList(data, "allowed-tools") ?? readToolList(data, "tools");
  return native?.map((tool) => DEVIN_TOOL_TO_SIMPLE[tool] ?? tool);
}

function unsupportedAgentFields(data: Record<string, unknown>): string[] {
  return Object.keys(data).filter((key) => !AGENT_SUPPORTED_FIELDS.has(key)).sort();
}

interface AgentCandidate {
  filePath: string;
  fallbackName: string;
}

function directoryAgentFile(directory: string): string | undefined {
  return DIRECTORY_AGENT_FILES
    .map((fileName) => path.join(directory, fileName))
    .find((filePath) => fs.existsSync(filePath));
}

function agentCandidates(agentsDir: string): AgentCandidate[] {
  const flat = listMdFiles(agentsDir).sort().map((filePath) => ({
    filePath,
    fallbackName: path.basename(filePath, ".md"),
  }));
  const directories = listSubdirs(agentsDir).sort().flatMap((directory): AgentCandidate[] => {
    const filePath = directoryAgentFile(directory);
    return filePath === undefined ? [] : [{ filePath, fallbackName: path.basename(directory) }];
  });
  return [...flat, ...directories];
}

function importNativeAgents(rootDir: string, items: FidelityItem[]): Agent[] {
  const winners = new Map<string, Agent>();

  for (const location of NATIVE_AGENT_LOCATIONS) {
    const agentsDir = path.join(rootDir, location, "agents");
    for (const candidate of agentCandidates(agentsDir)) {
      const parsed = readMarkdownFile(candidate.filePath, "agent");
      if (!parsed) continue;
      const name = getStringOrFallback(parsed.data, "name", candidate.fallbackName);
      if (winners.has(name)) {
        items.push(
          fidelityItem(
            "import",
            "agent",
            name,
            "dropped",
            `hidden by the same-named agent earlier in Devin's native location precedence; Devin does not load ${candidate.filePath}`,
          ),
        );
        continue;
      }

      winners.set(name, {
        name,
        description: getString(parsed.data, "description"),
        model: getString(parsed.data, "model"),
        body: parsed.content,
        tools: importAgentTools(parsed.data),
      });
      const unsupported = unsupportedAgentFields(parsed.data);
      if (unsupported.length > 0) {
        items.push(
          fidelityItem(
            "import",
            "agent",
            name,
            "lossy",
            `unsupported agent frontmatter fields have no canonical representation: ${unsupported.join(", ")}`,
          ),
        );
      }
    }
  }

  return [...winners.values()];
}

// --- Feature integration ---

function compatibilityProviderEnabled(
  compat: ReturnType<typeof readDevinCompatConfig>,
  provider: string,
): boolean {
  return compat.providerEnabled(provider as DevinCompatProvider);
}

function crossLocationSkillItems(
  nativeSkills: readonly Skill[],
  compatSkills: readonly Skill[],
): FidelityItem[] {
  const nativeNames = new Set(nativeSkills.map((skill) => skill.name));
  const duplicateNames = new Set(
    compatSkills.map((skill) => skill.name).filter((name) => nativeNames.has(name)),
  );
  return [...nativeSkills, ...compatSkills]
    .filter((skill) => duplicateNames.has(skill.name))
    .map((skill) => fidelityItem("import", "skill", skill.name, "lossy", CROSS_LOCATION_SKILL_REASON));
}

export const devinConverter: Converter = {
  name: "devin",
  label: "Devin CLI",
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
    return (
      DETECTION_DIRECTORIES.some((segments) => directoryExists(rootDir, segments)) ||
      DETECTION_FILES.some((segments) => pathExists(rootDir, segments))
    );
  },

  import(rootDir: string): HarnessConfig {
    const nativeItems: FidelityItem[] = [];
    const rules = importRules(rootDir, nativeItems);
    const agents = importNativeAgents(rootDir, nativeItems);
    const nativeSkills = importNativeSkills(rootDir, nativeItems);
    const compat = readDevinCompatConfig(rootDir);
    const compatRules = importDevinCompatRules(rootDir, compat);
    const compatSkills = importDevinCompatSkills(rootDir, compat);
    const providerEnabled = (provider: string): boolean => compatibilityProviderEnabled(compat, provider);
    const mcp = importDevinMcp(rootDir, { providerEnabled });
    const permissions = importDevinPermissions(rootDir);
    const hooks = importDevinHooks(rootDir, { providerEnabled });

    return {
      rules: [...rules, ...compatRules.rules],
      agents,
      skills: [...nativeSkills, ...compatSkills.skills],
      commands: [],
      mcpServers: mcp.servers,
      permissions: permissions.permissions,
      hooks: hooks.hooks,
      formatters: hooks.formatters,
      items: [
        ...takeReadProblems(),
        ...nativeItems,
        ...compatRules.items,
        ...compatSkills.items,
        ...crossLocationSkillItems(nativeSkills, compatSkills.skills),
        ...mcp.items,
        ...permissions.items,
        ...hooks.items,
      ],
    };
  },

  export(rootDir: string, config: HarnessConfig, options: ExportOptions = {}): ExportResult {
    const ctx = newWriteContext(options);
    const mcpPart = exportDevinMcp(rootDir, config.mcpServers, ctx);
    const parts = [
      exportRules(rootDir, config.rules, ctx),
      exportSkillsAndCommands(rootDir, config.skills, config.commands, ctx),
      exportAgents(rootDir, config.agents, ctx),
      mcpPart,
      exportDevinPermissions(rootDir, config.permissions, ctx, {
        exportedMcpServers: mcpPart.files.length > 0,
      }),
      exportDevinHooks(rootDir, config.hooks, config.formatters, ctx),
    ];
    return {
      filesWritten: parts.flatMap((part) => part.files),
      items: [
        ...config.items,
        ...parts.flatMap((part) => part.items),
        ...ctx.items,
      ],
    };
  },
};
