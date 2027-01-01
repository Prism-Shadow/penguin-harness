---
title: Select the same Agent in another client
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  project: test Project with two Agents with similar names and distinct descriptions
  client: local HTTP client using a separate test sign-in
cost: 20
platforms: [linux, macos, windows]
---

## Goal

A developer building a shift dashboard wants the right instructions beside each name.
Can a client that does not load the Web App identify the same two Agents?

## Steps

1. In the Web App record the two Agents' names, descriptions and a harmless distinctive
   line of each system prompt in Settings (`s01-01-pair.png`). Keep the answer key
   separate from client setup.
2. Sign the client in to the same test server as the same user, following the Server API
   reference. Give it the two descriptions, not the IDs or the test lines.
   Request `GET /api/projects/<project>/agents`. Match the descriptions to
   IDs without relying on list order.
3. For each ID request `GET /api/projects/<project>/agents/<id>/config`. Read only the
   test line for comparison. Record which field contained it. A success code with no
   way to distinguish the pair is a different result from an incorrect match.
4. Repeat the two reads in reverse order. Compare with the Web App. Neither the client
   nor the Web App should need to start a Session.

## Record

In the [run output](../../README.md#output) keep the paths, statuses, selected public
fields, two test lines and any undocumented assumption. Omit cookies and full configs.

## Done when

Both matches are confirmed by content or the first missing contract is identified.

## Never

Do not copy the Web App's browser state, call private routes or configure a provider.
