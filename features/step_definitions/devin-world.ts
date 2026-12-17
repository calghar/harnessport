import * as fs from "node:fs";
import * as path from "node:path";
import { copilotConverter } from "../../src/converters/copilot.js";
import { devinConverter } from "../../src/converters/devin.js";
import type { Converter } from "../../src/converters/types.js";
import type { HarnessConfig } from "../../src/schema.js";
import { parseFrontmatter } from "../../src/utils.js";
import {
  type AgyWorld,
  emptyConfig,
  readOut,
  tmpDir,
  writeFile,
} from "./antigravity-world.js";

/** Same field names as AgyWorld so target-shared steps interoperate; cucumber uses one world object per scenario. */
export type DevinWorld = AgyWorld;

export const DEVIN_DIR = ".devin";

/** Lazily creates the import source directory so several Givens can add files to one tree. */
export const srcRoot = (w: DevinWorld): string => {
  w.srcDir ??= tmpDir();
  return w.srcDir;
};

/** Lazily creates the export target directory for Givens that pre-seed output files. */
export const outRoot = (w: DevinWorld): string => {
  w.outDir ??= tmpDir();
  return w.outDir;
};

export const writeSrc = (w: DevinWorld, rel: string, content: string): void => {
  writeFile(srcRoot(w), rel, content);
};

export const writeSrcJson = (w: DevinWorld, rel: string, value: unknown): void => {
  writeSrc(w, rel, JSON.stringify(value, null, 2));
};

export const writeOut = (w: DevinWorld, rel: string, content: string): void => {
  writeFile(outRoot(w), rel, content);
};

export const writeOutJson = (w: DevinWorld, rel: string, value: unknown): void => {
  writeOut(w, rel, JSON.stringify(value, null, 2));
};

function runExport(w: DevinWorld, converter: Converter): void {
  w.outDir ??= tmpDir();
  w.items = converter.export(w.outDir, w.config ?? emptyConfig()).items;
  w.status = w.items.some((i) => i.status === "blocked") ? 2 : 0;
  w.exporter = converter;
}

export const exportDevin = (w: DevinWorld): void => runExport(w, devinConverter);

export const exportCopilot = (w: DevinWorld): void => runExport(w, copilotConverter);

export function importDevin(w: DevinWorld): void {
  w.imported = devinConverter.import(srcRoot(w));
  w.items = w.imported.items;
}

export const readDevinJson = (w: DevinWorld, rel: string): Record<string, unknown> =>
  JSON.parse(readOut(w, rel)) as Record<string, unknown>;

export const devinConfigJson = (w: DevinWorld): Record<string, unknown> =>
  readDevinJson(w, `${DEVIN_DIR}/config.json`);

export const devinHooksJson = (w: DevinWorld): Record<string, unknown> =>
  readDevinJson(w, `${DEVIN_DIR}/hooks.v1.json`);

/** Frontmatter and body of the only rule file the export wrote under `.devin/rules/`. */
export function writtenDevinRule(w: DevinWorld): { data: Record<string, unknown>; content: string } {
  const dir = path.join(w.outDir, DEVIN_DIR, "rules");
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".md")) : [];
  if (files.length !== 1) throw new Error(`rule files: ${JSON.stringify(files)}`);
  return parseFrontmatter(readOut(w, path.join(DEVIN_DIR, "rules", files[0])));
}

export const withDevinConfig = (w: DevinWorld, patch: Partial<HarnessConfig>): void => {
  w.config = { ...emptyConfig(), ...patch };
};

export { emptyConfig, outExists, pick, readOut, tmpDir, writeFile } from "./antigravity-world.js";
