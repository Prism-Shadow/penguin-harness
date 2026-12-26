# Upload original images: a per-account switch to send photos at full size and quality

- **Date:** 2026-12-14
- **Type:** feature
- **Scope:** `web`, `session`, `server`, `docs`
- **PR:** [#2228](https://github.com/Prism-Shadow/penguin-harness/pull/2228)

[中文版](2026-12-14-upload-original-images.zh.md)

The composer compresses every picked image to at most 2000 px and about 1.5 MB before it uploads. A new switch, **Upload original images**, sends photos at full size and quality instead.

- **Where it lives.** The second row of the settings at the bottom of the composer's **+** menu, under **Mid-run send mode**. It is off by default, takes effect on the click, keeps the menu open, and is kept with the account (`ui_prefs.uploadOriginalImages`), so every browser and the desktop app signed in to the account follow it. It applies to the images picked after it is switched, by any route: the + menu, paste or drop. Its hint stays on screen, touch screens included: photos keep full size and quality and use more data, and one over 3.75 MB or 8000 px is still compressed for the model.
- **What an original is.** The server passes an image to the model's provider as it is and never re-encodes it, so the composer keeps an original within the strictest single-image limits of the vision APIs: 8000 px on a side and 3.75 MB (Claude refuses an image whose base64 passes 5 MB). A JPEG, PNG, GIF or WebP within both goes up byte for byte. Past either, it is re-encoded at full size first (JPEG quality 0.92, then 0.85), and only then made smaller, a quarter off the long edge a step, never below the 2000 px copy it would have been with the switch off. A JPEG its EXIF turns is still drawn upright, and a HEIC photo is still converted.
- **Sturdier on phones.** A size the browser cannot draw or encode, such as a 48 MP photo past a phone's canvas limit, is passed over for the next smaller one instead of failing the image. This holds with the switch off too.
- **Docs.** The chat guide's attachments section says how images are compressed and what the switch changes.
