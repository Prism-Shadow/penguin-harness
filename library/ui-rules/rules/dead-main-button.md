---
id: dead-main-button
checked by: drawn
for: our screens, Agents' pages
level: problem
from: patterns/forms, rule 9; patterns/disabled-and-read-only, rule 2
ruled: 2026-12-25, a dead main button with its reason elsewhere was refused
---

# The main button stays on and says what is missing when pressed. If it has to be off, the reason stands beside it.

**主按钮保持可按，按下后指出缺什么。确实不能按时，原因写在按钮旁边。**

- **Why:** A grey button without a reason leaves people guessing.
- **为什么：** 灰色按钮不说原因，人只能猜。
- **Instead:** A line such as “Choose a machine first.” / 「请先选择机器。」 beside the button, linked with `aria-describedby`.

## Not when

- The action is running and the button says so.
- It shows only an icon, as Send in an empty message box does.

## Bad

```html
<style>body{font:16px sans-serif;margin:24px;color:#222;background:#fff} ul{list-style:none;padding:0} button{background:#fff;border:1px solid #bbb;border-radius:8px;padding:8px 12px} .main{background:#222;color:#fff} :focus-visible{outline:2px solid #06c;outline-offset:2px} .far{margin-bottom:80px} [disabled]{opacity:.5}</style>
<h1>New chat</h1><p class="far">Machine: none</p><button class="main" disabled>Start the chat</button>
```

## Good

```html
<style>body{font:16px sans-serif;margin:24px;color:#222;background:#fff} ul{list-style:none;padding:0} button{background:#fff;border:1px solid #bbb;border-radius:8px;padding:8px 12px} .main{background:#222;color:#fff} :focus-visible{outline:2px solid #06c;outline-offset:2px} .far{margin-bottom:80px} [disabled]{opacity:.5}</style>
<h1>New chat</h1><p class="far">Machine: none</p><button class="main" disabled aria-describedby="why">Start the chat</button><p id="why">Choose a machine first.</p><button class="main far" disabled aria-busy="true">Saving</button>
```
