import type { Formatter, FidelityItem, HarnessConfig } from "../schema.js";

export const FORMAT_RUNNER_MARKER = "harnessport-format.mjs";
export const SHELL_SYNTAX = /["'|&;$<>`]/;

export const shellSyntaxIn = (fmt: Formatter): string | undefined =>
  SHELL_SYNTAX.exec(`${fmt.glob} ${fmt.command}`)?.[0];

export const writableFormatters = (config: HarnessConfig): Formatter[] =>
  config.formatters.filter((f) => shellSyntaxIn(f) === undefined);

/** Glob and command of a runner command line, or undefined when it is not a runner command. */
export function parseRunnerCommand(command: string): Formatter | undefined {
  const runner = new RegExp(`${FORMAT_RUNNER_MARKER}"?\\s+"([^"]*)"\\s+(.*)$`).exec(command);
  return runner ? { glob: runner[1], command: runner[2].trim() } : undefined;
}

/** The runner carries the glob as an argument, so a formatter is exact unless it needs a shell. */
export function formatterItem(fmt: Formatter): FidelityItem {
  const char = shellSyntaxIn(fmt);
  if (char === undefined) {
    return { phase: "export", kind: "formatter", name: fmt.glob, status: "exact" };
  }
  return {
    phase: "export",
    kind: "formatter",
    name: fmt.glob,
    status: "dropped",
    reason: `the formatter runner spawns without a shell, so the \`${char}\` character cannot be passed; this formatter was not written`,
  };
}

// Glob to RegExp, as source lines shared by the runner and the Antigravity permission guard.
export const GLOB_REGEXP_LINES = [
  "const toRegExp = (g) => new RegExp(\"^\" + g.replace(/[.+^$()|[\\]\\\\]/g, \"\\\\$&\")",
  "  .replace(/\\{([^}]*)\\}/g, (_, a) => \"(\" + a.split(\",\").join(\"|\") + \")\")",
  "  .replace(/\\*\\*/g, \"\\0\").replace(/\\*/g, \"[^/]*\").replace(/\\?/g, \"[^/]\").replace(/\\0/g, \".*\") + \"$\");",
];

const PARSED_STDIN = 'JSON.parse(readFileSync(0, "utf-8"))';
const PAYLOAD_VAR = /\bd\b/;

// Reads the edited path from stdin, so the formatter needs no shell and no $FILEPATH quoting.
// `fileExpr` is a JavaScript expression over the parsed payload `d`; a bare property path means `d.<path>`.
export const formatRunnerSource = (fileExpr: string): string => {
  const expr = PAYLOAD_VAR.test(fileExpr) ? fileExpr : `d.${fileExpr}`;
  const parts = expr.split(PAYLOAD_VAR);
  // A single use is inlined, which keeps the Claude and Cursor runner bytes unchanged.
  const read = parts.length === 2
    ? `try { file = ${parts.join(PARSED_STDIN)}; } catch (e) {}`
    : `try { const d = ${PARSED_STDIN}; file = ${expr}; } catch (e) {}`;
  return [
    'import { spawnSync } from "node:child_process";',
    'import { readFileSync } from "node:fs";',
    'import { basename } from "node:path";',
    "const [glob, ...cmd] = process.argv.slice(2);",
    ...GLOB_REGEXP_LINES,
    "let file;",
    read,
    "if (typeof file !== \"string\" || file === \"\" || cmd.length === 0) process.exit(0);",
    "if (!toRegExp(glob).test(glob.includes(\"/\") ? file : basename(file))) process.exit(0);",
    "const r = spawnSync(cmd[0], [...cmd.slice(1), file], { stdio: \"inherit\" });",
    "process.exit(r.status ?? 1);",
    "",
  ].join("\n");
};
