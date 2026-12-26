# What holds for every page

## Words

- A button is a verb and its object: "Add order", never "Submit" or "OK".
- An error says what happened and what to do, beside the place where it happened. No codes.
- An empty place says what will stand there and offers the first action.
- Say nothing about how the app was made, where it keeps its data or that it doesn't track. Leave out words that only praise.
- A sentence that names a condition is true at its edge: "below 6" is wrong when 6 counts too.
- Chinese takes full-width punctuation, and a space between Chinese and Latin words or numbers.

## The first look

The page opens at work, not as an empty form. When people need a stock before they can use the app (products, prices, categories), bring a small one of six to ten, and one finished piece made from it. `starts/document/ui/example.ts` shows how:

- It is marked as an example, one press removes it, and what somebody entered themselves stays.
- Where the page is empty, a quiet button "See an example" brings it back.
- Its things are plain and useful, with ordinary prices. Its people are plainly made up: "Example customer".

Never invent customers, reviews, sales or results that the user could take for real. An app that shows the user's own figures starts empty and says so.

## What somebody entered stays

- **Undo puts back only what was taken**, into the page as it is now. Never put a whole older state back: words typed since would go with it.
- **The page can be open in two windows.** A save sends what was changed, or what the page knew before, so that it doesn't write over the other window. The starts `list`, `board`, `settings` and `document` do it.
- **What is finished keeps its own words and prices.** A sent quote doesn't change when a product does.

## Trial records

Names of very different length, one in Chinese; small and large amounts; one record with nothing but its name; days in the past and next year. Take them out before you hand the app over, so that it opens at its first look.

## A narrow pane

The page stands in a window, and also in a pane beside the chat, sometimes only 320 px wide and 480 high. Keep what tells two things apart in sight: let `release/payments-eu` wrap before it ends like `release/payments-us`. Details that nobody needs for the choice go into the opened item. In a row the text gives way, never its action.

## A page that asks again every few seconds

- Give each row its record's `id` as `key`, and change only what is new. What somebody types, their selection, the open item and the place in the list stay.
- A later request that fails leaves the last good values on the page and says since when they are old. Only the first load may show a skeleton.
- Stop asking while the page is hidden (`document.visibilityState`).

## Enter in a field that sends

While somebody writes Chinese or Japanese, Enter picks a word. In a handler of your own, do nothing when `event.nativeEvent.isComposing || event.keyCode === 229` (Safari). `PromptInput` sees to it by itself.

## Which chart

- Bars compare things, a line shows change over time, a table gives exact figures. A pie only for two or three parts of a whole.
- Its title says what it shows. A bar starts at zero. One color for one kind of thing, others only when the kinds are the point.
- A chart with nothing in it is one sentence instead.

## Pictures

- Icons come from `lucide-react`. No emoji as an icon.
- A picture is a file under `ui/`, never a link to another site. When `penguin tools list` shows an image tool, make one: `penguin tools t2i '<what it shows>' --aspect-ratio 16:9 --out images --json`.
- Every picture has its size or its `AspectRatio`, so nothing moves when it arrives, and an `alt`.
