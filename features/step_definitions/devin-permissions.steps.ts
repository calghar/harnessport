import assert from "node:assert/strict";
import { Given, Then } from "@cucumber/cucumber";
import type { PermissionAction, PermissionEntry } from "../../src/schema.js";
import { pick } from "./antigravity-world.js";
import { type DevinWorld, devinConfigJson, outExists, withDevinConfig, writeOutJson, writeSrcJson } from "./devin-world.js";

type Json = Record<string, unknown>;

const UNRELATED_KEY = "unrelated_setting";

const permission = (tool: string, pattern: string, action: string): PermissionEntry =>
  ({ tool, pattern, action }) as PermissionEntry;

const buckets = (config: Json): Record<string, string[]> => {
  const permissions = (config.permissions ?? {}) as Record<string, unknown>;
  const out: Record<string, string[]> = {};
  for (const bucket of ["allow", "ask", "deny"]) {
    out[bucket] = Array.isArray(permissions[bucket]) ? (permissions[bucket] as string[]) : [];
  }
  return out;
};

const allEntries = (config: Json): string[] => Object.values(buckets(config)).flat();

/** A missing config file means no permission was written, so negative assertions inspect an empty shape. */
const exportedConfigOrEmpty = (w: DevinWorld): Json => (outExists(w, ".devin/config.json") ? devinConfigJson(w) : {});

// --- Export Givens ---

Given(
  /^a canonical permission `(\w+)\(([^`]+)\)` with action `(\w+)`$/,
  function (this: DevinWorld, tool: string, pattern: string, action: string) {
    withDevinConfig(this, { permissions: [permission(tool, pattern, action)] });
  },
);

Given(
  /^canonical `(\w+)\(([^`]+)\)` and `(\w+)\(([^`]+)\)` permissions both with action `(\w+)`$/,
  function (this: DevinWorld, t1: string, p1: string, t2: string, p2: string, action: string) {
    withDevinConfig(this, { permissions: [permission(t1, p1, action), permission(t2, p2, action)] });
  },
);

Given(
  /^a canonical `(\w+)\(([^`]+)\)` permission with action `(\w+)` and no matching `(\w+)\(([^`]+)\)` permission$/,
  function (this: DevinWorld, tool: string, pattern: string, action: string, _otherTool: string, _otherPattern: string) {
    withDevinConfig(this, { permissions: [permission(tool, pattern, action)] });
  },
);

Given(/^`\.devin\/config\.json` already holds an unrelated key$/, function (this: DevinWorld) {
  writeOutJson(this, ".devin/config.json", { [UNRELATED_KEY]: { nested: true } });
});

// --- Import Givens ---

Given(
  /^`\.devin\/config\.json` with `permissions\.(allow|ask|deny)` containing `([^`]+)`$/,
  function (this: DevinWorld, bucket: string, entry: string) {
    writeSrcJson(this, ".devin/config.json", { permissions: { [bucket]: [entry] } });
  },
);

Given(/^`\.devin\/(config(?:\.local)?)\.json` (allows|denies) `([^`]+)`$/, function (this: DevinWorld, file: string, verb: string, entry: string) {
  const bucket = verb === "allows" ? "allow" : "deny";
  writeSrcJson(this, `.devin/${file}.json`, { permissions: { [bucket]: [entry] } });
});

Given(/^`\.devin\/config\.json` allows and denies `([^`]+)`$/, function (this: DevinWorld, entry: string) {
  writeSrcJson(this, ".devin/config.json", { permissions: { allow: [entry], deny: [entry] } });
});

// --- Export Thens ---

Then(/^`\.devin\/config\.json` holds `([^`]+)` in `permissions\.(\w+)`$/, function (this: DevinWorld, entry: string, bucket: string) {
  assert.ok(buckets(devinConfigJson(this))[bucket]?.includes(entry), JSON.stringify(devinConfigJson(this)));
});

Then(/^the written file still holds that key$/, function (this: DevinWorld) {
  assert.ok(UNRELATED_KEY in devinConfigJson(this), JSON.stringify(devinConfigJson(this)));
});

Then(/^`\.devin\/config\.json` holds one `([^`]+)` entry$/, function (this: DevinWorld, entry: string) {
  const count = allEntries(devinConfigJson(this)).filter((e) => e === entry).length;
  assert.equal(count, 1, JSON.stringify(devinConfigJson(this)));
});

Then(/^`\.devin\/config\.json` does not hold bare `(\w+)`$/, function (this: DevinWorld, entry: string) {
  const config = exportedConfigOrEmpty(this);
  assert.ok(!allEntries(config).includes(entry), JSON.stringify(config));
});

Then(/^no permission in `\.devin\/config\.json` allows `([^`]+)`$/, function (this: DevinWorld, command: string) {
  const allow = buckets(exportedConfigOrEmpty(this)).allow;
  const grants = allow.some((e) => e === "exec" || e.startsWith(`Exec(${command}`));
  assert.ok(!grants, JSON.stringify(allow));
});

Then(/^no `(\w+)` permission is written$/, function (this: DevinWorld, tool: string) {
  const written = allEntries(exportedConfigOrEmpty(this));
  assert.ok(!written.some((e) => e === tool || e.startsWith(`${tool}(`) || e.startsWith(`${tool} (`)), JSON.stringify(written));
});

Then(/^both export items have status `(\w+)`$/, function (this: DevinWorld, status: string) {
  const items = this.items.filter((i) => i.phase === "export" && i.kind === "permission");
  assert.equal(items.length, 2, JSON.stringify(this.items));
  for (const item of items) assert.equal(item.status, status, JSON.stringify(items));
});

// --- Import Thens ---

Then(
  /^the permission imports as tool `(\w+)`, pattern `([^`]+)`, action `(\w+)`$/,
  function (this: DevinWorld, tool: string, pattern: string, action: string) {
    assert.ok(
      this.imported.permissions.some((p) => p.tool === tool && p.pattern === pattern && p.action === action),
      JSON.stringify(this.imported.permissions),
    );
  },
);

Then(
  /^the permissions include `(\w+\([^`]+\))` and `(\w+\([^`]+\))`, both with action `(\w+)`$/,
  function (this: DevinWorld, first: string, second: string, action: string) {
    for (const text of [first, second]) {
      const match = text.match(/^(\w+)\((.+)\)$/);
      assert.ok(match, text);
      const [, tool, pattern] = match;
      assert.ok(
        this.imported.permissions.some((p) => p.tool === tool && p.pattern === pattern && p.action === (action as PermissionAction)),
        `${text} with action ${action} missing in ${JSON.stringify(this.imported.permissions)}`,
      );
    }
  },
);

Then(/^the imported permission is an? (allow|deny)$/, function (this: DevinWorld, action: string) {
  assert.equal(this.imported.permissions.length, 1, JSON.stringify(this.imported.permissions));
  assert.equal(this.imported.permissions[0].action, action);
});

Then(/^the project deny is reported `(\w+)`$/, function (this: DevinWorld, status: string) {
  pick(this, (i) => i.phase === "import" && i.kind === "permission" && i.status === status);
});

Then(/^the allow is reported `(\w+)`$/, function (this: DevinWorld, status: string) {
  pick(this, (i) => i.phase === "import" && i.kind === "permission" && i.status === status);
});
