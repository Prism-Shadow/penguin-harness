---
id: edge-and-shadow
checked by: drawn
for: our screens, Agents' pages
level: problem
from: DESIGN.md, Elevation; DESIGN.zh.md, 层级
ruled: 2026-12-24 (App Center), 2026-12-25 (model library)
---

# A card is a quiet fill or a hairline, never a line with a small shadow.

**卡片要么是安静的填充，要么是一条发丝线，绝不用边线加小阴影。**

- **Why:** A shadow close under an outline looks cheap, and on every card it says nothing.
- **为什么：** 描边下面紧贴一道阴影显得廉价，每张卡片都有时也说明不了什么。
- **Instead:** `<Card>` or `<Card interactive>` as they are. Under the pointer the ground changes; the card does not lift.

## Not when

- It floats over the page: a menu, a dialog, a thing being dragged.
- The shadow is wide and faint, as on the App Center’s tiles, the one named exception.
- It is a control.

## Bad

```html
<style>body{font:16px sans-serif;margin:24px;color:#222;background:#fff} ul{list-style:none;padding:0} button{background:#fff;border:1px solid #bbb;border-radius:8px;padding:8px 12px} .main{background:#222;color:#fff} :focus-visible{outline:2px solid #06c;outline-offset:2px} section{width:300px;padding:16px;margin-bottom:16px;border-radius:12px} .card{border:1px solid #ddd} .up{box-shadow:0 0 2px rgba(0,0,0,.12),0 2px 4px rgba(0,0,0,.14)} .wide{box-shadow:0 14px 36px -14px rgba(0,0,0,.14)} .fill{background:#f4f4f4}</style>
<h1>Models</h1><section class="card up"><h2>Fast</h2><p>Answers at once</p></section>
```

## Good

```html
<style>body{font:16px sans-serif;margin:24px;color:#222;background:#fff} ul{list-style:none;padding:0} button{background:#fff;border:1px solid #bbb;border-radius:8px;padding:8px 12px} .main{background:#222;color:#fff} :focus-visible{outline:2px solid #06c;outline-offset:2px} section{width:300px;padding:16px;margin-bottom:16px;border-radius:12px} .card{border:1px solid #ddd} .up{box-shadow:0 0 2px rgba(0,0,0,.12),0 2px 4px rgba(0,0,0,.14)} .wide{box-shadow:0 14px 36px -14px rgba(0,0,0,.14)} .fill{background:#f4f4f4}</style>
<h1>Models</h1><section class="card"><h2>Fast</h2><p>Answers at once</p></section><section class="card wide"><h2>App</h2><p>Opens an app</p></section><section class="fill"><h2>Deep</h2><p>Thinks first</p></section>
```
