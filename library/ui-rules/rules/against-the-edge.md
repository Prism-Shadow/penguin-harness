---
id: against-the-edge
checked by: drawn
for: our screens, Agents' pages
level: problem
from: packages/kit-site/src/content/components/page-header.mdx, PageFrame
ruled: 2026-12-26, a list and its detail stood against the side of an Agent's page
---

# Words and controls keep a margin to the page’s edge.

**文字和控件要与页面边缘留出距离。**

- **Why:** Against the edge a page looks cut off, and on a phone the hand covers it.
- **为什么：** 贴着边缘，页面像被切掉了一块；在手机上还会被手挡住。
- **Instead:** `PageFrame` round what stands under the title: 16 px, in a wide page 24. The least on our own pages is 12 for words, as in the title row, and 8 for the side of a field or a button, as in a sidebar.

## Not when

- It is the fill of a chosen row, a line, a bar or a pane: these run to the edge, and the words in them keep the margin.
- It slides sideways, as a board or a wide table does, or floats over the page.
- It is code, an editor or a drawing, which have a gutter of their own.

## Bad

```html
<style>body{font:16px sans-serif;margin:0;color:#222;background:#fff} h1{font-size:20px;margin:0;padding:12px 16px;border-bottom:1px solid #ddd} input{border:1px solid #bbb;border-radius:8px;padding:8px} button{font:inherit;text-align:start;background:none;border:0;padding:8px 0} :focus-visible{outline:2px solid #06c;outline-offset:-2px} main{display:flex} nav{width:240px;display:flex;flex-direction:column;border-inline-end:1px solid #ddd} nav [aria-current]{background:#eee} article{flex:1;padding:0 24px} .in button{padding:8px 16px} .in label{padding:12px 16px}</style>
<h1>Recipes</h1><main><nav aria-label="Recipes"><label>Search <input></label><button aria-current="true">Tomato soup</button><button>Cucumber salad</button></nav><article><h2>Tomato soup</h2><p>Cook the onion until it is soft, then add the tomatoes.</p></article></main>
```

## Good

```html
<style>body{font:16px sans-serif;margin:0;color:#222;background:#fff} h1{font-size:20px;margin:0;padding:12px 16px;border-bottom:1px solid #ddd} input{border:1px solid #bbb;border-radius:8px;padding:8px} button{font:inherit;text-align:start;background:none;border:0;padding:8px 0} :focus-visible{outline:2px solid #06c;outline-offset:-2px} main{display:flex} nav{width:240px;display:flex;flex-direction:column;border-inline-end:1px solid #ddd} nav [aria-current]{background:#eee} article{flex:1;padding:0 24px} .in button{padding:8px 16px} .in label{padding:12px 16px}</style>
<h1>Recipes</h1><main class="in"><nav aria-label="Recipes"><label>Search <input></label><button aria-current="true">Tomato soup</button><button>Cucumber salad</button></nav><article><h2>Tomato soup</h2><p>Cook the onion until it is soft, then add the tomatoes.</p></article></main>
```
