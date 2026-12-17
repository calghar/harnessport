import * as fs from "node:fs";
import * as path from "node:path";
import type { FidelityItem, Rule, Skill } from "../schema.js";
import {
  getBoolean,
  getGlobs,
  getRecord,
  getString,
  getStringOrFallback,
  listSubdirs,
  readFileIfExists,
  readJsonAs,
  readMarkdownFile,
} from "../utils.js";
import { parseDevinRuleActivation } from "./devin.js";

export type DevinCompatProvider =
  | "agents_standard"
  | "cursor"
  | "windsurf"
  | "claude"
  | "copilot"
  | "codex"
  | "kiro"
  | "opencode"
  | "zed";

export interface DevinCompatConfig {
  readonly useLegacyCognition: boolean;
  providerEnabled(provider: DevinCompatProvider): boolean;
}

type RelativePath = readonly string[];

interface CompatProviderDefinition {
  readonly skillDirectories: readonly RelativePath[];
}

const DEVIN_DIR = ".devin";
const LEGACY_COGNITION_DIR = ".cognition";
const READ_CONFIG_FROM = "read_config_from";
const DUPLICATE_SKILL_REASON =
  "Devin loads another skill with this effective name from a different compatibility location; provider-qualified invocation names cannot be represented canonically";
const SKILL_SUPPORTED_FIELDS = new Set(["name", "description"]);

const COMPAT_PROVIDER_ORDER = [
  "agents_standard",
  "cursor",
  "windsurf",
  "claude",
  "copilot",
  "codex",
  "kiro",
  "opencode",
  "zed",
] as const satisfies readonly DevinCompatProvider[];

const COMPAT_PROVIDERS: Readonly<Record<DevinCompatProvider, CompatProviderDefinition>> = {
  agents_standard: { skillDirectories: [] },
  cursor: { skillDirectories: [[".cursor", "skills"]] },
  windsurf: { skillDirectories: [[".windsurf", "skills"], [".codeium", "skills"]] },
  claude: { skillDirectories: [[".claude", "skills"]] },
  copilot: { skillDirectories: [[".github", "skills"]] },
  codex: { skillDirectories: [[".codex", "skills"]] },
  kiro: { skillDirectories: [[".kiro", "skills"]] },
  opencode: { skillDirectories: [] },
  zed: { skillDirectories: [] },
};

const STANDARD_RULE_FILES: readonly RelativePath[] = [
  ["AGENTS.md"],
  ["AGENTS.local.md"],
  ["AGENT.md"],
  [".windsurfrules"],
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function directoryExists(rootDir: string, segments: RelativePath): boolean {
  try {
    return fs.statSync(path.join(rootDir, ...segments)).isDirectory();
  } catch {
    return false;
  }
}

function readJsonObject(rootDir: string, segments: RelativePath): Record<string, unknown> | undefined {
  return readJsonAs(path.join(rootDir, ...segments), isRecord);
}

function providerValue(
  config: Record<string, unknown> | undefined,
  provider: DevinCompatProvider,
): { present: boolean; enabled: boolean } {
  const values = config === undefined ? undefined : getRecord(config, READ_CONFIG_FROM);
  if (values === undefined || !Object.hasOwn(values, provider)) return { present: false, enabled: true };
  return { present: true, enabled: values[provider] !== false };
}

export function readDevinCompatConfig(rootDir: string): DevinCompatConfig {
  const useLegacyCognition = !directoryExists(rootDir, [DEVIN_DIR]);
  const configDir = useLegacyCognition ? LEGACY_COGNITION_DIR : DEVIN_DIR;
  const projectConfig = readJsonObject(rootDir, [configDir, "config.json"]);
  const localConfig = readJsonObject(rootDir, [configDir, "config.local.json"]);

  return {
    useLegacyCognition,
    providerEnabled(provider: DevinCompatProvider): boolean {
      const project = providerValue(projectConfig, provider);
      if (project.present) return project.enabled;
      return providerValue(localConfig, provider).enabled;
    },
  };
}

function fidelityItem(
  kind: FidelityItem["kind"],
  name: string,
  status: FidelityItem["status"],
  reason: string,
): FidelityItem {
  return { phase: "import", kind, name, status, reason };
}

function nonEmptyString(value: string | undefined): string | undefined {
  return value !== undefined && value.trim().length > 0 ? value : undefined;
}

function listFilesRecursive(dirPath: string, extension: string): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
    .map((entry) => path.join(dirPath, entry.name));
  const nested = entries
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => listFilesRecursive(path.join(dirPath, entry.name), extension));
  return [...files, ...nested];
}

function plainRule(rootDir: string, segments: RelativePath): Rule[] {
  const content = readFileIfExists(path.join(rootDir, ...segments));
  if (content === undefined) return [];
  return [{ content, source: path.basename(segments.at(-1) ?? ""), alwaysApply: true }];
}

function cursorActivation(data: Record<string, unknown>): ReturnType<typeof parseDevinRuleActivation> {
  if (getBoolean(data, "alwaysApply") !== true) return parseDevinRuleActivation(data);
  const globs = nonEmptyString(getGlobs(data));
  const description = nonEmptyString(getString(data, "description"));
  const ignored = [...(globs ? ["globs"] : []), ...(description ? ["description"] : [])];
  const reasons = ignored.length > 0
    ? [`Cursor alwaysApply forces always-on activation; ${ignored.join(" and ")} cannot be represented with it`]
    : [];
  return { fields: { alwaysApply: true }, reasons };
}

