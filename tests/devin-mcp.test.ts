import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { exportDevinMcp, importDevinMcp } from "../src/converters/devin-mcp.js";
import type { FidelityItem, McpServer } from "../src/schema.js";
import { newWriteContext } from "../src/utils.js";

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "harnessport-devin-mcp-"));
}

function writeJson(root: string, relativePath: string, value: unknown): void {
  const filePath = path.join(root, ...relativePath.split("/"));
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function readJson(root: string, relativePath: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(root, ...relativePath.split("/")), "utf-8")) as Record<string, unknown>;
}

function mcpEntries(root: string): Record<string, Record<string, unknown>> {
  const json = readJson(root, ".devin/mcp_config.json");
  return json.mcpServers as Record<string, Record<string, unknown>>;
}

function exportServers(servers: McpServer[], root = tmpDir()) {
  const result = exportDevinMcp(root, servers, newWriteContext());
  return { root, result, entries: mcpEntries(root) };
}

function itemFor(items: readonly FidelityItem[], name: string, status?: FidelityItem["status"]) {
  return items.find((item) =>
    item.kind === "mcp" && item.name === name && (status === undefined || item.status === status)
  );
}

describe("Devin MCP export", () => {
  it("writes an HTTP server with Devin keys and no type key", () => {
    const { entries } = exportServers([
      { name: "docs", type: "http", url: "https://x.example/mcp" },
    ]);
    expect(entries.docs.url).toBe("https://x.example/mcp");
    expect(entries.docs.transport).toBe("http");
    expect(entries.docs).not.toHaveProperty("type");
  });

  it("translates environment interpolation and reports exact", () => {
    const { entries, result } = exportServers([
      { name: "api", type: "stdio", command: "run", env: { TOKEN: "${TOKEN}" } },
    ]);
    expect((entries.api.env as Record<string, string>).TOKEN).toBe("${env:TOKEN}");
    expect(itemFor(result.items, "api")?.status).toBe("exact");
  });

  it("leaves a literal Devin marker unchanged and reports lossy", () => {
    const { entries, result } = exportServers([
      { name: "api", type: "stdio", command: "run", env: { TOKEN: "${env:TOKEN}" } },
    ]);
    expect((entries.api.env as Record<string, string>).TOKEN).toBe("${env:TOKEN}");
    expect(itemFor(result.items, "api")?.status).toBe("lossy");
  });

  it("writes disabled state and translates header interpolation", () => {
    const { entries } = exportServers([
      {
        name: "docs",
        type: "http",
        url: "https://x.example/mcp",
        headers: { AUTH: "Bearer ${TOKEN}" },
        enabled: false,
      },
    ]);
    expect(entries.docs.disabled).toBe(true);
    expect((entries.docs.headers as Record<string, string>).AUTH).toBe("Bearer ${env:TOKEN}");
  });

  it("preserves unrelated top-level keys in the existing JSON object", () => {
    const root = tmpDir();
    writeJson(root, ".devin/mcp_config.json", {
      unrelated: { keep: true },
      mcpServers: { old: { command: "old" } },
    });
    exportServers([{ name: "api", type: "stdio", command: "run" }], root);
    const json = readJson(root, ".devin/mcp_config.json");
    expect(json.unrelated).toEqual({ keep: true });
    expect(json.mcpServers).toEqual({ api: { command: "run" } });
  });
});

