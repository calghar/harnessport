import * as fs from "node:fs";
import * as path from "node:path";
import type { FidelityItem, McpServer } from "../schema.js";
import type { WriteContext } from "../utils.js";
import {
  getRecord,
  getString,
  getStringArray,
  getStringRecord,
  readJsonAs,
  writeMergedJsonObject,
} from "../utils.js";

export interface DevinExportPart {
  files: string[];
  items: FidelityItem[];
}

export type DevinProviderEnabled = (provider: string) => boolean;

type SourceSchema = "native" | "mcpServers" | "opencode" | "zed";

interface SourceSpec {
  readonly segments: readonly string[];
  readonly source: string;
  readonly schema: SourceSchema;
  readonly local: boolean;
  readonly provider?: string;
}

interface ServerCandidate {
  readonly name: string;
  readonly source: string;
  readonly server?: McpServer;
  readonly items: readonly FidelityItem[];
}

const DEVIN_DIR = ".devin";
const LEGACY_COGNITION_DIR = ".cognition";
const MCP_CONFIG_FILE = "mcp_config.json";

const CANONICAL_ENV_REFERENCE = /\$\{([A-Za-z_]\w*)\}/g;
const DEVIN_ENV_REFERENCE = /\$\{env:([A-Za-z_]\w*)\}/g;
const DEVIN_ENV_LITERAL = /\$\{env:[A-Za-z_]\w*\}/;
const DEVIN_FILE_REFERENCE = /\$\{file:[^}]+\}/;
const SENSITIVE_KEY = /token|secret|password|api_key|apikey|authorization/i;

const SECRET_FILTERED_OBJECT_KEYS = ["env", "headers"] as const;
const OAUTH_FIELDS = new Set([
  "oauthClientId",
  "oauthClientSecret",
  "oauthResource",
  "oauthScopes",
]);

const NATIVE_REPRESENTED_FIELDS = new Set([
  "command",
  "args",
  "env",
  "url",
  "transport",
  "headers",
  "disabled",
]);
const NATIVE_KNOWN_LOSSY_FIELDS = new Set([...OAUTH_FIELDS, "disabledTools"]);

