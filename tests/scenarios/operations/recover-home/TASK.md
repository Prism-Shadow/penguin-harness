---
title: Recover yesterday's work into a Home already in use
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  homes: two isolated test Homes with distinct machine IDs and test logins
  archive: unused absolute path ending in .tar.gz
cost: 35
platforms: [linux, macos, windows]
---

## Goal

An operator needs a missing Agent from an older machine. Can they preview the restore
and recover that Agent without losing today's work on the replacement?

## Prepare

Start each Home separately. In the same named Project create an Agent unique to each
Home with a distinct description. Record the Project and Agent IDs. Keep separate
browser profiles and CLI sign-ins. Use matching data and database paths in each shell.
Stop if the two Homes resolve to the same instance. Confirm that both run the backup
module and that their plugin lists are understood. A listed package may be inactive.
If the command reports `backup_unavailable`, record the message and ask the test
administrator to check the Project's plugin list before retrying.

## Steps

1. In the source, check `penguin server status` and `penguin auth status`. Run
   `penguin backup all --out <archive>`. Record skipped data and the archive size.
2. Check the destination's identity. List its Agents with `penguin agent ls --project-id
   <project> --json`. Run `penguin backup restore all <archive>` without confirmation.
   Check Project and Agent counts separately: an existing Project can still gain an
   Agent. List again. Stop if preview wrote data. Check the planned plugins, too.
   If any would fetch an unapproved package, preview `agent-state` instead. Record
   the narrower scope and do not claim a full restore.
3. Repeat the approved restore with `--yes`. Reopen the destination and find both Agents by ID and
   description (`s03-01-recovered.png`). A successful exit with either Agent missing is
   not recovery. Check a known file in the restored Agent. Preview again without
   confirmation. If also checking Sessions, run `penguin session ls -a` in their Project.
4. Revisit the source independently. Check that its original is unchanged and the
   destination-only Agent did not appear there.

## Record

Keep the [run output](../../README.md#output) with the preview, actual counts, conflicts
and the two lists. Name any data outside the archive's scope.

## Done when

The preview and each Home's final contents have separate results or a blocker is recorded.

## Never

Do not use production backups, `--replace` or a live user's credentials. Keep archives private.
