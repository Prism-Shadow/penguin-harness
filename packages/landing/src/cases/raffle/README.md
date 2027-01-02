---
category: utilities
props: |
  | `keep` | `"holiday-raffle"`: the guest list and the winners stay when the page is loaded anew. With it the raffle begins with nobody drawn |
still: '`true` where `(prefers-reduced-motion: reduce)` matches: nothing moves then until the user acts'
look:
- the guests' names stand on rings round a golden disc, with three prizes below;
- the large button sets the rings turning, a second press stops them, and the winners' names stand in the disc;
- the count of that prize goes up, and after a reload the winners are still there;
- a small picture of the winners' film hangs at the top: a closed red curtain that cannot be pressed until somebody is drawn, then the winner on stage; it opens the film, which plays to its end and can be closed;
---
The raffle of a company's holiday party for the big screen: everybody's name on rings round a golden disc, three prizes, and a short film of the winners at the end.

## The app

- **Draw**: one press sets the rings going, the next one stops them (they stop by themselves after seven seconds), and whoever was picked comes to rest in the disc. The pick is made with the browser's cryptographic random numbers, never by where a ring happens to stop.
- **Prizes**: the grand prize for one guest, the second for three, the third for five. Nobody wins twice. A prize that is fully drawn can be drawn again; its winners are in again then.
- **Guest list**: one name a line, pasted or typed. Saving a new list clears the winners.
- **Winners' film**: five shots with the winners' names in them, painted live on a canvas as the film runs: snow outside the office, the party, a gift that opens, the grand prize on stage, fireworks from the roof. There is no video file. Its small picture on the big screen changes with the winner; before the first draw it shows the closed curtain and cannot be pressed.

All names are invented; the user puts in their own list.

## The files

| File | What it is |
|---|---|
| `app.tsx`, `app.css` | the screen: disc, prizes, buttons, guest list |
| `rings.ts` | the rings of names and the confetti, drawn on a canvas |
| `draw.ts` | who wins: picking without repeats, reading a guest list |
| `film.tsx` | the winners' film: its small picture, playing, closing |
| `shots.ts` | the film shot by shot: what is in each picture and how the camera moves |
| `studio.ts` | what the shots are made of: layers, people, lights, snow, confetti |
| `strings.ts` | the words, the prizes and the sample guests |

{{build}}

| The user says | What to do |
|---|---|
| Use our prizes | `PRIZES` in `strings.ts`; the number of winners is `count` |
| Here is our guest list | write it into `GUESTS` in `strings.ts`, or tell them the list button takes it |
| Use our logo and colours | the head in `app.tsx`, the colours at the top of `app.css` |
| Make the film a real video | the film is painted live, so that it always has the right winners; a video file can be recorded from its canvas with `MediaRecorder`. For filmed footage they need a video model set up in PenguinHarness; without one say so |
| Draw again for somebody absent | a button beside each name in the disc that takes this one out and picks another |
