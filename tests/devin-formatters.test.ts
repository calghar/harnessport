import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { exportDevinHooks, importDevinHooks } from "../src/converters/devin-hooks.js";
import { FORMAT_RUNNER_MARKER } from "../src/converters/formatter-runner.js";
import type { Formatter } from "../src/schema.js";
import { newWriteContext } from "../src/utils.js";

const HOOKS_FILE = path.join(".devin", "hooks.v1.json");
const RUNNER_PATH = path.join(".devin", "hooks", FORMAT_RUNNER_MARKER);
const tmpDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "harnessport-devin-format-"));
const readJson = (dir: string): Record<string, unknown> =>
  JSON.parse(fs.readFileSync(path.join(dir, HOOKS_FILE), "utf-8")) as Record<string, unknown>;

function exportFormatters(dir: string, formatters: Formatter[]) {
  const ctx = newWriteContext();
  const result = exportDevinHooks(dir, [], formatters, ctx);
  return { ...result, ctxItems: ctx.items };
}

describe("Devin formatter export and import", () => {
  it("writes a shell-free formatter as a PostToolUse runner entry", () => {
    const dir = tmpDir();
    const { items, files } = exportFormatters(dir, [{ glob: "*.py", command: "ruff format" }]);
    const groups = readJson(dir).PostToolUse as Array<Record<string, unknown>>;
    expect(groups).toHaveLength(1);
    expect(groups[0].matcher).toBe("edit|write|apply_patch");
    const handlers = groups[0].hooks as Array<Record<string, unknown>>;
    expect(String(handlers[0].command)).toContain(FORMAT_RUNNER_MARKER);
    expect(String(handlers[0].command)).toContain('"*.py" ruff format');
    expect(fs.readFileSync(path.join(dir, RUNNER_PATH), "utf-8")).toContain("tool_input?.file_path");
    expect(files).toEqual(expect.arrayContaining([path.join(dir, RUNNER_PATH), path.join(dir, HOOKS_FILE)]));
    expect(items).toMatchObject([{ kind: "formatter", name: "*.py", status: "exact" }]);
  });

  it("round-trips a formatter through the generated hook", () => {
    const dir = tmpDir();
    exportFormatters(dir, [{ glob: "*.py", command: "ruff format" }]);
    const result = importDevinHooks(dir);
    expect(result.formatters).toEqual([{ glob: "*.py", command: "ruff format" }]);
    expect(result.hooks).toEqual([]);
  });

  it("runs the formatter with tool_input.file_path", () => {
    const dir = tmpDir();
    fs.writeFileSync(
      path.join(dir, "record.mjs"),
      'import { writeFileSync } from "node:fs";writeFileSync("formatted.txt", process.argv[2]);',
    );
    exportFormatters(dir, [{ glob: "*.py", command: "node record.mjs" }]);
    const result = spawnSync("node", [path.join(dir, RUNNER_PATH), "*.py", "node", "record.mjs"], {
      cwd: dir,
      input: JSON.stringify({ tool_input: { file_path: "src/example.py" } }),
      encoding: "utf-8",
    });
    expect(result.status).toBe(0);
    expect(fs.readFileSync(path.join(dir, "formatted.txt"), "utf-8")).toBe("src/example.py");
  });

  it("drops a formatter whose command needs shell syntax", () => {
    const dir = tmpDir();
    const { items } = exportFormatters(dir, [{ glob: "*.py", command: "black . && isort ." }]);
    expect(items).toMatchObject([{ kind: "formatter", name: "*.py", status: "dropped" }]);
    expect(fs.existsSync(path.join(dir, RUNNER_PATH))).toBe(false);
    expect(fs.existsSync(path.join(dir, HOOKS_FILE))).toBe(false);
  });

  it("preserves a hand-written hook entry while adding a formatter", () => {
    const dir = tmpDir();
    const hooksPath = path.join(dir, HOOKS_FILE);
    fs.mkdirSync(path.dirname(hooksPath), { recursive: true });
    fs.writeFileSync(hooksPath, `${JSON.stringify({
      SessionEnd: [{ hooks: [{ type: "command", command: "./by-hand.sh" }] }],
      unrelated: true,
    }, null, 2)}\n`);
    exportFormatters(dir, [{ glob: "*.py", command: "ruff format" }]);
    const table = readJson(dir);
    const sessionEnd = table.SessionEnd as Array<Record<string, unknown>>;
    expect((sessionEnd[0].hooks as Array<Record<string, unknown>>)[0].command).toBe("./by-hand.sh");
    expect(table.unrelated).toBe(true);
    expect(table.PostToolUse).toBeDefined();
  });
});
