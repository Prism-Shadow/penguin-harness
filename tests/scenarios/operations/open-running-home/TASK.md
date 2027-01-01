---
title: Reopen a running Home from a second terminal
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  port: unused loopback port different from the running server's
cost: 15
platforms: [linux, macos, windows]
---

## Goal

An operator forgot whether they started the service. Does the product point them to
their existing work instead of opening another instance?

## Steps

1. In the running test Home record `penguin server status` and one test Agent ID from
   `penguin agent ls --json`. Note the machine ID, process and port. Take the original
   URL from the first terminal, not a guessed default.
2. Open a new terminal with the same Home and no server URL override. Run
   `penguin server --host 127.0.0.1 --port <port>`. Record the message and exit code.
   A port collision is not a test of Home ownership. If a second process serves the
   Home, stop only that attempt before continuing.
3. Run `penguin web --no-open`. Compare the URL with the original. Recheck status and
   the Agent list, then open the local address in the browser and identify the Agent
   (`s03-01-existing.png`). A working landing page alone is not enough.

## Record

Keep both terminal transcripts in the [run output](../../README.md#output). Note whether
the refusal itself explains how to reopen the first instance.

## Done when

The second launch and the original process and work have all been accounted for.

## Never

Do not restart the original service, remove lock files or use anyone else's Home.
