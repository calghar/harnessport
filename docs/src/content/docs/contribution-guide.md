---
title: Contribution guide
description: Development setup, npm scripts, the OpenSpec and BDD workflow, and how the support matrix is regenerated.
sidebar:
  order: 21
---

Fork the repo and create a feature branch. Make the changes. Ensure `npm run check` passes. Open a
pull request.

## Development setup

```sh
git clone https://github.com/calghar/harnessport.git
cd harnessport
npm install
npm run dev              # Run CLI with tsx (no build needed)
npm run build            # Compile TypeScript
npm run typecheck        # Type-check src/ and scripts/
npm run lint             # Lint with Biome
npm run test             # Run tests (vitest)
npm run docs:matrix      # Regenerate the support matrix in README.md and the docs
npm run check            # All checks (typecheck + lint + test + matrix drift + bdd)
```

Pre-commit hooks run automatically via husky + lint-staged.

`npm run check` runs `typecheck`, `lint`, `test`, `docs:check` and `bdd` in that order. Run
`npm run build` first: one `bdd` scenario runs the built CLI in `dist/`. The CLI supports Node.js 18
or later.

## Specs and scenarios

A change that alters behavior starts as an OpenSpec change under `openspec/changes/<name>/`:

| File | Content |
|------|---------|
| `proposal.md` | Why the change is needed, what changes and the blast radius |
| `design.md` | Decisions, alternatives and risks |
| `specs/<capability>/spec.md` | Requirements, each with `GIVEN`, `WHEN` and `THEN` scenarios |
| `tasks.md` | The ordered task list |

Accepted specs live in `openspec/specs/`. Finished changes move to `openspec/changes/archive/`.

The scenarios in a change's spec become Gherkin files in `features/`, and the step definitions live
in `features/step_definitions/`. `npm run bdd` runs the files listed in the `bdd` script in
`package.json`, which `npm run check` also runs. A new feature file is added to that list.

Unit tests live in `tests/`, with input projects in `tests/fixtures/`. Fixtures are inputs: tests and
docs read them and never write into them.

## Regenerate the support matrix

The support matrix is generated from each converter's `capabilities` declaration, between
`<!-- BEGIN:matrix -->` and `<!-- END:matrix -->` markers. Never edit the text between the markers.

```sh
npm run docs:matrix      # rewrite the region in README.md and the docs page
npm run docs:check       # exit 1 if either region is stale
```

`docs:check` runs as part of `npm run check`. A stale file fails with a message that names the file
and `npm run docs:matrix`.

## Work on the docs site

The site is an Astro Starlight project in `docs/`, with its own `package.json`. It needs Node.js
22.23.4 or later.

```sh
cd docs
npm install
npm run dev              # Local server with live reload
npm run build            # Static build into docs/dist
npm run preview          # Serve the build
```

Pages are Markdown files under `docs/src/content/docs/`. The sidebar is declared in
`docs/astro.config.mjs`. Colours are set in `docs/src/styles/brand.css`.

## What's next

- [Architecture](../reference/architecture/): where each part of the source lives.
