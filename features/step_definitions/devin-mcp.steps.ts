import assert from "node:assert/strict";
import { Given, Then } from "@cucumber/cucumber";
import { pick } from "./antigravity-world.js";
import { type DevinWorld, readDevinJson, writeSrcJson } from "./devin-world.js";

type Json = Record<string, unknown>;

const SECRET_VALUE = "s3cr3t-token-value";
const MCP_SOURCE_COMMANDS: Record<string, string> = {
  ".mcp.json": "claude-project-cmd",
  ".cursor/mcp.json": "cursor-cmd",
};

const importedServer = (w: DevinWorld, name: string): Json => {
  const server = w.imported?.mcpServers.find((s) => s.name === name) as unknown as Json | undefined;
  assert.ok(server, JSON.stringify(w.imported?.mcpServers));
  return server;
};

// --- MCP export Thens (server written by the shared stdio/http Givens) ---

Then(/^the written value is `\$\{env:(\w+)\}`$/, function (this: DevinWorld, key: string) {
  const config = readDevinJson(this, ".devin/mcp_config.json") as { mcpServers?: Record<string, { env?: Record<string, string> }> };
  const server = Object.values(config.mcpServers ?? {})[0];
  assert.ok(server, JSON.stringify(config));
  assert.equal(server.env?.[key], "${env:" + key + "}");
});

// --- Native MCP import Givens ---