describe("Devin native MCP import", () => {
  it("uses the effective native order and replaces a same-named server as a whole", () => {
    const root = tmpDir();
    writeJson(root, ".devin/mcp_config.json", {
      mcpServers: { api: { command: "dedicated", args: ["project"], env: { PUBLIC: "project" } } },
    });
    writeJson(root, ".devin/config.json", {
      mcpServers: { api: { command: "legacy", args: ["config"] } },
    });
    writeJson(root, ".devin/mcp_config.local.json", {
      mcpServers: { api: { command: "local-dedicated" } },
    });
    writeJson(root, ".devin/config.local.json", {
      mcpServers: { api: { command: "local-config" } },
    });
    const imported = importDevinMcp(root);
    expect(imported.servers).toHaveLength(1);
    expect(imported.servers[0].command).toBe("local-config");
    expect(imported.servers[0].args).toBeUndefined();
    expect(imported.servers[0].env).toBeUndefined();
  });

  it("migrates a legacy project config key over the same-scope dedicated config", () => {
    const root = tmpDir();
    writeJson(root, ".devin/mcp_config.json", {
      mcpServers: { api: { command: "dedicated" } },
    });
    writeJson(root, ".devin/config.json", {
      mcpServers: { api: { command: "legacy" } },
    });
    expect(importDevinMcp(root).servers[0].command).toBe("legacy");
  });

  it("uses legacy cognition files only when no Devin directory exists", () => {
    const cognitionOnly = tmpDir();
    writeJson(cognitionOnly, ".cognition/config.json", {
      mcpServers: { api: { command: "cognition" } },
    });
    expect(importDevinMcp(cognitionOnly).servers[0].command).toBe("cognition");

    const both = tmpDir();
    fs.mkdirSync(path.join(both, ".devin"));
    writeJson(both, ".cognition/config.json", {
      mcpServers: { api: { command: "cognition" } },
    });
    writeJson(both, ".devin/mcp_config.json", {
      mcpServers: { api: { command: "devin" } },
    });
    expect(importDevinMcp(both).servers[0].command).toBe("devin");
  });

  it("imports a native server without disabled as enabled true and disabled true as false", () => {
    const root = tmpDir();
    writeJson(root, ".devin/mcp_config.json", {
      mcpServers: {
        enabledByDefault: { command: "run" },
        explicitlyDisabled: { command: "run", disabled: true },
      },
    });
    const servers = importDevinMcp(root).servers;
    expect(servers.find((server) => server.name === "enabledByDefault")?.enabled).toBe(true);
    expect(servers.find((server) => server.name === "explicitlyDisabled")?.enabled).toBe(false);
  });

  it("imports disabled state, URL-without-transport as HTTP, and Devin env references", () => {
    const root = tmpDir();
    writeJson(root, ".devin/mcp_config.json", {
      mcpServers: {
        docs: {
          url: "https://x.example/mcp",
          disabled: true,
          headers: { AUTH: "Bearer ${env:TOKEN}" },
        },
      },
    });
    const [server] = importDevinMcp(root).servers;
    expect(server.type).toBe("http");
    expect(server.enabled).toBe(false);
    expect(server.headers?.AUTH).toBe("Bearer ${TOKEN}");
  });

  it("drops SSE servers", () => {
    const root = tmpDir();
    writeJson(root, ".devin/mcp_config.json", {
      mcpServers: { events: { url: "https://x.example/sse", transport: "sse" } },
    });
    const imported = importDevinMcp(root);
    expect(imported.servers).toEqual([]);
    expect(itemFor(imported.items, "events", "dropped")).toBeDefined();
  });

  it("reports known, unknown, and file-interpolation fields as lossy", () => {
    const root = tmpDir();
    writeJson(root, ".devin/mcp_config.json", {
      mcpServers: {
        api: {
          command: "run",
          disabledTools: ["x"],
          customField: true,
          env: { TOKEN: "${env:TOKEN}", FILE_REF: "${file:/tmp/token}" },
        },
      },
    });
    const imported = importDevinMcp(root);
    expect(imported.servers[0].env?.TOKEN).toBe("${TOKEN}");
    const lossy = imported.items.filter((item) => item.status === "lossy").map((item) => item.reason ?? "").join("\n");
    expect(lossy).toContain("disabledTools");
    expect(lossy).toContain("customField");
    expect(lossy).toContain("env.FILE_REF");
    expect(lossy).not.toContain("/tmp/token");
  });
});

