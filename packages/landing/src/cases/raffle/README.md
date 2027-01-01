---
category: utilities
props: |
  | `keep` | `"holiday-raffle"`: the guest list and the winners stay when the page is loaded anew. With it the raffle begins with nobody drawn |
still: '`true` where `(prefers-reduced-motion: reduce)` matches: nothing moves then until the user acts'
look:
- the guests' names stand on rings round a golden disc, with three prizes below;
- the large button sets the rings turning, a second press stops them, and the winners' names stand in the disc;
- the count of that prize goes up, and after a reload the winners are still there;
- the winners' film plays and can be closed;
---
The raffle of a year-end party for the big screen: everybody's name on rings round a golden disc, three prizes, and a short film of the winners at the end.

## The app

- **Draw**: one press sets the rings going, the next one stops them (they stop by themselves after seven seconds), and whoever was picked comes to rest in the disc. The pick is made with the browser's cryptographic random numbers, never by where a ring happens to stop.
- **Prizes**: first prize for one guest, second for three, third for five. Nobody wins twice. A prize that is fully drawn can be drawn again; its winners are in again then.
- **Guest list**: one name a line, pasted or typed. Saving a new list clears the winners.
- **Winners' film**: every prize with its winners in turn, made of text and light, no video file.

All names are invented, in Chinese and English; the user puts in their own list.

## The files

| File | What it is |
|---|---|
| `app.tsx`, `app.css` | the screen: disc, prizes, buttons, guest list |
| `rings.ts` | the rings of names and the confetti, drawn on a canvas |
| `draw.ts` | who wins: picking without repeats, reading a guest list |
| `film.tsx` | the winners' film |
| `strings.ts` | the words, the prizes and the sample guests, in both languages |

{{build}}

| The user says | What to do |
|---|---|
| Use our prizes (换成我们的奖品) | the prizes in `strings.ts`; the number of winners is `count` |
| Here is our guest list (这是参加的同事名单) | write it into `guests` in `strings.ts`, or tell them the list button takes it |
| Use our logo and colours (用我们的标志和颜色) | the head in `app.tsx`, the colours at the top of `app.css` |
| Make the film a real video (把祝贺片做成真正的视频) | needs a video model the user has set up in PenguinHarness. Without one say so, and leave the film as it is |
| Draw again for somebody absent (有人不在场，补抽一位) | a button beside each name in the disc that takes this one out and picks another |