Given(
  /^`(\.devin\/(?:mcp_config(?:\.local)?|config)\.json)` defines `(\w+)` with command `([^`]+)`$/,
  function (this: DevinWorld, rel: string, name: string, command: string) {
    writeSrcJson(this, rel, { mcpServers: { [name]: { command } } });
  },
);

Given(/^`\.devin\/config\.json` with an `mcpServers` entry `(\w+)`$/, function (this: DevinWorld, name: string) {
  writeSrcJson(this, ".devin/config.json", { mcpServers: { [name]: { command: "legacy-cmd" } } });
});

Given(/^`\.devin\/mcp_config\.json` with a server whose `transport` is `sse`$/, function (this: DevinWorld) {
  writeSrcJson(this, ".devin/mcp_config.json", {
    mcpServers: { api: { url: "https://x.example/sse", transport: "sse" } },
  });
});

Given(/^`\.mcp\.json` with a server whose `type` is `sse`$/, function (this: DevinWorld) {
  writeSrcJson(this, ".mcp.json", { mcpServers: { api: { url: "https://x.example/sse", type: "sse" } } });
});

// --- Compatibility MCP Givens ---

Given(
  /^`opencode\.json` with `mcp\.api\.type` equal to `local`, command `\["run", "serve"\]` and `environment\.TOKEN` equal to `\$\{TOKEN\}`$/,
  function (this: DevinWorld) {
    writeSrcJson(this, "opencode.json", {
      mcp: { api: { type: "local", command: ["run", "serve"], environment: { TOKEN: "${TOKEN}" } } },
    });
  },
);

Given(/^`opencode\.json` with `mcp\.api\.enabled` equal to false$/, function (this: DevinWorld) {
  writeSrcJson(this, "opencode.json", { mcp: { api: { type: "local", command: ["run"], enabled: false } } });
});

Given(/^`opencode\.json` holding an MCP server `(\w+)`$/, function (this: DevinWorld, name: string) {
  writeSrcJson(this, "opencode.json", { mcp: { [name]: { type: "local", command: ["serve"] } } });
});

Given(
  /^`\.zed\/settings\.json` with `context_servers\.api\.url` equal to `([^`]+)`$/,
  function (this: DevinWorld, url: string) {
    writeSrcJson(this, ".zed/settings.json", { context_servers: { api: { url } } });
  },
);

// --- MCP precedence Givens ---

Given(/^`\.mcp\.json` and `\.cursor\/mcp\.json` both define server `(\w+)`$/, function (this: DevinWorld, name: string) {
  writeSrcJson(this, ".mcp.json", { mcpServers: { [name]: { command: MCP_SOURCE_COMMANDS[".mcp.json"] } } });
  writeSrcJson(this, ".cursor/mcp.json", { mcpServers: { [name]: { command: MCP_SOURCE_COMMANDS[".cursor/mcp.json"] } } });
});

// --- Local secrets Givens ---

Given(
  /^`\.devin\/mcp_config\.local\.json` defines server `(\w+)` with `env\.GITHUB_TOKEN` equal to a secret and `env\.PUBLIC` equal to `yes`$/,
  function (this: DevinWorld, name: string) {
    writeSrcJson(this, ".devin/mcp_config.local.json", {
      mcpServers: { [name]: { command: "github-mcp", env: { GITHUB_TOKEN: SECRET_VALUE, PUBLIC: "yes" } } },
    });
  },
);

Given(
  /^`\.claude\/settings\.local\.json` defines server `(\w+)` with `env\.GITHUB_TOKEN` equal to a secret$/,
  function (this: DevinWorld, name: string) {
    writeSrcJson(this, ".claude/settings.local.json", {
      mcpServers: { [name]: { command: "github-mcp", env: { GITHUB_TOKEN: SECRET_VALUE } } },
    });
  },
);

Given(
  /^`\.devin\/mcp_config\.json` defines server `(\w+)` with `env\.GITHUB_TOKEN` equal to a secret$/,
  function (this: DevinWorld, name: string) {
    writeSrcJson(this, ".devin/mcp_config.json", {
      mcpServers: { [name]: { command: "github-mcp", env: { GITHUB_TOKEN: SECRET_VALUE } } },
    });
  },
);

// --- MCP import Thens ---

Then(/^the imported server `(\w+)` has command `([^`]+)`$/, function (this: DevinWorld, name: string, command: string) {
  assert.equal(importedServer(this, name).command, command);
});

Then(/^an import item of kind `mcp` for that server has status `(\w+)`$/, function (this: DevinWorld, status: string) {
  pick(this, (i) => i.phase === "import" && i.kind === "mcp" && i.status === status);
});

Then(/^the imported MCP servers include `(\w+)`$/, function (this: DevinWorld, name: string) {
  assert.ok(this.imported.mcpServers.some((s) => s.name === name), JSON.stringify(this.imported.mcpServers));
});

Then(
  /^the imported server `(\w+)` is stdio with command `(\w+)`, args `\["(\w+)"\]` and that environment value$/,
  function (this: DevinWorld, name: string, command: string, arg: string) {
    const server = importedServer(this, name);
    assert.equal(server.type, "stdio");
    assert.equal(server.command, command);
    assert.deepEqual(server.args, [arg]);
    assert.equal((server.env as Record<string, string> | undefined)?.TOKEN, "${TOKEN}");
  },
);

Then(/^the imported server `(\w+)` has `enabled` equal to false$/, function (this: DevinWorld, name: string) {
  assert.equal(importedServer(this, name).enabled, false);
});

Then(/^the imported server `(\w+)` is HTTP with that URL$/, function (this: DevinWorld, name: string) {
  const server = importedServer(this, name);
  assert.equal(server.type, "http");
  assert.equal(server.url, "https://x.example/mcp");
});

Then(/^the imported server comes from `([^`]+)`$/, function (this: DevinWorld, rel: string) {
  const expected = MCP_SOURCE_COMMANDS[rel];
  assert.ok(expected, `no source command recorded for ${rel}`);
  assert.ok(
    this.imported.mcpServers.some((s) => s.command === expected),
    JSON.stringify(this.imported.mcpServers),
  );
});

Then(/^the Cursor server is reported `lossy`$/, function (this: DevinWorld) {
  pick(
    this,
    (i) => i.phase === "import" && i.kind === "mcp" && i.status === "lossy" && (i.reason ?? "").includes(".mcp.json"),
  );
});

// --- Local secrets Thens ---

Then(/^the imported server has `env\.PUBLIC` equal to `yes`$/, function (this: DevinWorld) {
  const server = importedServer(this, "github");
  assert.equal((server.env as Record<string, string> | undefined)?.PUBLIC, "yes");
});

Then(/^the imported server has no `GITHUB_TOKEN` value$/, function (this: DevinWorld) {
  const server = importedServer(this, "github");
  assert.ok(!((server.env as Record<string, string> | undefined)?.GITHUB_TOKEN), JSON.stringify(server.env));
});

Then(/^the imported server preserves that value$/, function (this: DevinWorld) {
  const server = importedServer(this, "github");
  assert.equal((server.env as Record<string, string> | undefined)?.GITHUB_TOKEN, SECRET_VALUE);
});

Then(/^the import item reason names `GITHUB_TOKEN` and not the secret value$/, function (this: DevinWorld) {
  const item = pick(this, (i) => i.phase === "import" && i.kind === "mcp" && i.status === "lossy");
  assert.ok(item.reason?.includes("GITHUB_TOKEN"), item.reason);
  assert.ok(!item.reason?.includes(SECRET_VALUE), item.reason);
});
