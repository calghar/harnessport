import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { Given, Then, When } from "@cucumber/cucumber";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const README = path.join(ROOT, "README.md");
const CLI_PAGE = path.join(ROOT, "docs/src/content/docs/reference/cli.md");
const BRAND_DIR = "docs/src/assets/brand/";
const COMMANDS = ["convert", "verify", "check", "detect", "list"];
const MARKERS = "<!-- BEGIN:matrix -->\n\n<!-- END:matrix -->\n";

interface DocsSiteWorld {
  files: string[];
  page: string;
  snapshot: string[];
  status: number | null;
  output: string;
  targets: string[];
  picture: { dark: string[]; img: string[] };
  helpFlags: string[];
}

const tmpDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "harnessport-bdd-"));

function runSync(files: string[], check: boolean): { status: number | null; output: string } {
  const args = ["tsx", "scripts/sync-readme.ts", ...(check ? ["--check"] : []), ...files];
  const r = spawnSync("npx", args, { cwd: ROOT, encoding: "utf-8" });
  return { status: r.status, output: `${r.stdout}${r.stderr}` };
}

/** Write a README and a docs page whose matrix regions the generator has filled. */
function generatedPair(world: DocsSiteWorld): void {
  const dir = tmpDir();
  world.files = [path.join(dir, "README.md"), path.join(dir, "support-matrix.md")];
  for (const file of world.files) fs.writeFileSync(file, `# Title\n\n${MARKERS}`);
  const r = runSync(world.files, false);
  assert.equal(r.status, 0, r.output);
  world.page = world.files[1];
}

const read = (file: string): string => fs.readFileSync(file, "utf-8");

function attr(tag: string, name: string): string | undefined {
  return tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
}

/** First URL of each srcset candidate, or the plain value for `src`. */
const urlsOf = (name: string, value: string): string[] =>
  name === "srcset" ? value.split(",").map((c) => c.trim().split(/\s+/)[0]) : [value];

Given(
  /^a README and a docs matrix page whose regions were written by the generator$/,
  function (this: DocsSiteWorld) {
    generatedPair(this);
  },
);

Given(
  /^a docs matrix page whose region has been edited by hand to disagree with the declaration$/,
  function (this: DocsSiteWorld) {
    generatedPair(this);
    const original = read(this.page);
    const edited = original.replace("| Feature ", "| Feat ");
    assert.notEqual(edited, original, "hand edit did not change the page");
    fs.writeFileSync(this.page, edited);
  },
);

Given(/^a docs matrix page with no generation markers$/, function (this: DocsSiteWorld) {
  generatedPair(this);
  fs.writeFileSync(this.page, "# Support matrix\n\nNo markers here.\n");
});

When(/^running the drift check$/, function (this: DocsSiteWorld) {
  Object.assign(this, runSync(this.files, true));
});

When(/^running the generator again$/, function (this: DocsSiteWorld) {
  this.snapshot = this.files.map(read);
  Object.assign(this, runSync(this.files, false));
});

Then(/^it exits `0`$/, function (this: DocsSiteWorld) {
  assert.equal(this.status, 0, this.output);
});

Then(/^it exits non-zero$/, function (this: DocsSiteWorld) {
  assert.ok(this.status !== null && this.status !== 0, `exit ${this.status}: ${this.output}`);
});