const MCP_SERVERS_REPRESENTED_FIELDS = new Set([
  "type",
  "command",
  "args",
  "env",
  "url",
  "headers",
  "enabled",
  "disabled",
]);
const OPENCODE_REPRESENTED_FIELDS = new Set([
  "type",
  "command",
  "environment",
  "url",
  "headers",
  "enabled",
]);
const ZED_REPRESENTED_FIELDS = new Set(["command", "args", "env", "url", "headers"]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function fidelity(
  phase: FidelityItem["phase"],
  name: string,
  status: FidelityItem["status"],
  reason?: string,
): FidelityItem {
  return { phase, kind: "mcp", name, status, ...(reason !== undefined && { reason }) };
}

function lossyImport(name: string, reason: string): FidelityItem {
  return fidelity("import", name, "lossy", reason);
}

function droppedImport(name: string, reason: string): FidelityItem {
  return fidelity("import", name, "dropped", reason);
}

function directoryExists(rootDir: string, directory: string): boolean {
  try {
    return fs.statSync(path.join(rootDir, directory)).isDirectory();
  } catch {
    return false;
  }
}

function sourceSpec(
  segments: readonly string[],
  schema: SourceSchema,
  local: boolean,
  provider?: string,
): SourceSpec {
  return { segments, source: segments.join("/"), schema, local, ...(provider !== undefined && { provider }) };
}

function nativeSourceSpecs(rootDir: string): SourceSpec[] {
  const directory = directoryExists(rootDir, DEVIN_DIR) ? DEVIN_DIR : LEGACY_COGNITION_DIR;
  return [
    sourceSpec([directory, "config.local.json"], "native", true),
    sourceSpec([directory, "mcp_config.local.json"], "native", true),
    sourceSpec([directory, "config.json"], "native", false),
    sourceSpec([directory, MCP_CONFIG_FILE], "native", false),
  ];
}

function compatibilitySourceSpecs(): SourceSpec[] {
  return [
    sourceSpec([".claude", "settings.local.json"], "mcpServers", true, "claude"),
    sourceSpec([".claude", "settings.json"], "mcpServers", false, "claude"),
    sourceSpec([".mcp.json"], "mcpServers", false, "claude"),
    sourceSpec([".cursor", "mcp.json"], "mcpServers", false, "cursor"),
    sourceSpec(["opencode.json"], "opencode", false, "opencode"),
    sourceSpec([".zed", "settings.json"], "zed", false, "zed"),
  ];
}

function sourceSpecs(rootDir: string): SourceSpec[] {
  return [...nativeSourceSpecs(rootDir), ...compatibilitySourceSpecs()];
}

function readJsonObject(rootDir: string, spec: SourceSpec): Record<string, unknown> | undefined {
  return readJsonAs(path.join(rootDir, ...spec.segments), isRecord);
}

function serverMap(
  json: Record<string, unknown>,
  schema: SourceSchema,
): Record<string, unknown> | undefined {
  const value = schema === "opencode"
    ? json.mcp
    : schema === "zed"
      ? json.context_servers
      : json.mcpServers;
  return isRecord(value) ? value : undefined;
}

function sensitiveOmissionItem(serverName: string, objectKey: string, key: string): FidelityItem {
  return lossyImport(
    serverName,
    `local override omitted sensitive ${objectKey} key "${key}"; the value was not imported`,
  );
}

function omitSensitiveEntries(
  serverName: string,
  objectKey: "env" | "headers",
  value: unknown,
): { value?: Record<string, unknown>; items: FidelityItem[] } {
  if (!isRecord(value)) return { items: [] };
  const entries = Object.entries(value);
  const safeEntries = entries.filter(([key]) => !SENSITIVE_KEY.test(key));
  const items = entries
    .filter(([key]) => SENSITIVE_KEY.test(key))
    .map(([key]) => sensitiveOmissionItem(serverName, objectKey, key));
  return { value: Object.fromEntries(safeEntries), items };
}

function sanitizeLocalServer(
  serverName: string,
  config: Record<string, unknown>,
  local: boolean,
): { config: Record<string, unknown>; items: FidelityItem[] } {
  if (!local) return { config, items: [] };

  const nestedResults = SECRET_FILTERED_OBJECT_KEYS.map((objectKey) => ({
    objectKey,
    result: omitSensitiveEntries(serverName, objectKey, config[objectKey]),
  }));
  const nestedOverrides = Object.fromEntries(
    nestedResults.flatMap(({ objectKey, result }) =>
      result.value === undefined ? [] : [[objectKey, result.value]]
    ),
  );
  const withSafeNested = { ...config, ...nestedOverrides };

  const sensitiveOauthFields = [...OAUTH_FIELDS].filter(
    (key) => Object.hasOwn(withSafeNested, key) && SENSITIVE_KEY.test(key),
  );
  const withoutSensitiveOauth = Object.fromEntries(
    Object.entries(withSafeNested).filter(([key]) => !sensitiveOauthFields.includes(key)),
  );
  const oauthItems = sensitiveOauthFields.map((key) =>
    sensitiveOmissionItem(serverName, "OAuth field", key)
  );

  return {
    config: withoutSensitiveOauth,
    items: [...nestedResults.flatMap(({ result }) => result.items), ...oauthItems],
  };
}

function unsupportedFieldItems(
  serverName: string,
  source: string,
  config: Record<string, unknown>,
  representedFields: ReadonlySet<string>,
  knownLossyFields: ReadonlySet<string> = new Set(),
): FidelityItem[] {
  const presentKnownLossy = [...knownLossyFields].filter((key) => Object.hasOwn(config, key));
  const unknown = Object.keys(config).filter(
    (key) => !representedFields.has(key) && !knownLossyFields.has(key),
  );
  const items: FidelityItem[] = [];
  if (presentKnownLossy.length > 0) {
    items.push(lossyImport(
      serverName,
      `Devin MCP field(s) ${presentKnownLossy.map((key) => `"${key}"`).join(", ")} in ${source} have no canonical representation and were not imported`,
    ));
  }
  if (unknown.length > 0) {
    items.push(lossyImport(
      serverName,
      `MCP field(s) ${unknown.map((key) => `"${key}"`).join(", ")} in ${source} have no canonical representation and were not imported`,
    ));
  }
  return items;
}

function hasFileReference(value: unknown): boolean {
  return typeof value === "string" && DEVIN_FILE_REFERENCE.test(value);
}

function fileReferenceLocations(config: Record<string, unknown>): string[] {
  const locations: string[] = [];
  for (const key of ["command", "url"]) {
    if (hasFileReference(config[key])) locations.push(key);
  }
  getStringArray(config, "args")?.forEach((arg, index) => {
    if (hasFileReference(arg)) locations.push(`args[${index}]`);
  });
  for (const objectKey of SECRET_FILTERED_OBJECT_KEYS) {
    const nested = getRecord(config, objectKey);
    if (!nested) continue;
    for (const [key, value] of Object.entries(nested)) {
      if (hasFileReference(value)) locations.push(`${objectKey}.${key}`);
    }
  }
  return locations;
}

function fileReferenceItems(
  serverName: string,
  source: string,
  config: Record<string, unknown>,
): FidelityItem[] {
  const locations = fileReferenceLocations(config);
  if (locations.length === 0) return [];
  return [lossyImport(
    serverName,
    `Devin file interpolation in ${source} at ${locations.join(", ")} has no canonical representation`,
  )];
}

function translateDevinReferences(value: string): string {
  return value.replaceAll(DEVIN_ENV_REFERENCE, "${$1}");
}

function translateDevinRecord(record: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key, translateDevinReferences(value)]),
  );
}

