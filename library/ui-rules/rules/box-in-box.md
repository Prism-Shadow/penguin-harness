---
id: box-in-box
checked by: drawn
for: our screens, Agents' pages
level: advice
from: DESIGN.md, Principles 3 and Elevation
ruled: 2026-12-25, cards in cards were refused
---

# No box with a line round it stands inside another.

**带边线的框里不再套带边线的框。**

- **Why:** Each frame asks to be looked at, so the content comes last.
- **为什么：** 每个框都在抢注意力，内容反而排在最后。
- **Instead:** Space or one `Separator` between the parts; `ItemGroup` for rows.

## Not when

- The inner one is a control, a table, code, a picture, or a dashed place to drop into.
- The outer one is the window’s own frame.
- The inner one has only a quiet fill.

## Bad

```html
<style>body{font:16px sans-serif;margin:24px;color:#222;background:#fff} ul{list-style:none;padding:0} button{background:#fff;border:1px solid #bbb;border-radius:8px;padding:8px 12px} .main{background:#222;color:#fff} :focus-visible{outline:2px solid #06c;outline-offset:2px} .card{width:400px;padding:16px;border:1px solid #ddd;border-radius:12px} .card .card{width:300px} .fill{background:#f4f4f4;padding:12px}</style>
<h1>Order</h1><section class="card"><h2>Customer</h2><div class="card">Li Wei, Hangzhou</div></section>
```

## Good

```html
<style>body{font:16px sans-serif;margin:24px;color:#222;background:#fff} ul{list-style:none;padding:0} button{background:#fff;border:1px solid #bbb;border-radius:8px;padding:8px 12px} .main{background:#222;color:#fff} :focus-visible{outline:2px solid #06c;outline-offset:2px} .card{width:400px;padding:16px;border:1px solid #ddd;border-radius:12px} .card .card{width:300px} .fill{background:#f4f4f4;padding:12px}</style>
<h1>Order</h1><section class="card"><h2>Customer</h2><div class="fill">Li Wei, Hangzhou</div><table class="card"><tr><td>Tea</td><td>12</td></tr></table><div class="card"><pre tabindex="0" role="region" aria-label="Code">pnpm install
pnpm build</pre></div><div aria-hidden="true"><div class="card">A small picture of an approval, drawn with boxes</div></div><div class="card"><code>pnpm publish --access public</code></div><div class="card"><div><textarea aria-label="Message"></textarea></div><button>Send</button></div><label>Note <input></label></section>
```
