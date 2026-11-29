import assert from "node:assert/strict";
import { Then, When } from "@cucumber/cucumber";
import { type AgyWorld, exportAgy, importAgy } from "./antigravity-world.js";

When("exporting to `antigravity`", function (this: AgyWorld) {
  exportAgy(this);
});

When("exporting to `antigravity` and importing the result", function (this: AgyWorld) {
  exportAgy(this);
  importAgy(this, this.outDir);
});

When("importing `antigravity`", function (this: AgyWorld) {
  importAgy(this, this.srcDir);
});

Then(/^the process exit code is `(\d+)`$/, function (this: AgyWorld, code: string) {
  assert.equal(this.status, Number(code), JSON.stringify(this.items));
});

Then(/^its reason contains `([^`]+)` and `([^`]+)`$/, function (this: AgyWorld, a: string, b: string) {
  const reason = this.selected?.reason ?? "";
  assert.ok(reason.includes(a) && reason.includes(b), JSON.stringify(this.selected));
});