function serverWithOptionalFields(server: McpServer, fields: Partial<McpServer>): McpServer {
  return { ...server, ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) };
}

function parseNativeServer(
  name: string,
  rawConfig: Record<string, unknown>,
  source: string,
  local: boolean,
): ServerCandidate {
  const sanitized = sanitizeLocalServer(name, rawConfig, local);
  const config = sanitized.config;
  const parseItems = [
    ...sanitized.items,
    ...unsupportedFieldItems(name, source, config, NATIVE_REPRESENTED_FIELDS, NATIVE_KNOWN_LOSSY_FIELDS),
    ...fileReferenceItems(name, source, config),
  ];

  const transport = getString(config, "transport");
  if (transport === "sse") {
    return {
      name,
      source,
      items: [
        ...parseItems,
        droppedImport(name, `server "${name}" in ${source} uses SSE transport, which the canonical schema cannot represent`),
      ],
    };
  }

  const transportItems = transport !== undefined && transport !== "http" && transport !== "stdio"
    ? [lossyImport(name, `unknown MCP transport "${transport}" in ${source} cannot be represented exactly`)]
    : [];
  const url = getString(config, "url");
  const type = transport === "stdio" ? "stdio" : transport === "http" || url !== undefined ? "http" : "stdio";
  const env = getStringRecord(config, "env");
  const headers = getStringRecord(config, "headers");
  const server = serverWithOptionalFields(
    { name, type },
    {
      command: type === "stdio" ? getString(config, "command") : undefined,
      args: type === "stdio" ? getStringArray(config, "args") : undefined,
      env: type === "stdio" && env !== undefined ? translateDevinRecord(env) : undefined,
      url: type === "http" ? url : undefined,
      headers: type === "http" && headers !== undefined ? translateDevinRecord(headers) : undefined,
      enabled: config.disabled !== true,
    },
  );

  return { name, source, server, items: [...parseItems, ...transportItems] };
}

function parseMcpServersEntry(
  name: string,
  rawConfig: Record<string, unknown>,
  source: string,
  local: boolean,
): ServerCandidate {
  const sanitized = sanitizeLocalServer(name, rawConfig, local);
  const config = sanitized.config;
  const typeValue = getString(config, "type");
  const parseItems = [
    ...sanitized.items,
    ...unsupportedFieldItems(name, source, config, MCP_SERVERS_REPRESENTED_FIELDS),
  ];

  if (typeValue === "sse") {
    return {
      name,
      source,
      items: [
        ...parseItems,
        droppedImport(name, `server "${name}" in ${source} uses SSE transport, which the canonical schema cannot represent`),
      ],
    };
  }

  const url = getString(config, "url");
  const type = url !== undefined || typeValue === "http" ? "http" : "stdio";
  const enabled = typeof config.enabled === "boolean"
    ? config.enabled
    : config.disabled === true
      ? false
      : undefined;
  const server = serverWithOptionalFields(
    { name, type },
    {
      command: getString(config, "command"),
      args: getStringArray(config, "args"),
      env: getStringRecord(config, "env"),
      url,
      headers: getStringRecord(config, "headers"),
      enabled,
    },
  );
  const typeItems = typeValue !== undefined && !["http", "stdio", "sse"].includes(typeValue)
    ? [lossyImport(name, `unknown MCP type "${typeValue}" in ${source} cannot be represented exactly`)]
    : [];

  return { name, source, server, items: [...parseItems, ...typeItems] };
}

