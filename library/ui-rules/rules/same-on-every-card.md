---
id: same-on-every-card
checked by: drawn, then a person or a model
for: our screens, Agents' pages
level: advice
from: DESIGN.md, Voice R9; DESIGN.zh.md, 文案 R9
ruled: 2026-12-25, the same fact on every card was refused
---

# What is the same on every card doesn’t belong on the card. Show what differs.

**每张卡片都一样的信息，不要写在卡片上；只写不同的。**

- **Why:** Repeated words hide the difference.
- **为什么：** 重复的字把真正的差别盖住了。
- **Instead:** Say it once above the list, or only on the cards that differ.

## Not when

- It is a unit, the name of a value beside it, or a column of a table.
- It is a button.
- It is a word in a chart or a drawing, such as its axis.

## Bad

```html
<style>body{font:16px sans-serif;margin:24px;color:#222;background:#fff} ul{list-style:none;padding:0} button{background:#fff;border:1px solid #bbb;border-radius:8px;padding:8px 12px} .main{background:#222;color:#fff} :focus-visible{outline:2px solid #06c;outline-offset:2px} li{height:90px;width:300px;border-bottom:1px solid #ddd} .far{margin-top:24px}</style>
<h1>Plugins</h1><ul><li><b>Slides</b><div class="far">Not set up yet</div></li><li><b>Goals</b><div class="far">Not set up yet</div></li><li><b>Storage</b><div class="far">Not set up yet</div></li><li><b>Browser</b><div class="far">Not set up yet</div></li></ul>
```

## Good

```html
<style>body{font:16px sans-serif;margin:24px;color:#222;background:#fff} ul{list-style:none;padding:0} button{background:#fff;border:1px solid #bbb;border-radius:8px;padding:8px 12px} .main{background:#222;color:#fff} :focus-visible{outline:2px solid #06c;outline-offset:2px} li{height:90px;width:300px;border-bottom:1px solid #ddd} .far{margin-top:24px}</style>
<h1>Stock</h1><ul><li><b>Tea</b><div class="far">In stock <i>12</i></div><svg width="80" height="20"><text x="0" y="14">Mon</text></svg></li><li><b>Milk</b><div class="far">In stock <i>7</i></div><svg width="80" height="20"><text x="0" y="14">Mon</text></svg></li><li><b>Rice</b><div class="far">In stock <i>30</i></div><svg width="80" height="20"><text x="0" y="14">Mon</text></svg></li><li><b>Salt</b><div class="far">In stock <i>4</i></div><svg width="80" height="20"><text x="0" y="14">Mon</text></svg></li></ul>
```
