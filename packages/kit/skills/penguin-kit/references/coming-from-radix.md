# Coming from Radix

Most Radix habits fail at type-check. Three don’t.

Penguin Kit keeps shadcn/ui’s names and parts but runs on [Base UI](https://base-ui.com). Check the three silent ones first.

## Habits that fail silently

### A Combobox with only item children

The list opens, but typing does not filter it. Base UI filters the `items` array, so pass the options as `items` (here `fruits`, a `string[]`) and render the list from them:

```diff fragment
- <Combobox>
-   <ComboboxItem value="apple">Apple</ComboboxItem>
- </Combobox>
+ <Combobox items={fruits}>
+   <ComboboxList>
+     {(item) => (
+       <ComboboxItem key={item} value={item}>
+         {item}
+       </ComboboxItem>
+     )}
+   </ComboboxList>
+ </Combobox>
```

### A Select with no `items`

The trigger shows the raw value (`apple`), not the item’s label (`Apple`). SelectValue looks the label up in `items`, so pass them (here `fruits`, a `{ label, value }[]`):

```diff fragment
- <Select>
+ <Select items={fruits}>
```

### A button rendered as a link

It renders, then logs a Base UI error: the part expected a native `<button>`. Tell it the element is not one. Do the same for any trigger rendered as something other than a button:

```diff fragment
- <Button render={<a href="/x" />}>
+ <Button render={<a href="/x" />} nativeButton={false}>
```

## Habits that work as written

Menu items take `onSelect`, on dropdown, context menu and menubar items, checkbox and radio items included. It runs when the item is activated by pointer, Enter or Space, and `event.preventDefault()` keeps the menu open, as in Radix. Base UI’s `onClick` works too.

```tsx fragment
<DropdownMenuItem onSelect={handleSelect}>
```

`CommandDialog` renders its own `Command` root. Wrapping the children in `<Command>` also works, when you need `filter`, `shouldFilter` or `loop`.

```tsx fragment
<CommandDialog>
  <CommandInput />
  <CommandList>…</CommandList>
</CommandDialog>
```

The toast calls take Sonner’s options, and `toast.message`, `toast.custom` and `toast.dismiss(id?)` work. In `toast.promise`, `error` is optional: a rejection shows a generic error in the current language.

```tsx fragment
toast("Saved", { description, duration, action: { label, onClick } })
toast.promise(p, { loading, success })
```

`Toaster` takes `position`, `closeButton` and `duration`, but not `richColors`. [Toast](plugins/agent-development/skills/penguin-plugin/kit/toast.md) lists the other Sonner options and what to use instead.

```tsx fragment
<Toaster position="top-right" closeButton />
```

## Habits that need a different spelling

### `asChild`

Base UI composes through `render`. Every trigger and button takes it, and a link needs `nativeButton={false}` (above):

```diff fragment
- <Button asChild><a href="/x">Docs</a></Button>
+ <Button render={<a href="/x" />} nativeButton={false}>Docs</Button>
```

```diff fragment
- <DialogTrigger asChild><Button variant="outline">Open</Button></DialogTrigger>
+ <DialogTrigger render={<Button variant="outline" />}>Open</DialogTrigger>
```

### Tooltip delay

Base UI’s name for it. The kit waits 500 ms by default.

```diff fragment
- <TooltipProvider delayDuration={0}>
+ <TooltipProvider delay={0}>
```

### Select list position

Opens the list below the trigger instead of over it.

```diff fragment
- <SelectContent position="popper">
+ <SelectContent alignItemWithTrigger={false}>
```

### Select value changes

Base UI passes `string | null`, where `null` means nothing is selected, so a `useState("apple")` setter needs a fallback:

```diff fragment
- <Select onValueChange={setFruit}>
+ <Select onValueChange={(value) => setFruit(value ?? "apple")}>
```

With `items` and no `defaultValue`, annotate the parameter:

```tsx fragment
<Select items={fruits} onValueChange={(value: string | null) => setFruit(value ?? "apple")}>
```

### Escape and outside clicks

Every close goes through `onOpenChange` with a `reason`. For `onInteractOutside`, check `"outside-press"`.

```diff fragment
- <DialogContent onEscapeKeyDown={(e) => e.preventDefault()}>
+ <Dialog
+   onOpenChange={(open, details) => {
+     if (details.reason === "escape-key") details.cancel()
+   }}
+ >
```

### Accordion type

There is no `type` or `collapsible`. One item opens at a time, and clicking an open item closes it. The value is always an array:

```diff fragment
- <Accordion type="single" collapsible defaultValue="item-1">
+ <Accordion defaultValue={["item-1"]}>
```

For several items open at once, add `multiple`:

```diff fragment
- <Accordion type="multiple">
+ <Accordion multiple>
```

### ToggleGroup type

One item at a time by default; add `multiple` for several. The value is always an array.

```diff fragment
- <ToggleGroup type="single" defaultValue="a">
+ <ToggleGroup defaultValue={["a"]}>
```

### Slider value changes

Base UI passes `number | readonly number[]`, so a `useState([50])` setter takes a copy of the array:

```diff fragment
- <Slider defaultValue={[50]} onValueChange={setValue}>
+ <Slider
+   defaultValue={[50]}
+   onValueChange={(value) => setValue(Array.isArray(value) ? [...value] : [value])}
+ >
```

### HoverCard delays

The delays (`delay`, `closeDelay`) go on the trigger.

```diff fragment
- <HoverCard openDelay={200}>
+ <HoverCardTrigger delay={200}>
```

## The kit’s own strings

Built-in labels such as “Close” and “Loading” are English unless a `KitProvider` sets another language. See [i18n](i18n.md).