function parseOpenCodeEntry(
  name: string,
  config: Record<string, unknown>,
  source: string,
): ServerCandidate {
  const typeValue = getString(config, "type");
  const parseItems = unsupportedFieldItems(name, source, config, OPENCODE_REPRESENTED_FIELDS);

  if (typeValue === "sse") {
    return {
      name,
      source,
      items: [
        ...parseItems,
        droppedImport(name, `server "${name}" in ${source} uses SSE transport, which the canonical schema cannot represent`),
      ],
    };
  }

  const url = getString(config, "url");
  const type = typeValue === "remote" || (typeValue === undefined && url !== undefined) ? "http" : "stdio";
  const commandValue = config.command;
  const commandParts = Array.isArray(commandValue)
    ? commandValue.filter((part): part is string => typeof part === "string")
    : [];
  const stringCommandItems = typeof commandValue === "string"
    ? [lossyImport(name, `OpenCode string command for server "${name}" in ${source} was imported as one executable with no args`)]
    : [];
  const typeItems = typeValue !== undefined && !["local", "remote", "sse"].includes(typeValue)
    ? [lossyImport(name, `unknown OpenCode MCP type "${typeValue}" in ${source} cannot be represented exactly`)]
    : [];
  const server = serverWithOptionalFields(
    { name, type },
    {
      command: typeof commandValue === "string" ? commandValue : commandParts[0],
      args: typeof commandValue === "string"
        ? []
        : commandParts.length > 0
          ? commandParts.slice(1)
          : undefined,
      env: getStringRecord(config, "environment"),
      url,
      headers: getStringRecord(config, "headers"),
      enabled: typeof config.enabled === "boolean" ? config.enabled : undefined,
    },
  );

  return { name, source, server, items: [...parseItems, ...stringCommandItems, ...typeItems] };
}

function parseZedEntry(
  name: string,
  config: Record<string, unknown>,
  source: string,
): ServerCandidate {
  const parseItems = unsupportedFieldItems(name, source, config, ZED_REPRESENTED_FIELDS);
  const url = getString(config, "url");
  const type = url !== undefined ? "http" : "stdio";
  const server = serverWithOptionalFields(
    { name, type },
    {
      command: type === "stdio" ? getString(config, "command") : undefined,
      args: type === "stdio" ? getStringArray(config, "args") : undefined,
      env: type === "stdio" ? getStringRecord(config, "env") : undefined,
      url,
      headers: type === "http" ? getStringRecord(config, "headers") : undefined,
    },
  );
  return { name, source, server, items: parseItems };
}

function parseServerEntry(
  name: string,
  config: Record<string, unknown>,
  spec: SourceSpec,
): ServerCandidate {
  if (spec.schema === "native") return parseNativeServer(name, config, spec.source, spec.local);
  if (spec.schema === "mcpServers") return parseMcpServersEntry(name, config, spec.source, spec.local);
  if (spec.schema === "opencode") return parseOpenCodeEntry(name, config, spec.source);
  return parseZedEntry(name, config, spec.source);
}

function parseSource(rootDir: string, spec: SourceSpec): ServerCandidate[] {
  const json = readJsonObject(rootDir, spec);
  if (!json) return [];
  const servers = serverMap(json, spec.schema);
  if (!servers) return [];
  return Object.entries(servers).map(([name, value]) => {
    if (!isRecord(value)) {
      return {
        name,
        source: spec.source,
        items: [droppedImport(name, `server "${name}" in ${spec.source} is not a JSON object`)],
      };
    }
    return parseServerEntry(name, value, spec);
  });
}

