---
id: main-action-repeated
checked by: drawn
for: our screens, Agents' pages
level: problem
from: DESIGN.md, Color; DESIGN.zh.md, 颜色
ruled: 2026-12-25, a black button in every row was refused
---

# A page has one main action. An action repeated in rows or cards is quiet.

**一页只有一个主操作。列表或卡片里重复的操作用安静的样式。**

- **Why:** When everything is loudest, nobody sees what to press.
- **为什么：** 到处都是最重的按钮，就看不出该按哪个。
- **Instead:** `<Button variant="outline">`; on a plain page a `<button>` without `wb-primary`.

## Not when

- It stands in an open dialog, which has a main action of its own.
- It says what is chosen: a tab, a filter, the page one is on.
- It is off.

## Bad

```html
<style>body{font:16px sans-serif;margin:24px;color:#222;background:#fff} ul{list-style:none;padding:0} button{background:#fff;border:1px solid #bbb;border-radius:8px;padding:8px 12px} .main{background:#222;color:#fff} :focus-visible{outline:2px solid #06c;outline-offset:2px}</style>
<h1>Quote</h1><ul><li>Logo <button class="main">Add</button></li><li>Website <button class="main">Add</button></li><li>Photos <button class="main">Add</button></li></ul><button class="main">Create quote</button>
```

## Good

```html
<style>body{font:16px sans-serif;margin:24px;color:#222;background:#fff} ul{list-style:none;padding:0} button{background:#fff;border:1px solid #bbb;border-radius:8px;padding:8px 12px} .main{background:#222;color:#fff} :focus-visible{outline:2px solid #06c;outline-offset:2px}</style>
<h1>Quote</h1><div role="tablist"><button role="tab" class="main" aria-selected="true">All</button></div><ul><li>Logo <button>Add</button></li><li>Website <button>Add</button></li><li>Photos <button>Add</button></li></ul><button class="main">Create quote</button>
```
