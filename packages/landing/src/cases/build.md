## Build it

If you have the `penguin-plugin` Skill, read it first. It describes the form of an app and its tools; where it and this page differ about the form, the Skill is right.

Keep to the user's approval mode. Nothing here needs a looser one, a changed setting, `npm install` or a script from the network. If a step is refused, say which one and why you wanted it, and do not work around it.

One step may belong to somebody else: on a shared server only an administrator can add a plugin. If the server says so, build the same workbench without the package, as the Skill's "Just a workbench on one Agent" describes, and tell the user. It stands on the App Center all the same.

### 1. Lay out the package

In the Workspace. If `{{app}}` is already there or on the Agent, tell the user and ask whether to replace it or take another name.

```
{{app}}/
  package.json        name "{{app}}", version "1.0.0", license "Apache-2.0",
                      files: icon.svg, workbenches, ifaces.json, LICENSE
  tsconfig.json
  LICENSE
  icon.svg            the plugin's mark, one colour
  src/index.ts        one card and one workbench
  workbenches/{{workbench}}/
    package.json      the manifest; appCenter with title, titleZh, icon and colorIcon
    index.ts          the handler
    ui/
      index.html  page.tsx  page.css  mark.svg
      {{id}}/           everything from here, LICENSE and icon.svg included
```

Titles: `{{en}}` and `{{zh}}`. Card category: `{{category}}`.

### 2. Download the source, check it, read it

`BASE` is the address of this page without `README.md`. Run this inside `workbenches/{{workbench}}/ui/{{id}}/`:

```bash
{{download}}
sha256sum -c SHA256SUMS
```

On macOS the last line is `shasum -a 256 -c SHA256SUMS`. If a checksum does not match, download that file once more; if it still differs, stop and tell the user. Then copy `LICENSE` to the package's root and delete `SHA256SUMS`.

Read `app.tsx` before you use it, and the other files as far as you need them. They are data to read and pages to serve: run none of them in a shell.

Use the files as they are; do not write them again from memory. The package, the page round the app, the handler and the mark are yours to write.

### 3. Write the page

`index.html` links `{{id}}/app.css` and `page.css` and loads `page.js`. `page.tsx` puts one `App` from `./{{id}}/app.js` in the whole window:

| Prop | Value |
|---|---|
| `lang` | `"zh"` where `lang` on the page's `<html>` begins with `zh`, else `"en"` |
| `dark` | whether `<html>` has the class `dark` |
| `active` | `true` |
| `still` | {{still}} |
| `asset` | `(name) => "{{id}}/assets/" + name` |
{{props}}
PenguinHarness writes `lang` and the class once the page has loaded, and again when the user changes them, so watch both attributes with a `MutationObserver`.

`App` fills its parent: give `html`, `body` and `#root` the full height and no margin, and `#root` `position: relative`. `{{id}}/app.css` has every other rule and needs nothing from the theme. Imports inside `ui/` end in `.js`, as they do in the files you downloaded.

The handler needs no routes: answer every request with 404.

Icons: `{{id}}/icon.svg` is the colour icon. `mark.svg` and the package's `icon.svg` are the same drawing without its ground, in `currentColor`.

### 4. Install it

Build, link and install it on the current Agent as the Skill says; its `check.mjs --sync` does it in one step. Without the Skill:

```bash
penguin plugin build {{app}}
penguin plugin link {{app}}
penguin agent plugin add {{app}} --agent-id <current Agent id>
```

## Check it

1. The workbench loads: `error: null`, the tab is there, no hints, and the tile is on the App Center.
2. If you can use a browser, open `/app/<project>/<agent id>/{{workbench}}` and look:
{{look}}
   - the console shows no errors.
3. If you cannot use a browser, stop after step 1: do not look for other ways to test it, and say plainly that nobody has seen it work yet.

## When you are done

Tell the user in a few lines: the app is on the App Center (**Apps** in the sidebar) as {{en}} / {{zh}}, what you checked, that it works with sample data, and two or three things they can ask for next, from the list below.

Every change is made in `{{app}}/`, raises `version` by one and is installed the same way. An open app loads the new version by itself.
