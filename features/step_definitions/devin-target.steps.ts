import { Given, When } from "@cucumber/cucumber";
import { tmpDir, writeFile } from "./antigravity-world.js";
import {
  type DevinWorld,
  exportCopilot,
  exportDevin,
  importDevin,
  withDevinConfig,
} from "./devin-world.js";

// --- Registration/detection Givens (.agents is covered by the antigravity step) ---

Given(/^a directory holding `(\.(?:devin|cognition)\/[^`]+)`$/, function (this: DevinWorld, rel: string) {
  this.src = tmpDir();
  writeFile(this.src, rel, "# devin\n");
});

// --- Shared target-aware Whens ---

When("exporting to `devin`", function (this: DevinWorld) {
  exportDevin(this);
});

When("exporting to `copilot`", function (this: DevinWorld) {
  exportCopilot(this);
});

When("importing `devin`", function (this: DevinWorld) {
  importDevin(this);
});

When("exporting to `devin` and importing the result", function (this: DevinWorld) {
  exportDevin(this);
  this.srcDir = this.outDir;
  importDevin(this);
});

When("exporting a permission to `devin`", function (this: DevinWorld) {
  if (!this.config?.permissions?.length) {
    withDevinConfig(this, { permissions: [{ tool: "Bash", pattern: "git push:*", action: "deny" }] });
  }
  exportDevin(this);
});

When(/^exporting a `PreToolUse` hook to `devin`$/, function (this: DevinWorld) {
  if (!this.config?.hooks?.length) {
    withDevinConfig(this, { hooks: [{ event: "PreToolUse", matcher: "Bash", command: "./guard.sh" }] });
  }
  exportDevin(this);
});