Then(/^the message names `([^`]+)` and `([^`]+)`$/, function (this: DocsSiteWorld, file: string, fix: string) {
  assert.ok(this.output.includes(file), `${file} missing from: ${this.output}`);
  assert.ok(this.output.includes(fix), `${fix} missing from: ${this.output}`);
});

Then(/^the message names the file and the missing markers$/, function (this: DocsSiteWorld) {
  for (const needle of [this.page, "<!-- BEGIN:matrix -->", "<!-- END:matrix -->"]) {
    assert.ok(this.output.includes(needle), `${needle} missing from: ${this.output}`);
  }
});

Then(/^neither file changes$/, function (this: DocsSiteWorld) {
  assert.equal(this.status, 0, this.output);
  assert.deepEqual(this.files.map(read), this.snapshot);
});

When(
  /^collecting every relative markdown link, markdown image and HTML `src` or `srcset` in `README\.md`$/,
  function (this: DocsSiteWorld) {
    const text = read(README).replace(/^```[\s\S]*?^```/gm, "");
    const raw = [
      ...[...text.matchAll(/\]\(\s*<?([^)\s>]+)/g)].map((m) => m[1]),
      ...[...text.matchAll(/\b(src|srcset)="([^"]+)"/g)].flatMap((m) => urlsOf(m[1], m[2])),
      ...[...text.matchAll(/\bhref="([^"]+)"/g)].map((m) => m[1]),
      ...[...text.matchAll(/^\s{0,3}\[[^\]]+\]:\s*<?([^\s>]+)/gm)].map((m) => m[1]),
    ];
    this.targets = raw
      .filter((t) => !/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(t))
      .map((t) => t.split("#")[0].split("?")[0])
      .filter((t) => t !== "");
    assert.ok(this.targets.length > 0, "README.md has no relative targets");
  },
);

Then(
  /^each one resolves to an existing file relative to the repository root$/,
  function (this: DocsSiteWorld) {
    const missing = this.targets.filter((t) => !fs.existsSync(path.join(ROOT, t)));
    assert.deepEqual(missing, [], `README.md targets missing: ${missing.join(", ")}`);
  },
);

When(/^reading the `<picture>` element at the top of `README\.md`$/, function (this: DocsSiteWorld) {
  const picture = read(README).match(/<picture>[\s\S]*?<\/picture>/)?.[0];
  assert.ok(picture, "README.md has no <picture> element");
  const tags = (name: string): string[] => picture.match(new RegExp(`<${name}\\b[^>]*>`, "g")) ?? [];
  this.picture = {
    dark: tags("source")
      .filter((t) => attr(t, "media") === "(prefers-color-scheme: dark)")
      .flatMap((t) => urlsOf("srcset", attr(t, "srcset") ?? "")),
    img: tags("img").flatMap((t) => urlsOf("src", attr(t, "src") ?? "")),
  };
});

Then(
  /^it names `logo-dark\.svg` for `prefers-color-scheme: dark` and `logo\.svg` for the default `img`$/,
  function (this: DocsSiteWorld) {
    assert.equal(this.picture.dark.length, 1, `dark sources: ${this.picture.dark}`);
    assert.equal(this.picture.img.length, 1, `img sources: ${this.picture.img}`);
    assert.equal(path.posix.basename(this.picture.dark[0]), "logo-dark.svg");
    assert.equal(path.posix.basename(this.picture.img[0]), "logo.svg");
  },
);

Then(/^both files exist under `docs\/src\/assets\/brand\/`$/, function (this: DocsSiteWorld) {
  for (const rel of [this.picture.dark[0], this.picture.img[0]]) {
    assert.ok(path.posix.normalize(rel).startsWith(BRAND_DIR), `${rel} is not under ${BRAND_DIR}`);
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `${rel} does not exist`);
  }
});

When(
  /^running `--help` for each of `convert`, `verify`, `check`, `detect` and `list` against the built CLI$/,
  function (this: DocsSiteWorld) {
    const flags = new Set<string>();
    for (const cmd of COMMANDS) {
      const r = spawnSync("node", ["dist/index.js", cmd, "--help"], { cwd: ROOT, encoding: "utf-8" });
      assert.equal(r.status, 0, `${cmd} --help: ${r.stderr || "dist/index.js missing? run npm run build"}`);
      for (const [flag] of r.stdout.matchAll(/--[a-z][a-z-]*/g)) flags.add(flag);
    }
    flags.delete("--help");
    flags.delete("--version");
    this.helpFlags = [...flags];
    assert.ok(this.helpFlags.length > 0, "no flags found in --help output");
  },
);

Then(
  /^every long flag printed, other than `--help` and `--version`, appears in the CLI reference page$/,
  function (this: DocsSiteWorld) {
    assert.ok(fs.existsSync(CLI_PAGE), `${CLI_PAGE} does not exist`);
    const page = read(CLI_PAGE);
    const missing = this.helpFlags.filter((f) => !page.includes(f));
    assert.deepEqual(missing, [], `flags missing from cli.md: ${missing.join(", ")}`);
  },
);
