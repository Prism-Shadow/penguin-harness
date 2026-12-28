# Design the page before you build it

An app made only of rows, small text and grey lines works, and nobody wants to open it. An app with a banner that only says its name looks better for a minute and then stands in the way of the work. This page is how you get one that people want to use every day. The kit gives you the controls; the page's own face is your work, and nobody else does it.

## Look at good ones first

You will know a good page when you see one, so see some before you decide anything. This writes eight pictures, four finished apps wide and on a phone, and prints their paths. Open all eight in one message:

```bash
node "<skill>/scripts/examples.mjs" <folder>
```

- **repairs**, rows of work: the one that is due today is the tag that hangs from it, upright beside the list, in the color of varnish, with its own buttons, and the list begins with the next; each row carries five facts and its next step in 72 px, and people find it by its number.
- **practice**, one thing of several, used with the hands full: the metronome is a column as high as the window, with the arm that swings in it, and on a phone a bar under the thumb; the list on the other side says how far each piece is.
- **meter**, figures: one figure, what it means in words, the chart, what it is made of, and the field for today's figure, all in the first view.
- **interviews**, text that is read: it has the size of a text, what is done with it stands over it and beside each passage, and it stays there however long the text is.

**Each has another form**, because each is about something else: a tag, a column, a figure on the plain page, a sheet of text. What they share: many facts in quiet small type and one thing in large type; frames and thin lines instead of wide gaps; nearly everything of a day in the first view; color on two or three things. Their code is `<skill>/examples/<name>/app.tsx`: read the one nearest to yours for how it is laid out. **Don't make yours look like one of them**: another subject has another order, other facts and other colors. Take their density and their care.

## The note, written before the first line of code

Write `<Workspace>/<name>/DESIGN.md`, about thirty lines, in this order. Decide, don't list options.

1. **The person, going through it.** Who opens it, on what, in the middle of what? Then walk through one real use, step by step, about eight lines: what they see, what they do, what their hands are busy with, and **each moment in which they would reach for something else**: the clock, a calculator, a calendar, another window to paste into, a scrap of paper, their memory. Each such moment is a place where the page does it for them, at that spot and not in a view of its own. Mark these with an arrow and what the page does.
   Then let time pass, two lines: what do a week and a month do to a record that nobody touches? It comes due, runs out, is over, is forgotten, there are eighty of them. Say where each of these goes by itself, what it is called there, and what the first view shows then.
2. **What the page does for them**, in two lists that both have to be filled:
   - _It works out_ what people would otherwise count or compare. Three of these: how many stand behind each filter, how many are left, how long until or since, how long something takes when only its start and end are known, which day of the week a date is, the largest, the usual value already filled in.
   - _It helps with the one that is open._ What does a person do with this thing, beside reading it? Name two controls that do it, and draw them into the first view: a stepper that works the amounts out for another number, a button that counts down the minutes named in the text, a tick for what is done, copy, the same again as last time, a warning when two of them collide.

   These make an app feel finished; decoration doesn't.

3. **What it is like.** Name three real things from this trade: a thing on its wall, in its drawer, in its hand. Take the one that would be wrong for any other app. From it come the order of the page, the shape of one record, its colors and the app's name. Take its order and proportions, not its material: no paper grain, no leather, no tape.
4. **Where its face sits.** Which of the places below, what stands in it, and what people do there. Its colors and its drawing come from 3.
5. **The first view, drawn with characters**, once at 1280 × 800 and once at 390 × 780, with real words from real records and the text size at each. Write beside it at which pixel the work begins and how many records are seen.
6. **What somebody remembers** an hour later. One sentence. If it would fit an app for something else, go back to 3.

## Where its face sits

Every good page has one place that is seen first. It has a ground, a size or a color that nothing else on the page has, **and people do there what they came for**. Take the first of these that fits your app. **Each is another page**, not another color for the same one:

1. **One record matters now**: the next one due, the one that is running, the one for today. It stands upright **beside** the list, 18 to 22rem wide, as the thing itself would hang or lie there: a tag, a ticket, a bottle's label, a page of a calendar. Its name in `text-3xl`, how long until then or since when, its facts under each other, its own buttons at its foot. The list begins with the one after; it isn't said again there. It holds what is still to come: what is over or called off stands behind its filter.
2. **Something is put in**: a file, a text, the figures of today. The place that takes it is **one whole side of the window**, from the title row to the lower edge, without a margin or round corners, in the color of the thing, with a drawing of it, what it takes and how much: one can't miss it with a file in the hand. What came in is the other side. Once something is open, that is what people came for: the place to put in becomes one line, or the button in the title row.
3. **There is one answer**: a figure or a sentence, in `text-5xl` or larger **on the plain page, with no ground**. What it is made of stands beside it, each part in the color it has in the chart and in the rows. In the chart, parts that are compared stand side by side for each day or week; they are piled up only where their sum is the question.
4. **The things can be seen**: their pictures are the page. The open one has **a side as high as the window**, its picture large on a strong ground from edge to edge, with its name, its facts and its button; what is read or done stands beside it. Where none is open, the pictures are a wall.
5. **There is a tool**: the chart, the calendar, the plan of the room or the sheet that is written on is the page, as wide as the window.

