# In Image Studio the picture is the page

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `plugins/multimodal-tools`, `packages/kit`, `packages/web`

[中文版](2026-12-25-image-studio-page.zh.md)

Image Studio was a long form beside an empty grey field. Without an image model its large button did nothing, and the reason stood under the whole form. Now the picture fills the page and its description is a message box below it. Without an image model the page says that first, with a button that opens Models.

## Details

- Colors, corners, font and text size are the app's, and the wallpaper shows behind the page. Before, Image Studio had a purple-grey palette of its own, and some text kept one size.
- The aspect ratio and the reference images are controls in the message box. Reference images can also be pasted or dropped on the page.
- While a picture is being made, a sheet in the chosen ratio stands in its place, and the send button cancels it.
- After ten seconds the sheet also says how long the image has taken so far.
- On the window's top row an app's switch, such as **History**, now looks pressed while what it shows is open, and can carry a hint.
- **Use as reference** takes a finished picture as the reference of the next one.
- What you write over an earlier description, or in a new one, stays there while you look at others, with its ratio and reference images.
- Several pictures of one description stand side by side. A press on a picture opens it large.
- The history is a list with small pictures instead of a menu of descriptions. It appears with the second picture.
- When the history can't be read, that stands in its place with **Try again**, and you can write and send meanwhile.
- After a failure the page gives the reason and offers **Try again**. A failed request also keeps the text and the reference images in the box.
- An installed copy takes the new page with its next update in App Center.
- `PromptInput` in penguin-kit keeps its text and files when `onSubmit` returns or resolves `false`.
- `ModelSelectorLogo` in penguin-kit draws a one-colour logo from its path (`mark`).
