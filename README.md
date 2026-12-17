<a href="https://calghar.github.io/harnessport/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/src/assets/brand/logo-dark.svg"><img src="docs/src/assets/brand/logo.svg" width="400" alt="harnessport"></picture></a>

[![npm](https://img.shields.io/npm/v/harnessport)](https://www.npmjs.com/package/harnessport)
[![CI](https://github.com/calghar/harnessport/actions/workflows/ci.yml/badge.svg)](https://github.com/calghar/harnessport/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Docs](https://img.shields.io/badge/docs-calghar.github.io-14B8A6)](https://calghar.github.io/harnessport/)

---

harnessport converts AI coding harness configurations between Claude Code, OpenCode, Cursor, Copilot, Codex CLI, Antigravity CLI and Devin CLI. It imports the source tool's files into one canonical model and exports that model to the target tool's file structure.

Every item is reported as `exact`, `lossy`, `dropped` or `blocked`. A different existing file is never overwritten, and a `deny` or `ask` permission is never written as an `allow`.

It converts:

- Rules, including file-scoped rules
- Agents and skills
- Commands
- MCP servers
- Permissions
- Hooks
- Formatters

[![harnessport overview](docs/src/assets/diagrams/overview.png)](https://calghar.github.io/harnessport/overview/)

## Getting started

```sh
npm install -g harnessport
npx harnessport <command>   # or run without installing
```

Convert a Claude Code project to OpenCode:

```sh
npx harnessport convert --from claude --to opencode --source ./my-project
```

The command writes the OpenCode files and prints a fidelity summary:

```
Fidelity: 9 exact, 2 lossy, 1 dropped, 0 blocked
```

- [Install](https://calghar.github.io/harnessport/getting-started/install/)
- [First conversion](https://calghar.github.io/harnessport/getting-started/first-conversion/)
- [Verify the report](https://calghar.github.io/harnessport/getting-started/verify/)
- [Check for drift](https://calghar.github.io/harnessport/getting-started/check/)

## What harnessport guarantees

1. **A fidelity report.** Every item is classified `exact`, `lossy`, `dropped` or `blocked`, with a reason. See [Fidelity](https://calghar.github.io/harnessport/concepts/fidelity/).
2. **Never overwrite.** A different file at a target path is left alone, reported `blocked`, and the run exits `2`. `--force` replaces it and keeps a `.bak`. See [Never overwrite](https://calghar.github.io/harnessport/concepts/never-overwrite/).
3. **Never weaken permissions.** A `deny` or `ask` rule is refused rather than downgraded, and no flag overrides this. See [Permissions](https://calghar.github.io/harnessport/concepts/permissions/).
4. **Verify the report.** `harnessport verify` converts into a temporary directory and exits `2` when something the report called `exact` disappears. See [Verify the report](https://calghar.github.io/harnessport/getting-started/verify/).
5. **Keep configs in step.** `harnessport check` compares every harness configured in a directory and writes nothing, so it suits a pre-commit hook or CI. See [Multi-harness CI](https://calghar.github.io/harnessport/guides/multi-harness-ci/).

## Supported tools

Generated from each converter's own declaration, and a test asserts every cell. Run `npm run docs:matrix` to regenerate.

<!-- BEGIN:matrix -->

| Feature     | Claude Code | OpenCode | Cursor | Copilot | Codex CLI  | Antigravity CLI | Devin CLI |
|-------------|:-----------:|:--------:|:------:|:-------:|:----------:|:---------------:|:---------:|
| Rules       | yes         | yes      | yes    | yes     | yes        | yes             | yes       |
| Agents      | yes         | yes      | yes    | yes     | user-level | yes             | yes       |
| Skills      | yes         | yes      | yes    | yes     | yes        | yes             | yes       |
| Commands    | yes         | yes      | yes    | yes     | -          | yes             | yes       |
| MCP Servers | yes         | yes      | yes    | yes     | user-level | yes             | yes       |
| Permissions | yes         | yes      | yes    | -       | -          | yes             | yes       |
| Hooks       | yes         | -        | yes    | yes     | yes        | yes             | yes       |
| Formatters  | yes         | yes      | yes    | -       | -          | yes             | yes       |

- **yes** — imported and exported
- **user-level** — the harness stores this outside your repository, in a file harnessport does not read or write
- **-** — not converted; this harness has no equivalent concept

<!-- END:matrix -->

## Further resources

- [Overview](https://calghar.github.io/harnessport/overview/) and [concepts](https://calghar.github.io/harnessport/concepts/canonical-model/)
- [CLI reference](https://calghar.github.io/harnessport/reference/cli/), [exit codes](https://calghar.github.io/harnessport/reference/exit-codes/) and [file locations](https://calghar.github.io/harnessport/reference/file-locations/)
- Hook mappings for [Cursor](https://calghar.github.io/harnessport/reference/hooks-cursor/), [Antigravity](https://calghar.github.io/harnessport/reference/hooks-antigravity/), [Copilot and Codex](https://calghar.github.io/harnessport/reference/hooks-copilot-codex/), and [Devin](https://calghar.github.io/harnessport/reference/hooks-devin/)
- [Troubleshooting](https://calghar.github.io/harnessport/troubleshooting/)

## Contributing

Fork the repo, create a feature branch, and ensure `npm run check` passes before opening a pull request. The [contribution guide](https://calghar.github.io/harnessport/contribution-guide/) covers setup, scripts and the OpenSpec and BDD workflow.

## License

MIT. See [LICENSE](LICENSE).

All product names and logos are trademarks of their respective owners, used for identification only. No endorsement is implied.