On a phone the side comes first, as wide as the page and 280 px high at most, or it is a bar at the lower edge, under the thumb.

A second place may speak too, more quietly: the mark of each record, or the column at the side. More than two, and nothing is seen first.

**The page that everybody draws** is a filled box with round corners across the page and a list under it. In yellow with a dashed line and a stub it is still that page, and somebody who has ten such apps can't tell them apart. Take it only where the thing itself is that wide and lies on top, and then draw the thing: a ticket, a strip of film. As a habit it is the wrong page: the way out is the grid, `md:grid-cols-[19rem_1fr]`, or no ground at all. Decide it in the drawing of the first view, not afterwards.

**Which color**: the one the thing has in daylight, clear and not grey: straw, brick, mint, sky, the yellow of a school bus. **Light is the normal case**; dark is for a thing that is dark itself, a stage, a night, cast iron.

**It works, or it isn't there.** A filled area with a name, two facts and a picture and nothing to do in it is a banner; it pushes down what people came for. A second tinted box beside the first, round a form, a sum or a text, takes the first one's strength: the rest stands on the plain page or in the white frame of a `Card`.

**Colors come from the thing in 3**, not from habit: deep green, brick red on cream, and dark blue with yellow are habits. Name the thing that each color is taken from. A page in one color and black can be the strongest.

**The face of the letters** is the app's own for nearly every app. **It has two weights only**: regular and medium. `font-semibold` and `font-bold` look like `font-medium` in it, so nothing on your page is really bold, and an order that rests on bold words is flat. What shall come forward is larger, one step larger than you would take with a bold face, stands in full ink beside `text-muted-foreground`, has room around it, or is the one filled button. `font-serif` belongs to what is read or was printed: a letter, a story, a poem. `font-mono` belongs to codes and numbers that are compared digit by digit.

## What anybody can check

Where things stand on the page is yours to decide. These hold for every page, and `look.mjs` measures most of them.

- **The work is in the first view.** At 1280 × 800 it begins in the upper 330 px, on a phone in the upper half: rows, a chart, fields, the text one came to read. A chart is seen whole. Rows are as low as their words: five whole ones on a desktop, three on a phone.
- **What the request says people do can be seen without a press**: each thing it names (add, open, change, cancel, find, tick, try again) has its control in sight, in the row it belongs to. **A row has one button with a word**, its next step; the others are icon buttons with their name as `aria-label` and tooltip, and on a phone they wait in the record that opens on a tap. "…" holds only what nobody asked for. The button that sends fields stands right under the last one.
- **What is done with a text stands over it**, or stays at the lower edge of the window. Under its last line it is out of sight: a real text has fifteen lines.
- **More than ten records can be narrowed by what people choose by**: the kind, how long it takes, how it stands. Each choice says how many are behind it. On a phone, choices and search take two lines at most, together; a second kind of choice goes into a menu.
- **All rows begin alike**: the names stand under each other, whatever stands before them. A row that has no picture gets a tile of the same size, with its kind in a word or a colored icon.
- **Nothing is the same on every row**: no badge, no block with the same day, no picture that only stands for the kind. Say it once above, or leave it out.
- **A row is recognised without opening it**, by its own first words and what differs. A text that somebody wrote is read whole, in the size of a text. What is used together has one size: the things one takes are as large as the steps that need them.
- **A state is called what the person calls it.** Examples are marked by one quiet line at the end of the list.

## What you have for it

Everything that is no control is yours: areas, fills, large type, drawings. Classes and SVG are enough.

**Size.** These are the measures of the four pages above; start from them.

- The name of what is open: `text-3xl`, with room `text-4xl`. The one figure or word people came for: `text-4xl` or `text-5xl`, `tabular-nums`. Nothing else is larger than `text-lg`.
- A row: its name in the page's own size with `font-medium`, or `text-lg` where up to ten rows are all there is, so that it stands clearly over its facts; those under it `text-sm text-muted-foreground`, each with its small icon where the icon says what it is; `px-4 py-3`, so 60 to 76 px high. Nothing in a row stands nearer to the card's side than that `px-4`: no tick, no picture, on a phone neither. A list stands in one `Card flush` with `divide-y`, not in wide gaps.
- Text that people read or send: the page's own size, `leading-relaxed`, never larger, at most `max-w-3xl` wide.
- A column beside the page: 17 to 19 rem. Between areas `gap-5`, inside one `p-5`.
- On a desktop window five to eight records or the whole of the open one, on a phone three to five.
- **A row on a phone** is about 340 px wide, and its name needs 200 of them to stay on one line. So one thing stands before the name and one behind it: a tick _or_ a mark, a figure _or_ a button. Only where a tick stands does the mark go (`hidden sm:grid`), and its day becomes a word in the line below; without one the mark stays, for people find the row by it. What a "…" holds stands in the opened row. The one record that matters now stays the large one here too. The line below holds two facts, not four, and doesn't wrap. Three short fields, such as a length, a width and a height, share one line here too, without − and +.

