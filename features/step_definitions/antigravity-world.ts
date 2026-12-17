import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { antigravityConverter } from "../../src/converters/antigravity.js";
import type { Converter } from "../../src/converters/types.js";
import type { FidelityItem, HarnessConfig } from "../../src/schema.js";

/** Shared by antigravity-shared, -core and -hooks step files; every field is optional until a step sets it. */
export interface AgyWorld {
  config: HarnessConfig;
  /** Directory the export wrote to. */
  outDir: string;
  /** Directory an import reads from. */
  srcDir: string;
  /** Result of the last import. */
  imported: HarnessConfig;
  /** Fidelity items of the last export or import. */
  items: FidelityItem[];
  /** The item a later `its reason ...` step inspects. */
  selected?: FidelityItem;
  /** Exit code the CLI would return for the last export (2 when any item is blocked). */
  status: number | null;
  /** Converter the last export ran through, so target-shared Thens re-export through the same one. */
  exporter?: Converter;
  // Set by target-set.steps.ts for CLI scenarios.
  src?: string;
  out: string;
  stdout: string;
  stderr: string;
}

export const emptyConfig = (): HarnessConfig => ({
  rules: [], agents: [], skills: [], commands: [],
  mcpServers: [], permissions: [], hooks: [], formatters: [], items: [],
});

export const tmpDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "harnessport-agy-bdd-"));

export function writeFile(root: string, rel: string, content: string): void {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), content);
}

export const readOut = (w: AgyWorld, rel: string): string => fs.readFileSync(path.join(w.outDir, rel), "utf-8");

export const outExists = (w: AgyWorld, rel: string): boolean => fs.existsSync(path.join(w.outDir, rel));

export function exportAgy(w: AgyWorld): void {
  w.outDir = tmpDir();
  w.items = antigravityConverter.export(w.outDir, w.config ?? emptyConfig()).items;
  w.status = w.items.some((i) => i.status === "blocked") ? 2 : 0;
  w.exporter = antigravityConverter;
}

export function importAgy(w: AgyWorld, from: string): void {
  w.imported = antigravityConverter.import(from);
  w.items = w.imported.items;
}

/** Fails with the full item list when no item matches. */
export function pick(w: AgyWorld, match: (i: FidelityItem) => boolean): FidelityItem {
  const found = w.items.find(match);
  if (!found) throw new Error(`no matching item in ${JSON.stringify(w.items)}`);
  w.selected = found;
  return found;
}
