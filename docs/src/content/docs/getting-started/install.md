---
title: Install
description: Install harnessport globally or run it with npx.
sidebar:
  order: 1
---

harnessport is published on npm as `harnessport` and needs Node.js 18 or later.

## Install globally

```sh
npm install -g harnessport
```

## Run without installing

```sh
npx harnessport <command>
```

## Check the installation

```sh
harnessport --version
```

```
0.5.0
```

`harnessport --help` lists the five commands:

```
Commands:
  convert [options]       Convert harness configuration from one tool to another
  verify [options] [dir]  Round-trip a directory through a tool pair and report
                          loss the conversion did not account for
  check [options] [dir]   Report where the harness configs in one directory
                          disagree. Read-only; intended for CI
  detect [dir]            Auto-detect which harness is configured in a directory
  list                    Show feature support matrix across harnesses
  help [command]          display help for command
```

Every flag is described in the [CLI reference](../../reference/cli/).

## What's next

- [Run a first conversion](../first-conversion/).
