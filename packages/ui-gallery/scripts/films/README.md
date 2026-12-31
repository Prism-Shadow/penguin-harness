# Films of the app

Short films of the real Web App for the public site. The gallery's build of `packages/web` runs
against its demo API; a scene says what the server would send and where the pointer goes; the page's
clock stands still between two frames, so the result does not depend on the machine.

## Make one

```sh
pnpm --filter @prismshadow/penguin-ui-gallery dev                # port 7372
node scripts/films/film.mjs hero --out /tmp/films                # zh + en, light + dark
node scripts/films/film.mjs hero --out /tmp/films --layout phone # the app's phone layout
node scripts/films/film.mjs raffle --out /tmp/films --layout card,phone-card
node scripts/films/film.mjs hero --out /tmp/look --lang zh --mode dark --still 0,5700,end
```

A film comes out as `<scene>-<layout>-<lang>-<mode>` in AV1 and H.264, with its first frame
(`.webp`) and its last (`-end.webp`). It needs an ffmpeg with x264, SVT-AV1 and libwebp. The files
do not go into this repository: see "Blog media" in the `penguin-harness-dev` skill.

Look at stills first (`--still`, about 15 s per variant). `desktop` is the whole window, `card` the
conversation with what is beside it, `phone` and `phone-card` the app's phone layout.

The dev server reloads its pages whenever a file of this package is saved, this folder included,
and that ends a film. To work on a scene while another one is filmed, run the scripts from a copy the
server does not watch, such as `node_modules/.films/<name>/`.

## Write a scene

A scene is a file in `scenes/` whose default export takes `{ lang, phone, now }` and returns:

- `route`, `length` (ms), and `scene`: the conversations, apps and files the page opens with. Build
  it with `scene()` of `scenes/common.mjs`; `history` is what the conversation says at the start.
- `before(stage)`, optional: clicks made before the film begins (`openApp` opens an app in the dock).
- `play(stage)`: what happens, each at a moment in ms.
- `clips`, optional: videos drawn from a page of `apps/`. `clip`, optional: the part of the window
  to photograph. `keys`, optional: moments the page can jump to (key frames).

In `play`:

| Call                                                   | What it does                                                                                                                                  |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `stage.say(ms, session, steps)`                        | records on the conversation's stream; `reply(text, length)` streams a text, `exec()` / `step()` start a tool call, `output(id, text)` ends it |
| `stage.send(ms, "status", session, "idle")`            | the turn ends                                                                                                                                 |
| `stage.send(ms, "app", app(...))`                      | a new version of an app: the open frame reloads                                                                                               |
| `stage.point(ms, target, options)`                     | the hand goes to `target` and clicks it                                                                                                       |
| `stage.watch(ms, target)`                              | the hand plays the video in `target`                                                                                                          |
| `stage.type(ms, text, length)`, `stage.press(ms, key)` | the keyboard                                                                                                                                  |
| `stage.agent(...)`, `stage.agentTypes(...)`            | the Agent's own pointer in the built-in browser                                                                                               |
| `stage.at(ms, run)`                                    | anything else                                                                                                                                 |

What an agent built is a small page in `apps/<id>/` (`index.html`, `icon.svg`), shown in the app's own
frame; it reads `?version=` and `?lang=` and uses the app's theme tokens.

Show only what the app does by itself, keep names generic, and put no measured figure in a scene.
