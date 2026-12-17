import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  exportDevinPermissions,
  importDevinPermissions,
} from "../src/converters/devin-permissions.js";
import type { FidelityItem, PermissionAction, PermissionEntry } from "../src/schema.js";
import { newWriteContext } from "../src/utils.js";

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "harnessport-devin-perms-"));
}

function writeJson(rootDir: string, relativePath: string, value: unknown): void {
  const filePath = path.join(rootDir, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function readJson(filePath: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(filePath, "utf-8")) as Record<string, unknown>;
}

function permissionList(
  rootDir: string,
  action: PermissionAction,
  relativePath = path.join(".devin", "config.json"),
): unknown[] {
  const filePath = path.join(rootDir, relativePath);
  if (!fs.existsSync(filePath)) return [];
  const json = readJson(filePath);
  const permissions = json.permissions as Record<string, unknown> | undefined;
  const entries = permissions?.[action];
  return Array.isArray(entries) ? entries : [];
}

function perm(tool: string, pattern: string, action: PermissionAction): PermissionEntry {
  return { tool, pattern, action };
}

function exportPermissions(
  rootDir: string,
  permissions: PermissionEntry[],
  options: { exportedMcpServers?: boolean } = {},
) {
  const ctx = newWriteContext();
  const result = exportDevinPermissions(rootDir, permissions, ctx, options);
  return { ...result, ctxItems: ctx.items };
}

function permissionItems(items: FidelityItem[], name: string): FidelityItem[] {
  return items.filter((item) => item.kind === "permission" && item.name === name);
}

describe("Devin permission import grammar", () => {
  it("parses bare documented tools", () => {
    const dir = tmpDir();
    writeJson(dir, path.join(".devin", "config.json"), {
      permissions: { allow: ["exec", "read", "edit", "grep", "glob"] },
    });

    const result = importDevinPermissions(dir);
    expect(result.permissions).toEqual([
      { tool: "Bash", pattern: "*", action: "allow" },
      { tool: "Read", pattern: "*", action: "allow" },
      { tool: "Edit", pattern: "*", action: "allow" },
      { tool: "Grep", pattern: "*", action: "allow" },
      { tool: "Glob", pattern: "*", action: "allow" },
    ]);
  });

  it("parses Exec, Read, Fetch, and MCP forms", () => {
    const dir = tmpDir();
    writeJson(dir, path.join(".devin", "config.json"), {
      permissions: {
        deny: ["Exec(git push)", "Exec(*)", "Read(src/**)", "Fetch(domain:evil.test)"],
        ask: ["mcp__github__create_issue", "mcp__github__*", "mcp__*"],
      },
    });

    const result = importDevinPermissions(dir);
    expect(result.permissions).toEqual(expect.arrayContaining([
      { tool: "Bash", pattern: "git push:*", action: "deny" },
      { tool: "Bash", pattern: "*", action: "deny" },
      { tool: "Read", pattern: "src/**", action: "deny" },
      { tool: "WebFetch", pattern: "domain:evil.test", action: "deny" },
      { tool: "mcp__github__create_issue", pattern: "*", action: "ask" },
      { tool: "mcp__github__*", pattern: "*", action: "ask" },
      { tool: "mcp__*", pattern: "*", action: "ask" },
    ]));
  });

  it("expands Write scopes and normalizes exact recursive globs", () => {
    const dir = tmpDir();
    writeJson(dir, path.join(".devin", "config.json"), {
      permissions: { allow: ["Write(**)"], deny: ["Write(.env*)", "Read(**)"] },
    });

    const result = importDevinPermissions(dir);
    expect(result.permissions).toEqual(expect.arrayContaining([
      { tool: "Edit", pattern: "*", action: "allow" },
      { tool: "Write", pattern: "*", action: "allow" },
      { tool: "Edit", pattern: ".env*", action: "deny" },
      { tool: "Write", pattern: ".env*", action: "deny" },
      { tool: "Read", pattern: "*", action: "deny" },
    ]));
  });

  it("drops unsupported forms with reasons", () => {
    const dir = tmpDir();
    writeJson(dir, path.join(".devin", "config.json"), {
      permissions: { allow: ["write", "web_search", "Unknown(x)", "Exec()"] },
    });

    const result = importDevinPermissions(dir);
    expect(result.permissions).toEqual([]);
    expect(result.items.filter((item) => item.status === "dropped")).toHaveLength(4);
    expect(result.items.every((item) => item.reason !== undefined && item.reason.length > 0)).toBe(true);
  });

  it("uses legacy cognition config only when .devin is absent", () => {
    const dir = tmpDir();
    writeJson(dir, path.join(".cognition", "config.json"), {
      permissions: { deny: ["Exec(rm)"] },
    });
    expect(importDevinPermissions(dir).permissions).toEqual([
      { tool: "Bash", pattern: "rm:*", action: "deny" },
    ]);

    writeJson(dir, path.join(".devin", "config.json"), {
      permissions: { allow: ["read"] },
    });
    expect(importDevinPermissions(dir).permissions).toEqual([
      { tool: "Read", pattern: "*", action: "allow" },
    ]);
  });
});

describe("Devin permission import precedence", () => {
  it("imports project-local rules first and shadows identical project rules", () => {
    const dir = tmpDir();
    writeJson(dir, path.join(".devin", "config.json"), {
      permissions: { deny: ["Exec(rm)"], allow: ["read"] },
    });
    writeJson(dir, path.join(".devin", "config.local.json"), {
      permissions: { allow: ["Exec(rm)", "grep"] },
    });

    const result = importDevinPermissions(dir);
    expect(result.permissions).toEqual([
      { tool: "Bash", pattern: "rm:*", action: "allow" },
      { tool: "Grep", pattern: "*", action: "allow" },
      { tool: "Read", pattern: "*", action: "allow" },
    ]);
    const shadow = permissionItems(result.items, "Bash(rm:*)").find((item) => item.status === "lossy");
    expect(shadow?.reason).toContain("project-local");
  });

  it("uses normalized Write expansion for project-local shadow detection", () => {
    const dir = tmpDir();
    writeJson(dir, path.join(".devin", "config.json"), {
      permissions: { allow: ["Write(**)"] },
    });
    writeJson(dir, path.join(".devin", "config.local.json"), {
      permissions: { deny: ["edit"] },
    });

    const result = importDevinPermissions(dir);
    expect(result.permissions).toEqual(expect.arrayContaining([
      { tool: "Edit", pattern: "*", action: "deny" },
      { tool: "Write", pattern: "*", action: "allow" },
    ]));
    expect(result.permissions).toHaveLength(2);
    expect(permissionItems(result.items, "Edit(*)").some((item) => item.status === "lossy")).toBe(true);
  });

  it("applies deny over ask over allow within one file", () => {
    const dir = tmpDir();
    writeJson(dir, path.join(".devin", "config.json"), {
      permissions: {
        allow: ["Exec(rm)", "Read(src/*)"],
        ask: ["Exec(rm)", "Read(src/*)"],
        deny: ["Exec(rm)"],
      },
    });

    const result = importDevinPermissions(dir);
    expect(result.permissions).toEqual(expect.arrayContaining([
      { tool: "Read", pattern: "src/*", action: "ask" },
      { tool: "Bash", pattern: "rm:*", action: "deny" },
    ]));
    expect(result.permissions).toHaveLength(2);
    const lossy = result.items.filter((item) => item.status === "lossy");
    expect(lossy).toHaveLength(3);
    expect(lossy.map((item) => item.name)).toEqual(expect.arrayContaining([
      "Bash(rm:*)",
      "Read(src/*)",
    ]));
  });
});

describe("Devin permission export safety", () => {
  it("writes exact Bash forms", () => {
    const dir = tmpDir();
    const result = exportPermissions(dir, [
      perm("Bash", "*", "allow"),
      perm("Bash", "git push:*", "deny"),
    ]);

    expect(permissionList(dir, "allow")).toEqual(["exec"]);
    expect(permissionList(dir, "deny")).toEqual(["Exec(git push)"]);
    expect(result.items.every((item) => item.status === "exact")).toBe(true);
  });

  it("drops a patterned Bash allow instead of broadening it", () => {
    const dir = tmpDir();
    const result = exportPermissions(dir, [perm("Bash", "git push *", "allow")]);

    expect(result.files).toEqual([]);
    expect(permissionItems(result.items, "Bash(git push *)")[0]?.status).toBe("dropped");
    expect(permissionList(dir, "allow")).toEqual([]);
  });

  it("broadens a patterned Bash deny to the first command token", () => {
    const dir = tmpDir();
    const result = exportPermissions(dir, [perm("Bash", "rm -rf *", "deny")]);

    expect(permissionList(dir, "deny")).toEqual(["Exec(rm)"]);
    const item = permissionItems(result.items, "Bash(rm -rf *)")[0];
    expect(item?.status).toBe("lossy");
    expect(item?.reason).toContain("every rm command");
  });

  it("blocks a patterned Bash deny with no identifiable command token", () => {
    const dir = tmpDir();
    const result = exportPermissions(dir, [perm("Bash", "*? -rf", "deny")]);

    expect(permissionItems(result.items, "Bash(*? -rf)")[0]?.status).toBe("blocked");
    expect(result.files).toEqual([]);
  });

  it("never emits bare write or web_search", () => {
    const dir = tmpDir();
    const result = exportPermissions(dir, [
      perm("WebSearch", "*", "allow"),
      perm("WebSearch", "evil", "deny"),
      perm("Write", "src/**", "allow"),
    ]);

    const rawPath = path.join(dir, ".devin", "config.json");
    const raw = fs.existsSync(rawPath) ? fs.readFileSync(rawPath, "utf-8") : "";
    expect(raw).not.toContain("web_search");
    expect(raw).not.toContain('"write"');
    expect(permissionItems(result.items, "WebSearch(*)")[0]?.status).toBe("dropped");
    expect(permissionItems(result.items, "WebSearch(evil)")[0]?.status).toBe("blocked");
    expect(permissionItems(result.items, "Write(src/**)")[0]?.status).toBe("dropped");
  });

  it("maps exact Read, WebFetch, Grep, Glob, and MCP forms", () => {
    const dir = tmpDir();
    exportPermissions(dir, [
      perm("Read", "src/**", "allow"),
      perm("Read", "*", "allow"),
      perm("WebFetch", "domain:github.com", "ask"),
      perm("WebFetch", "*", "deny"),
      perm("Grep", "*", "allow"),
      perm("Glob", "*", "allow"),
      perm("mcp__github__create_issue", "*", "deny"),
      perm("mcp__github__*", "*", "deny"),
      perm("mcp__*", "*", "deny"),
    ]);

    expect(permissionList(dir, "allow")).toEqual(["Read(src/**)", "read", "grep", "glob"]);
    expect(permissionList(dir, "ask")).toEqual(["Fetch(domain:github.com)"]);
    expect(permissionList(dir, "deny")).toEqual([
      "Fetch(*)",
      "mcp__github__create_issue",
      "mcp__github__*",
      "mcp__*",
    ]);
  });

  it("blocks unmappable ask and deny rules", () => {
    const dir = tmpDir();
    const result = exportPermissions(dir, [
      perm("Grep", "src/**", "ask"),
      perm("WebFetch", "evil.test", "deny"),
    ]);

    expect(permissionItems(result.items, "Grep(src/**)")[0]?.status).toBe("blocked");
    expect(permissionItems(result.items, "WebFetch(evil.test)")[0]?.status).toBe("blocked");
    expect(result.files).toEqual([]);
  });
});

describe("Devin permission export case-insensitive canonical tools", () => {
  it("writes Exec(npm run) exactly for a lowercase bash prefix rule", () => {
    const dir = tmpDir();
    const result = exportPermissions(dir, [perm("bash", "npm run:*", "allow")]);

    expect(permissionList(dir, "allow")).toEqual(["Exec(npm run)"]);
    expect(permissionItems(result.items, "bash(npm run:*)")[0]?.status).toBe("exact");
  });

  it("writes bare exec exactly for a mixed-case Bash star rule", () => {
    const dir = tmpDir();
    const result = exportPermissions(dir, [perm("BASH", "*", "deny")]);

    expect(permissionList(dir, "deny")).toEqual(["exec"]);
    expect(permissionItems(result.items, "BASH(*)")[0]?.status).toBe("exact");
  });

  it("combines a lowercase edit/write pair into one Write scope", () => {
    const dir = tmpDir();
    const result = exportPermissions(dir, [
      perm("edit", "src/**", "allow"),
      perm("write", "src/**", "allow"),
    ]);

    expect(permissionList(dir, "allow")).toEqual(["Write(src/**)"]);
    expect(permissionItems(result.items, "edit(src/**)")[0]?.status).toBe("exact");
    expect(permissionItems(result.items, "write(src/**)")[0]?.status).toBe("exact");
  });

  it("combines a mixed-case Edit with a lowercase write pair", () => {
    const dir = tmpDir();
    const result = exportPermissions(dir, [
      perm("Edit", "src/**", "deny"),
      perm("write", "src/**", "deny"),
    ]);

    expect(permissionList(dir, "deny")).toEqual(["Write(src/**)"]);
    expect(permissionItems(result.items, "Edit(src/**)")[0]?.status).toBe("exact");
    expect(permissionItems(result.items, "write(src/**)")[0]?.status).toBe("exact");
  });

  it("does not case-fold mcp tool names", () => {
    const dir = tmpDir();
    const result = exportPermissions(dir, [perm("MCP__github__create_issue", "*", "deny")]);

    expect(permissionList(dir, "deny")).toEqual([]);
    expect(permissionItems(result.items, "MCP__github__create_issue(*)")[0]?.status).toBe("blocked");
  });
});

describe("Devin scoped write export combination", () => {
  it("combines a matching same-action Edit and Write pair once", () => {
    const dir = tmpDir();
    const result = exportPermissions(dir, [
      perm("Edit", "src/**", "allow"),
      perm("Write", "src/**", "allow"),
    ]);

    expect(permissionList(dir, "allow")).toEqual(["Write(src/**)"]);
    expect(permissionItems(result.items, "Edit(src/**)")[0]?.status).toBe("exact");
    expect(permissionItems(result.items, "Write(src/**)")[0]?.status).toBe("exact");
  });

  it("writes a star pair as recursive Write(**), never bare write", () => {
    const dir = tmpDir();
    exportPermissions(dir, [perm("Edit", "*", "allow"), perm("Write", "*", "allow")]);

    expect(permissionList(dir, "allow")).toEqual(["Write(**)"]);
    const raw = fs.readFileSync(path.join(dir, ".devin", "config.json"), "utf-8");
    expect(raw).not.toContain('"write"');
  });

  it("broadens a singleton scoped Edit deny", () => {
    const dir = tmpDir();
    const result = exportPermissions(dir, [perm("Edit", ".env*", "deny")]);

    expect(permissionList(dir, "deny")).toEqual(["Write(.env*)"]);
    expect(permissionItems(result.items, "Edit(.env*)")[0]?.status).toBe("lossy");
  });

  it("normalizes a singleton Write(*) deny to Write(**)", () => {
    const dir = tmpDir();
    const result = exportPermissions(dir, [perm("Write", "*", "deny")]);

    expect(permissionList(dir, "deny")).toEqual(["Write(**)"]);
    expect(permissionItems(result.items, "Write(*)")[0]?.status).toBe("lossy");
  });

  it("drops a singleton Write(*) allow", () => {
    const dir = tmpDir();
    const result = exportPermissions(dir, [perm("Write", "*", "allow")]);

    expect(result.files).toEqual([]);
    expect(permissionItems(result.items, "Write(*)")[0]?.status).toBe("dropped");
  });

  it("uses exact bare edit for a singleton Edit(*) of any action", () => {
    for (const action of ["allow", "ask", "deny"] as const) {
      const dir = tmpDir();
      const result = exportPermissions(dir, [perm("Edit", "*", action)]);
      expect(permissionList(dir, action)).toEqual(["edit"]);
      expect(permissionItems(result.items, "Edit(*)")[0]?.status).toBe("exact");
    }
  });

  it("does not combine pairs across actions or patterns", () => {
    const dir = tmpDir();
    const result = exportPermissions(dir, [
      perm("Edit", "src/**", "deny"),
      perm("Write", "src/**", "allow"),
      perm("Edit", "one/**", "deny"),
      perm("Write", "two/**", "deny"),
    ]);

    expect(permissionList(dir, "deny")).toEqual(["Write(src/**)", "Write(one/**)", "Write(two/**)"]);
    expect(permissionList(dir, "allow")).toEqual([]);
    expect(permissionItems(result.items, "Write(src/**)")[0]?.status).toBe("dropped");
    expect(permissionItems(result.items, "Edit(src/**)")[0]?.status).toBe("lossy");
    expect(permissionItems(result.items, "Edit(one/**)")[0]?.status).toBe("lossy");
    expect(permissionItems(result.items, "Write(two/**)")[0]?.status).toBe("lossy");
  });
});

describe("Devin permission config writing", () => {
  it("preserves unrelated keys and does not write config.local", () => {
    const dir = tmpDir();
    writeJson(dir, path.join(".devin", "config.json"), {
      unrelated: { nested: true },
      mcpServers: { legacy: { command: "serve" } },
    });

    const result = exportPermissions(dir, [perm("Bash", "git push:*", "deny")], {
      exportedMcpServers: true,
    });
    const json = readJson(path.join(dir, ".devin", "config.json"));

    expect(json.unrelated).toEqual({ nested: true });
    expect(json.mcpServers).toEqual({ legacy: { command: "serve" } });
    expect(permissionList(dir, "deny")).toEqual(["Exec(git push)"]);
    expect(fs.existsSync(path.join(dir, ".devin", "config.local.json"))).toBe(false);
    expect(result.items.some((item) =>
      item.kind === "mcp" && item.status === "lossy" && item.name === "mcpServers"
    )).toBe(true);
  });

  it("preserves unrelated keys without a legacy MCP report when no MCP export is involved", () => {
    const dir = tmpDir();
    writeJson(dir, path.join(".devin", "config.json"), {
      read_config_from: { claude: false },
    });

    const result = exportPermissions(dir, [perm("Read", "src/**", "allow")]);
    const json = readJson(path.join(dir, ".devin", "config.json"));

    expect(json.read_config_from).toEqual({ claude: false });
    expect(result.items.some((item) => item.kind === "mcp")).toBe(false);
  });

  it("blocks positive permission items when the config write is refused", () => {
    const dir = tmpDir();
    fs.mkdirSync(path.join(dir, ".devin"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".devin", "config.json"), "not json");

    const result = exportPermissions(dir, [perm("Read", "src/**", "allow")]);

    expect(result.files).toEqual([]);
    expect(permissionItems(result.items, "Read(src/**)")[0]?.status).toBe("blocked");
  });
});