describe("Devin compatibility MCP import", () => {
  it("imports an OpenCode local server exactly as the compatibility schema states", () => {
    const root = tmpDir();
    writeJson(root, "opencode.json", {
      mcp: {
        api: {
          type: "local",
          command: ["run", "serve"],
          environment: { TOKEN: "${TOKEN}" },
          enabled: false,
        },
      },
    });
    const [server] = importDevinMcp(root).servers;
    expect(server).toEqual({
      name: "api",
      type: "stdio",
      command: "run",
      args: ["serve"],
      env: { TOKEN: "${TOKEN}" },
      headers: undefined,
      url: undefined,
      enabled: false,
    });
  });

  it("imports an OpenCode string command as one executable and reports lossy", () => {
    const root = tmpDir();
    writeJson(root, "opencode.json", {
      mcp: { api: { type: "local", command: "run serve" } },
    });
    const imported = importDevinMcp(root);
    expect(imported.servers[0].command).toBe("run serve");
    expect(imported.servers[0].args).toEqual([]);
    expect(itemFor(imported.items, "api", "lossy")?.reason).toContain("string command");
  });

  it("imports a Zed URL server", () => {
    const root = tmpDir();
    writeJson(root, ".zed/settings.json", {
      context_servers: { api: { url: "https://x.example/mcp" } },
    });
    const [server] = importDevinMcp(root).servers;
    expect(server.type).toBe("http");
    expect(server.url).toBe("https://x.example/mcp");
  });

  it("drops a compatibility SSE server", () => {
    const root = tmpDir();
    writeJson(root, ".mcp.json", {
      mcpServers: { events: { type: "sse", url: "https://x.example/sse" } },
    });
    const imported = importDevinMcp(root);
    expect(imported.servers).toEqual([]);
    expect(itemFor(imported.items, "events", "dropped")).toBeDefined();
  });
});

describe("Devin MCP cross-source precedence", () => {
  it("uses first-definition-wins and reports the shadowed Cursor definition", () => {
    const root = tmpDir();
    writeJson(root, ".mcp.json", {
      mcpServers: { api: { command: "claude-command" } },
    });
    writeJson(root, ".cursor/mcp.json", {
      mcpServers: { api: { command: "cursor-command" } },
    });
    const imported = importDevinMcp(root);
    expect(imported.servers[0].command).toBe("claude-command");
    const shadowed = itemFor(imported.items, "api", "lossy");
    expect(shadowed?.reason).toContain(".cursor/mcp.json");
    expect(shadowed?.reason).toContain(".mcp.json");
  });

  it("skips a disabled provider so it cannot win", () => {
    const root = tmpDir();
    writeJson(root, ".mcp.json", {
      mcpServers: { api: { command: "claude-command" } },
    });
    writeJson(root, ".cursor/mcp.json", {
      mcpServers: { api: { command: "cursor-command" } },
    });
    const imported = importDevinMcp(root, {
      providerEnabled: (provider) => provider !== "claude",
    });
    expect(imported.servers[0].command).toBe("cursor-command");
  });

  it("defaults providers to enabled when no predicate is supplied", () => {
    const root = tmpDir();
    writeJson(root, ".mcp.json", {
      mcpServers: { api: { command: "claude-command" } },
    });
    expect(importDevinMcp(root).servers[0].command).toBe("claude-command");
  });
});

describe("Devin MCP local secret filtering", () => {
  it("omits sensitive local env values, preserves safe siblings, and never reports the value", () => {
    const secret = "super-secret-value";
    const root = tmpDir();
    writeJson(root, ".devin/mcp_config.local.json", {
      mcpServers: {
        github: {
          command: "run",
          env: { GITHUB_TOKEN: secret, PUBLIC: "yes" },
        },
      },
    });
    const imported = importDevinMcp(root);
    expect(imported.servers[0].env).toEqual({ PUBLIC: "yes" });
    const reasons = imported.items.map((item) => item.reason ?? "").join("\n");
    expect(reasons).toContain("GITHUB_TOKEN");
    expect(JSON.stringify(imported)).not.toContain(secret);
  });

  it("omits sensitive Claude settings.local values", () => {
    const root = tmpDir();
    writeJson(root, ".claude/settings.local.json", {
      mcpServers: {
        github: { command: "run", env: { GITHUB_TOKEN: "super-secret-value" } },
      },
    });
    const imported = importDevinMcp(root);
    expect(imported.servers[0].env?.GITHUB_TOKEN).toBeUndefined();
  });

  it("preserves values in shared project files", () => {
    const secret = "super-secret-value";
    const root = tmpDir();
    writeJson(root, ".devin/mcp_config.json", {
      mcpServers: {
        github: { command: "run", env: { GITHUB_TOKEN: secret } },
      },
    });
    expect(importDevinMcp(root).servers[0].env?.GITHUB_TOKEN).toBe(secret);
  });
});