function importActivatedRuleFile(
  filePath: string,
  activation: (data: Record<string, unknown>) => ReturnType<typeof parseDevinRuleActivation>,
  items: FidelityItem[],
): Rule[] {
  const parsed = readMarkdownFile(filePath, "rule");
  if (!parsed) return [];
  const source = path.basename(filePath);
  const inferred = activation(parsed.data);
  if (inferred.reasons.length > 0) {
    items.push(fidelityItem("rule", source, "lossy", inferred.reasons.join("; ")));
  }
  return [{ content: parsed.content, source, ...inferred.fields }];
}

function importCursorRules(rootDir: string, items: FidelityItem[]): Rule[] {
  return listFilesRecursive(path.join(rootDir, ".cursor", "rules"), ".mdc")
    .sort()
    .flatMap((filePath) => importActivatedRuleFile(filePath, cursorActivation, items));
}

function importWindsurfRules(rootDir: string, items: FidelityItem[]): Rule[] {
  const rules = listFilesRecursive(path.join(rootDir, ".windsurf", "rules"), ".md")
    .sort()
    .flatMap((filePath) => importActivatedRuleFile(filePath, parseDevinRuleActivation, items));

  const devinGlobalPath = path.join(rootDir, DEVIN_DIR, "global_rules.md");
  if (fs.existsSync(devinGlobalPath)) return rules;
  return [...rules, ...plainRule(rootDir, [".windsurf", "global_rules.md"])];
}

export function importDevinCompatRules(
  rootDir: string,
  compat: DevinCompatConfig,
): { rules: Rule[]; items: FidelityItem[] } {
  const items: FidelityItem[] = [];
  const standardRules = compat.providerEnabled("agents_standard")
    ? STANDARD_RULE_FILES.flatMap((file) => plainRule(rootDir, file))
    : [];
  const cursorRules = compat.providerEnabled("cursor") ? importCursorRules(rootDir, items) : [];
  const windsurfRules = compat.providerEnabled("windsurf") ? importWindsurfRules(rootDir, items) : [];
  const claudeRules = compat.providerEnabled("claude") ? plainRule(rootDir, ["CLAUDE.md"]) : [];
  return { rules: [...standardRules, ...cursorRules, ...windsurfRules, ...claudeRules], items };
}

interface CompatSkillEntry {
  readonly skill: Skill;
  readonly location: string;
  readonly unsupportedFields: readonly string[];
}

function unsupportedSkillFields(data: Record<string, unknown>): string[] {
  return Object.keys(data).filter((key) => !SKILL_SUPPORTED_FIELDS.has(key)).sort();
}

function importSkillsFromLocation(rootDir: string, location: RelativePath): CompatSkillEntry[] {
  const skillsDir = path.join(rootDir, ...location);
  return listSubdirs(skillsDir).sort().flatMap((skillDir): CompatSkillEntry[] => {
    const filePath = path.join(skillDir, "SKILL.md");
    if (!fs.existsSync(filePath)) return [];
    const parsed = readMarkdownFile(filePath, "skill");
    if (!parsed) return [];
    const name = getStringOrFallback(parsed.data, "name", path.basename(skillDir));
    return [{
      skill: {
        name,
        description: getString(parsed.data, "description"),
        body: parsed.content,
      },
      location: location.join("/"),
      unsupportedFields: unsupportedSkillFields(parsed.data),
    }];
  });
}

function duplicatedEntries(entries: readonly CompatSkillEntry[]): CompatSkillEntry[] {
  const byName = new Map<string, CompatSkillEntry[]>();
  for (const entry of entries) {
    byName.set(entry.skill.name, [...(byName.get(entry.skill.name) ?? []), entry]);
  }
  return entries.filter((entry) => {
    const group = byName.get(entry.skill.name) ?? [];
    return new Set(group.map((candidate) => candidate.location)).size > 1;
  });
}

export function importDevinCompatSkills(
  rootDir: string,
  compat: DevinCompatConfig,
): { skills: Skill[]; items: FidelityItem[] } {
  const entries = COMPAT_PROVIDER_ORDER
    .filter((provider) => compat.providerEnabled(provider))
    .flatMap((provider) =>
      COMPAT_PROVIDERS[provider].skillDirectories.flatMap((location) => importSkillsFromLocation(rootDir, location))
    );

  const duplicates = new Set(duplicatedEntries(entries));
  const items: FidelityItem[] = [];
  for (const entry of entries) {
    if (duplicates.has(entry)) {
      items.push(fidelityItem("skill", entry.skill.name, "lossy", DUPLICATE_SKILL_REASON));
    }
    if (entry.unsupportedFields.length > 0) {
      items.push(fidelityItem(
        "skill",
        entry.skill.name,
        "lossy",
        `unsupported skill frontmatter fields have no canonical representation: ${entry.unsupportedFields.join(", ")}`,
      ));
    }
  }

  return { skills: entries.map((entry) => entry.skill), items };
}
