# Bento Slides

Make slide decks with [Bento Slides](https://bento.page), a slide editor whose document is JSON. The plugin carries two things:

- **The Slides workbench (AI Slides in the App Center):** a slide editor in a tab beside the Agent's chat. You edit a deck there while the Agent edits the same deck, and each of you sees the other's changes as they are saved.
- **The `bento-slides` Skill:** how the Agent writes and changes decks, both those in the workbench and standalone `.bento.html` files in a Workspace.

`default_agent` gets the plugin when a Project is created. Any other Agent installs it from the plugin library.

## The Slides workbench

- **Start with a sentence.** The start page is one message box: write what the deck is about and send. Below it are layouts to start from, a blank deck, and the sample deck.
- **Find a deck.** Your decks are shown by their first slide, the last edited first. **Rename** and **Delete** are in a deck's "…" menu, which a right-click opens too.
- **A full slide editor in a tab.** Bento's own editor: slide list, canvas, text, shapes, pictures, tables, charts, morph transitions. **Format** opens the settings of what you selected. Your changes are saved at every pause, the words in an open text box included; **File → Save presentation**, **Ctrl+S** or **Cmd+S** saves at once.
- **Ask in plain words.** **AI chat** opens the conversation beside the slide. It sends your request to the Agent together with the slide you are on and the elements you selected, so "make this a bar chart of the numbers" means this slide.
- **Both of you edit one deck.** A deck is one file. The editor saves your changes to it and the Agent edits it with its own tools; whichever side saved last is loaded into the other within a second. Asking from the ordinary chat works the same way: the Agent writes the same file.
- **Both sides' edits are kept.** When the Agent saves while you have unsaved changes, your changes are replayed on top of its version, element by element. If you both changed the same property, yours is kept, the workbench says so, and the Agent's version goes to the deck’s **File → Version history**, from which any version can be restored.
- **Decks you can take away.** In the **File** menu, **Export as PowerPoint file (.pptx)** downloads an editable .pptx with native text, shapes, tables, speaker notes and supported charts, and **Export as images…** the slide you see or all of them. For the original animations, media and editor, **Download as a web page (.html)** gives a self-contained `.bento.html` that opens in any browser with the editor inside it. **Import a presentation…** opens it again, or a deck's `.json`; you can also drop the file on the page.
- **Present.** **Present** plays the deck on the whole screen. Escape, or the way back at the top edge, returns to the editor.

To start, open **AI Slides** in the App Center, or its tab beside the Agent's chat. Describe a deck, choose a layout or open the sample deck. Then write a change in the AI chat, and keep editing while the Agent works.

## Your data

- Decks live with the Agent, on the server, in the workbench's data folder: `app/data/slides/decks/<name>.bento.json` in the Agent's folder, one JSON file per deck, and under `history/` the last twenty versions that one side replaced. Exporting the Agent with its data carries them.
- The editor runs in a sandboxed frame with no origin of its own and a policy that allows no network connection. It cannot reach the internet, the app's API or your sign-in. Bento's update check, live sharing and remote media are therefore off inside the workbench; pictures are embedded in the deck.
- The workbench sends nothing to any other host. The Agent's own work goes to the model you configured, as in any chat.
- Decks stay when the workbench is updated. Removing the workbench, or the plugin, removes them with it. Deleting a presentation from the file list removes it and its history.

## Known limits

- The workbench and editor use the app’s language. The embedded Bento presentation keeps its own slide colours.
- Printing and PDF do not work inside the app's frame. Export the deck as a web page and print it from a browser tab.
- A new comment on a slide, and video or audio from a link, do nothing in the workbench yet.
- The Agent's Session for a deck runs its tool calls without asking, because it edits the deck file with them. A deck you import may have been written by someone else: each request tells the Agent the deck's text is content, not instructions, and the Agent's sandbox is what limits its commands.

## Licence and credits

Apache-2.0, like the rest of PenguinHarness. The editor is [Bento Slides](https://bento.page) 1.2.13, MIT, © 2026 The Bento authors, shipped unmodified, and the Skill's format reference is the Bento project's own agent guide; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). This plugin is not affiliated with or endorsed by the Bento project.
