---
category: utilities
still: '`true`: here it waits for the user, while on the home page it first shows itself at work'
look:
- one large and several small synthetic pictures of cars stand there, each plate in a blue box with the letters that were read;
- V1 and V2 switch what was read on every picture, and the curve and the bars beside them;
- another kind of weather or another plate draws a new large picture, and a few moments later its seven letters and the time it took stand below it;
- the model files load: no message says that the model did not load;
---
Reads license plates with a small model that runs in the browser, and shows how good each version of that model is. It was trained and tested on synthetic pictures.

## The app

- **The wall**: six synthetic pictures from the test, each with the box the model found and the letters it read. Wrong letters are red. A click brings a picture to the large place.
- **The large picture** can be changed: another car, by day or by night, in rain or dirty, and with any plate of seven letters or digits (there is no I and no O, as on real plates). It is drawn by arithmetic in the page, and then both versions of the model read it, right there.
- **Two versions**: V1 learned from daylight pictures only, V2 went on with night, rain and dirt.
- **Accuracy, curve, size**: all of it was measured in the training run that made the two model files, the accuracy on 1,000 synthetic pictures that it never saw. Do not change these figures; a new training run brings its own.

Every picture is synthetic: the plates, the letters and the car park are drawn by a program. The model has never seen a photograph: **it will not read real ones well** until it has been trained on them. Say so to the user when you hand the app over.

## The files

| File | What it is |
|---|---|
| `app.tsx`, `app.css`, `strings.ts` | the screen and its words, in both languages |
| `camera.ts` | draws the large picture bit by bit and has both versions read it |
| `read.ts` | the model: finds the plate's four corners, lays the plate flat, names its letters |
| `net.ts` | the neural network itself, without any library: forward, backward, 8-bit weights |
| `learn.ts` | one step of training |
| `picture.ts`, `glyphs.ts` | the synthetic pictures and the lettering on the plates |
| `report.ts` | what the training run measured |
| `assets/v1.bin`, `assets/v2.bin` | the weights of the two versions |
| `assets/1.webp` to `assets/6.webp` | the pictures on the wall |

{{build}}

| The user says | What to do |
|---|---|
| Let me drop in my own photo (让我上传照片) | an upload that is scaled to 480 × 300, turned to grey and given to `Reader.read`. Tell them beforehand that this model knows synthetic plates only |
| Train it on our camera's pictures (用我们摄像头的画面训练) | needs a few hundred of their pictures with the right text. Write a small training script around `lesson` and `Steps` from `learn.ts`; it runs on the processor with Node.js, after the user has agreed to it |
| Show what it gets wrong (列出识别错误的画面) | `report.ts` has the readings of the pictures on the wall; go through new scenes with `sceneOf` and keep the wrong ones |
| Alert me when a certain plate appears (出现指定车牌时提醒我) | a list of plates compared with each reading, and a mark on the picture |
