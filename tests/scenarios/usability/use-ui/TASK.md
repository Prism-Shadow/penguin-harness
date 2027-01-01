---
title: Check the Web App on a fixed path, then explore freely
starts_from: install/from-ref
inputs:
  handover: <RUN>/install/from-ref/handover.md
  model_credential: a model provider and key the run may use, or "none"
cost: 45
platforms: [linux, macos, windows]
---

## Goal

Compare the same Web App controls across refs and platforms, then explore what happens
after using them. This tour gives away the route. For a discovery check, run
[resume-work](../resume-work/TASK.md) first with a separate participant.

## Steps

Read `handover.md` first and sign in to the server it names. Drive the browser yourself
(Playwright or the platform's own) and keep `oplog.md` from the first click: one line per action,
with the time, what was clicked or typed, and what the screen showed.

The fixed path. On every page, list the page's title, switches and buttons, each present or
absent, and take one screenshot per step (`s<nn>-01-<what>.png`):

1. **First page after sign-in.** Notices shown, the sidebar, the Project switcher.
2. **Project switcher.** Open it; list the entries and actions. Can you tell two Projects
   with the same role apart before choosing one? Record any label visible only on hover.
3. **New Session.** Inspect the composer. Type a distinctive draft, switch to another view
   and return. Record the text and selected Agent before and after. With a model credential
   authorized in the plan, configure it under Models if necessary. Start a Session with the
   test draft and record the result. With `none`, record what the app offers without sending.
   Mark only the checks that need a Session as blocked and continue the other steps.
   When choosing a working directory, confirm the typed path (Enter) before using it, and record
   whether the chosen directory is the one the Session got.
4. **System settings.** Open every page, in both groups, and record each page's controls.
5. **Files.** In the Session from step 3, open Files, create a folder and save a text file
   inside it with a short test phrase. Leave the panel, then reopen the file and read it back.
   Without a Session, try Files beside the selected test folder under New chat. Record
   this separately: it does not check whether a Session received the selected folder.
6. **Models.** The providers listed and the actions offered for each.
7. **Sandbox.** Where sandboxing is offered (settings, or a Session's permissions); which backends
   are listed for this platform; whether one that does not apply to this platform reads as "not
   applicable" rather than as missing.

For a separate check with two disposable Projects, see
[switch-customers](../switch-customers/TASK.md).

Then explore freely for the rest of the budget: menus not on the path, the company mode switch,
resizing the window to a phone width, switching the interface language. Every finding gets its
own screenshot.

For every step, the counter-example is: a page that is blank, answers 404, shows raw JSON or an
untranslated key, or loses an element at some window size. Each is a finding; screenshot it as it
is.

## Record

In `<RUN>/usability/use-ui/`: `report.html` (the fixed path first, step by step, then the free
exploration), `shots/`, `oplog.md`, `issues.md`.

## Done when

Each fixed step has a screenshot and a present/absent list, or a reason it was blocked.
Free exploration has used its share of the budget and every finding is in `issues.md`.

## Never

- Change the server's sign-in, users or permissions beyond what a step asks for.
- Enter real credentials of anyone into the product; use only the credential the plan gives.
- Stop the server or edit the data root by hand; leave the environment as `handover.md` describes
  it, plus what the steps created through the UI.
- Report "looks fine" for a step without a screenshot that shows it.