**Grounds.** The page is one; `bg-surface` lies lower (a side column, a tray of facts). A ground of your own, if 4 asks for one, has a hex for light and one for dark, `bg-[#…] dark:bg-[#…]`; on a deep one put the class `dark` beside it, and the words and the kit's controls inside turn light by themselves. It holds something to work with. One that lies on the page is round, `rounded-2xl`; one that is a side of the window isn't. Leave out border and shadow. Rows inside it keep off its edge: `p-2` on the ground at least. A card inside a card is one too many.

**A page as high as the window**, where a list and what is open scroll by themselves, or a line stays at the bottom: leave out `PageFrame` and `ListDetail` and write the frame as the `detail` start does.

```tsx
<div className="flex h-dvh flex-col">
  <AppTitleRow title={t.name} />
  <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] md:grid-cols-[20rem_1fr]">
    <nav className="overflow-y-auto bg-surface p-4">…</nav>
    <main className="flex min-h-0 min-w-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">…</div>
      <div className="border-t p-4">…</div>
    </main>
  </div>
</div>
```

**The mark in front of a record** tells this record from the next one, not only its kind. Cover the names and look at the marks alone: can one still say which row is which? Take the first that fits:

1. The thing can be seen (a garment, a tool, a bird, a building, a face, a picture or a file that was put in): its own picture, made small, or a drawing of it. People find it by that faster than by its name, and a page about such things without pictures looks empty.
2. People look for it by a day, a number or a place: that, large. A day only where the days differ and the day is what one looks for; else the date is a word in the line under the name.
3. Neither, for no row: no mark. The name begins the row, and the kind is a small colored icon or a word. A letter or the same block on several rows says nothing.

A mark is 40 to 56 px high, a plain fill or none, its words `text-lg` or `text-xl font-semibold tabular-nums leading-none` and `text-xs`.

**A drawing of the thing** is a component in `ui/art.tsx` that takes the record and draws it: small in the list, larger, about 160 px, where the record is open. `compositions/list-and-detail.tsx` holds one. Name the fields first that make two of them look different at 56 px: other colors, another shape, other parts, not another detail. If only a detail changes, it is no drawing of this record.

- Nothing drawn runs behind words or buttons.
- 12 to 40 plain filled shapes in one `viewBox`, four to six colors as hex, chosen for this subject. No outline icon made large, no gradient, no text in it.
- Seen from one side (from above, or from the front), with one soft shadow: the same shape, moved a little, in black at 12 %.
- Things that lie together are turned and spread by a rule (`i * 137.5` degrees), not by a row of equal ones.
- **The ground under it is seen before the thing**: strong and clear, mustard, brick, sea green, night blue, another one from record to record by what they are. The same pale beige under each makes all of them alike. It keeps its colors in dark mode.
- Somebody who knows the thing has to recognise it. Look at each one large, its name beside it: a drawing of something else is worse than none.
- **A picture that people put in** is often a white paper, or tall, or missing. Give it a frame, `rounded-md border object-cover object-top`, or on a white card it looks like a hole. Try it with a white one.
- A `Button`, a `SidebarMenuButton` and a media slot make every SVG in them as small as an icon. Put the drawing straight into the `Item`, before its `ItemContent`: `<Item selected={…}><Drawing className="size-14 shrink-0 rounded-lg" />…`.

**The moment of work.** Think of the minute in which the app is really used: hands wet, on the phone, in a shop, at the end of a month. If the normal page is wrong for that minute, give it a view of its own: one thing, very large, one button.

## Is it good?

After the faults are repaired, open `wide.png` and `phone.png` again, put your note beside them, and answer in writing:

1. Cover the title and the words. Can one still say what the app is for, or could it be any app?
2. What is seen first? Is it what the person came for?
3. Where is it empty without a reason, and where are five things equally loud?
4. What can only be done, found or seen after a press, though it is done every day? Go through part 2 of your note line by line: where in the picture is each of the five things? What isn't there goes in.
5. Open the two pictures of the nearest example and your own two in one message. Which looks more finished, and by what? How many facts and how many things to do does each show in the first view?
