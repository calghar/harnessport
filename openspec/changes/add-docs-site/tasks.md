## 1. BDD barrier

- [x] 1.1 Generate `features/docs-site.feature` with `openspec-bdd.py generate` naming every in-flight change, and confirm the steps are undefined (RED)

## 2. Generator and tests

- [x] 2.1 Extend `scripts/sync-readme.ts` to sync and check `docs/src/content/docs/reference/support-matrix.md` as well as `README.md`
- [x] 2.2 Add `features/step_definitions/docs-site.steps.ts` and append `features/docs-site.feature` to the `bdd` script
- [x] 2.3 Point `package.json` `homepage` at `https://calghar.github.io/harnessport/`

## 3. Brand and logos

- [x] 3.1 Source official tool logos into `docs/src/assets/logos/` with `SOURCES.md`
- [x] 3.2 Vectorize the user's logo PNGs into `logo.svg`, `logo-dark.svg`, `mark.svg` and `favicon.svg`
- [x] 3.3 Draw `docs/src/assets/diagrams/overview.svg` and export `overview.png` at 2x

## 4. Docs site

- [x] 4.1 Scaffold Astro Starlight in `docs/` with pinned versions, `site` and `base` for GitHub Pages
- [x] 4.2 Write the overview, getting-started, concepts, guides, reference, troubleshooting and contribution-guide pages from the current README content
- [x] 4.3 Add `.github/workflows/docs.yml` with build and deploy jobs

## 5. README

- [x] 5.1 Rewrite `README.md` in Tetragon's shape, keeping the matrix markers and adding the trademark notice

## 6. Verify

- [x] 6.1 `npm run build && npm run check` exits 0
- [x] 6.2 `npm --prefix docs ci && npm --prefix docs run build` exits 0
- [x] 6.3 `openspec validate add-docs-site --strict` exits 0
- [x] 6.4 CHANGELOG `[Unreleased]` entries added
