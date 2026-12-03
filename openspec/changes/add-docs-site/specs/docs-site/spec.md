# Delta for docs-site

## ADDED Requirements

### Requirement: The docs support-matrix page is generated and drift fails the check
`docs/src/content/docs/reference/support-matrix.md` SHALL carry the support matrix between the
same generation markers as `README.md`, rendered from `Converter.capabilities`. `npm run docs:matrix`
SHALL rewrite the region in both files. `npm run docs:check` SHALL exit non-zero when either region
does not match what the declaration renders, and its message SHALL name the stale file and
`npm run docs:matrix` as the fix.

#### Scenario: Matching README and docs page pass the check
- **GIVEN** a README and a docs matrix page whose regions were written by the generator
- **WHEN** running the drift check
- **THEN** it exits `0`

#### Scenario: An edited docs page fails the check
- **GIVEN** a docs matrix page whose region has been edited by hand to disagree with the declaration
- **WHEN** running the drift check
- **THEN** it exits non-zero
- **AND** the message names `support-matrix.md` and `npm run docs:matrix`

#### Scenario: Regenerating both files is idempotent
- **GIVEN** a README and a docs matrix page whose regions were written by the generator
- **WHEN** running the generator again
- **THEN** neither file changes

#### Scenario: A docs page without markers is an error
- **GIVEN** a docs matrix page with no generation markers
- **WHEN** running the drift check
- **THEN** it exits non-zero
- **AND** the message names the file and the missing markers

### Requirement: Every relative link in the README resolves
Every relative link target and image source in `README.md` SHALL name a file or directory that
exists in the repository, after stripping any `#fragment` or `?query`. Absolute `http` and `https`
URLs and in-page `#` anchors are out of scope.

#### Scenario: The README's relative targets exist
- **WHEN** collecting every relative markdown link, markdown image and HTML `src` or `srcset` in `README.md`
- **THEN** each one resolves to an existing file relative to the repository root

#### Scenario: The README references a light and a dark logo
- **WHEN** reading the `<picture>` element at the top of `README.md`
- **THEN** it names `logo-dark.svg` for `prefers-color-scheme: dark` and `logo.svg` for the default `img`
- **AND** both files exist under `docs/src/assets/brand/`

### Requirement: The docs CLI reference covers every flag
`docs/src/content/docs/reference/cli.md` SHALL contain, as a literal substring such as `--dry-run`,
every long flag that `harnessport <command> --help` prints for the commands `convert`, `verify`,
`check`, `detect` and `list`, except `--help` and `--version`.

#### Scenario: Every printed flag appears in the CLI reference
- **WHEN** running `--help` for each of `convert`, `verify`, `check`, `detect` and `list` against the built CLI
- **THEN** every long flag printed, other than `--help` and `--version`, appears in the CLI reference page
