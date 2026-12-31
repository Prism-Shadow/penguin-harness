# Downloads fall back to a mirror by themselves

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `server`, `plugins`, `landing`, `ci`, `skills`
- **PR:** [#2607](https://github.com/Prism-Shadow/penguin-harness/pull/2607)

[中文版](2026-12-30-default-download-mirrors.zh.md)

Downloads that only had their original address now go on to a mirror reachable from mainland China when that address fails or goes silent. There is nothing to turn on.

## Details

- **Update check:** GitHub is asked first. When it fails, or has not answered within 0.8 s, the release mirror is asked too. Its answer carries no publish date.
- **Browser extension zip:** releases now copy `penguin-browser-extension.zip` to the release mirror. The link in the pairing steps points there when the browser cannot reach GitHub and the mirror has the file. Older releases have none there, so their link stays on GitHub.
- **WSL sandbox:** the base Linux image and its checksum come from the distribution's own site, then from the TUNA mirror. The image is always checked against the checksum. With **Package mirror** empty, packages come from the official archive, then from TUNA. An address set there is still the only one used, and the suggested Ubuntu one is now `http://`, since a fresh image cannot verify an `https://` one yet.
- **Home page:** the offline CLI packages follow the same choice between GitHub and the mirror as the download page.
- **Skills:** `llamafactory`, `vllm` and `ollama` each name what to use when PyPI, Hugging Face or ollama.com cannot be reached.
