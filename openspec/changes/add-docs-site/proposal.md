## Why

`README.md` is 226 lines and carries every hook mapping, exit code and file location. A first-time reader cannot find the pitch, and the detail has no navigable home. Tetragon's layout fixes both: a short branded README with one overview diagram, and a separate docs site for the detail.

This proposal describes harnessport at `e9f780c` (v0.5.0) on `main`, read on 2026-12-04.

## What Changes

- **ADDED** an Astro Starlight docs site in `docs/`, deployed to GitHub Pages at `https://calghar.github.io/harnessport/` by `.github/workflows/docs.yml`.
- **ADDED** brand assets in `docs/src/assets/brand/` (light and dark lockup, mark, favicon) and an overview diagram in `docs/src/assets/diagrams/`.
- **ADDED** official tool logos in `docs/src/assets/logos/` with a `SOURCES.md` provenance record.
- **ADDED** a generated support-matrix page in the docs, kept in step with the README by `npm run docs:matrix` and `npm run docs:check`.
- **MODIFIED** `README.md`: a logo header, badges, pitch, diagram, getting-started links and the generated matrix. Detail moves to the docs site.
- No CLI behavior changes. No change is **BREAKING**.

## Non-goals

- A custom domain, versioned docs, search beyond Starlight's built-in Pagefind, and translations.
- Publishing `docs/` in the npm package.

## Capabilities

### New Capabilities

- `docs-site`: the generated docs matrix and its drift check, README link integrity, and CLI flag coverage in the docs reference.

### Modified Capabilities

None in `openspec/specs/`. The README matrix requirement lives only in `features/capability-declaration.feature`, which has no source spec and is not run by `npm run bdd`. Its vitest coverage in `tests/capabilities.test.ts` stays unchanged.

## Blast radius

Measured with grep and Read on 2026-12-04.

| Surface | Measured | Effect |
|---|---|---|
| `src/matrix.ts` `syncReadme(filePath, options)` | 2 callers: `scripts/sync-readme.ts`, `tests/capabilities.test.ts` | unchanged; already path-generic |
| `scripts/sync-readme.ts` | syncs one hard-coded path | syncs two paths |
| `README.md` | 226 lines; referenced by `package.json` `files`, the sync script and one test | rewritten; matrix markers kept |
| `features/` and `package.json` `bdd` | 10 features in `bdd` | one new feature, `docs-site.feature`, with step definitions |
| `.github/workflows/` | `ci.yml`, `release.yml` | one new, `docs.yml` |
| `docs/` | absent | new Astro project, own `package.json` and lockfile |
| `CHANGELOG.md` | `[Unreleased]` empty | entries added |

Outside `docs/`, about 8 files change. Inside `docs/`, every file is new.

Do-not-touch boundaries:
- `src/` other than reading it.
- The README matrix region bytes, which stay generator-owned.

## Impact

- New dev dependency tree under `docs/` only (Astro, Starlight). The root `package.json` gains no runtime or dev dependency.
- GitHub Pages must be enabled with source "GitHub Actions" for the deploy job to publish.
- Third-party logos are trademarks of their owners. The README and docs carry a trademark notice.

## Requirements-analysis findings

Stage 1 on `specs/docs-site/spec.md`:

| Req | Status | Finding |
|---|---|---|
| Docs matrix generated | KEPT | The missing-marker scenario matches the existing `syncReadme` error, which names the file and both markers |
| README links resolve | REFINED | A link to a directory such as `docs/` was undefined, and so were fragments; a directory now counts, and `#fragment` and `?query` are stripped |
| CLI reference flags | REFINED | "mention" was ambiguous; it now means the flag literal appears as a substring |

Stage 2:
- No conflict between requirements.
- GAP-1: no requirement says the docs site builds or deploys. Accepted. CI's `docs.yml` build job and the gate cover it; a scenario that runs an Astro build inside cucumber would be slow and network-bound.
- GAP-2: broken links inside the docs site are unchecked. Accepted for this change.
- Boundary scenario, ACCEPTED: a README badge image on `img.shields.io` is absolute and out of scope.
- Boundary scenario, ACCEPTED: `[LICENSE](LICENSE)` resolves because `LICENSE` exists at the root.
- Boundary scenario, REJECTED then fixed: a link `docs/#readme` failed before fragment stripping.

No absolute claims.