function shadowedItem(candidate: ServerCandidate, winner: ServerCandidate): FidelityItem {
  return lossyImport(
    candidate.name,
    `server "${candidate.name}" in ${candidate.source} is shadowed by the winning definition of "${winner.name}" in ${winner.source}`,
  );
}

function mergeByPrecedence(candidates: readonly ServerCandidate[]): {
  servers: McpServer[];
  items: FidelityItem[];
} {
  const winners = new Map<string, ServerCandidate>();
  const items: FidelityItem[] = [];
  for (const candidate of candidates) {
    items.push(...candidate.items);
    const winner = winners.get(candidate.name);
    if (winner) {
      items.push(shadowedItem(candidate, winner));
    } else {
      winners.set(candidate.name, candidate);
    }
  }
  return {
    servers: [...winners.values()].flatMap((candidate) => candidate.server ? [candidate.server] : []),
    items,
  };
}

function providerAllowed(spec: SourceSpec, providerEnabled?: DevinProviderEnabled): boolean {
  return spec.provider === undefined || (providerEnabled?.(spec.provider) ?? true);
}

export function importDevinMcp(
  rootDir: string,
  options: { providerEnabled?: DevinProviderEnabled } = {},
): { servers: McpServer[]; items: FidelityItem[] } {
  const candidates = sourceSpecs(rootDir)
    .filter((spec) => providerAllowed(spec, options.providerEnabled))
    .flatMap((spec) => parseSource(rootDir, spec));
  return mergeByPrecedence(candidates);
}

function translateToDevin(value: string): string {
  return value.replaceAll(CANONICAL_ENV_REFERENCE, "${env:$1}");
}

function translateRecordToDevin(record: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key, translateToDevin(value)]),
  );
}

function hasLiteralDevinReference(server: McpServer): boolean {
  return [...Object.values(server.env ?? {}), ...Object.values(server.headers ?? {})]
    .some((value) => DEVIN_ENV_LITERAL.test(value));
}

function buildExportEntry(server: McpServer): Record<string, unknown> {
  if (server.type === "http") {
    return {
      ...(server.url !== undefined && { url: server.url }),
      transport: "http",
      ...(server.headers !== undefined && { headers: translateRecordToDevin(server.headers) }),
      ...(server.enabled === false && { disabled: true }),
    };
  }
  return {
    ...(server.command !== undefined && { command: server.command }),
    ...(server.args !== undefined && { args: server.args }),
    ...(server.env !== undefined && { env: translateRecordToDevin(server.env) }),
    ...(server.enabled === false && { disabled: true }),
  };
}

function uniqueExportServers(servers: readonly McpServer[]): {
  servers: McpServer[];
  items: FidelityItem[];
} {
  const seen = new Set<string>();
  const unique: McpServer[] = [];
  const items: FidelityItem[] = [];
  for (const server of servers) {
    if (seen.has(server.name)) {
      items.push(fidelity(
        "export",
        server.name,
        "lossy",
        `duplicate MCP server name "${server.name}" cannot be represented twice in .devin/mcp_config.json; the first definition was written`,
      ));
    } else {
      seen.add(server.name);
      unique.push(server);
    }
  }
  return { servers: unique, items };
}

export function exportDevinMcp(
  rootDir: string,
  servers: McpServer[],
  ctx: WriteContext,
): DevinExportPart {
  if (servers.length === 0) return { files: [], items: [] };

  const { servers: uniqueServers, items: duplicateItems } = uniqueExportServers(servers);
  const entries = Object.fromEntries(
    uniqueServers.map((server) => [server.name, buildExportEntry(server)]),
  );
  const filePath = path.join(rootDir, DEVIN_DIR, MCP_CONFIG_FILE);
  const written = writeMergedJsonObject(filePath, { mcpServers: entries }, ctx, "mcp");
  const serverItems = uniqueServers.map((server) => fidelity(
    "export",
    server.name,
    hasLiteralDevinReference(server) ? "lossy" : "exact",
    hasLiteralDevinReference(server)
      ? `literal \${env:VAR} interpolation in server "${server.name}" cannot be distinguished from Devin environment interpolation`
      : undefined,
  ));

  return {
    files: written ? [filePath] : [],
    items: [...duplicateItems, ...serverItems],
  };
}
