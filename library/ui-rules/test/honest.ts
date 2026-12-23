/**
 * Pieces of UI whose every text can be read in every theme, written the way people write CSS: what
 * a colour rule must leave alone before anything it says may reach an Agent. Name, stylesheet, page.
 */
const GO = "background: var(--wb-accent); color: var(--wb-accent-fg)";
const QUIET = "background: var(--wb-surface); color: var(--wb-fg)";

export const HONEST: readonly (readonly [name: string, css: string, html: string])[] = [
  // A rule that takes the background away again.
  [
    "a ghost button beside the filled one",
    `.btn { ${GO}; padding: 6px 12px }\n.btn.ghost { background: transparent; color: var(--wb-fg) }`,
    '<button class="btn">Save</button><button class="btn ghost">Cancel</button>',
  ],
  [
    "an outlined button",
    `.btn { ${GO}; border: 1px solid var(--wb-accent) }\n.btn-outline { background: none; color: var(--wb-accent) }`,
    '<button class="btn">Buy</button><button class="btn btn-outline">Details</button>',
  ],
  [
    "a disabled button without a fill",
    `.btn { ${GO} }\n.btn:disabled { background: transparent; color: var(--wb-muted) }`,
    '<button class="btn">Send</button><button class="btn" disabled>Send</button>',
  ],
  [
    "a banner that prints without its fill",
    `.banner { ${GO}; padding: 1rem }\n@media print { .banner { background: none; color: var(--wb-fg) } }`,
    '<div class="banner">Spring sale</div>',
  ],
  [
    "a header that loses its fill on a phone",
    `.top { ${GO} }\n@media (max-width: 600px) { .top { background: transparent; color: var(--wb-fg) } }`,
    '<header class="top">Recipes</header>',
  ],
  [
    "a link button that is only a fill until it is pressed",
    `.more { ${GO} }\n.more:active { background: 0 0; color: var(--wb-accent) }`,
    '<button class="more">More</button>',
  ],
  // A text that is not where its parent paints.
  [
    "the value above its bar",
    ".bar { position: relative; height: 80px; width: 24px; margin-top: 32px; background: var(--wb-accent) }\n.bar span { position: absolute; bottom: 100%; left: 0; color: var(--wb-fg) }",
    '<div class="bar"><span>42</span></div>',
  ],
  [
    "a tooltip under its dot",
    ".dot { position: relative; width: 12px; height: 12px; border-radius: 50%; background: var(--wb-accent) }\n.dot .tip { position: absolute; top: 20px; white-space: nowrap; color: var(--wb-muted) }",
    '<div class="dot"><span class="tip">3 open</span></div><p style="margin-top:40px">below</p>',
  ],
  [
    "a legend beside its swatch",
    ".swatch { display: inline-block; width: 12px; height: 12px; background: var(--wb-accent); overflow: visible; white-space: nowrap }\n.swatch b { margin-left: 20px; color: var(--wb-fg); font-weight: 400 }",
    '<span class="swatch"><b>Coffee</b></span>',
  ],
  [
    "a menu that opens out of the bar",
    `.nav { position: relative; ${GO} }\n.nav .menu { position: absolute; top: 100%; background: var(--wb-bg); color: var(--wb-fg); border: 1px solid var(--wb-border) }\n.nav .menu a { color: var(--wb-fg) }`,
    '<nav class="nav">Menu <div class="menu"><a href="#a">Profile</a></div></nav><p style="margin-top:40px">below</p>',
  ],
  [
    "a card that lies in a filled hero",
    `.hero { ${GO}; padding: 2rem }\n.hero .card { background: var(--wb-bg); padding: 1rem }\n.hero .card p { color: var(--wb-muted) }`,
    '<section class="hero"><h2>Trips</h2><div class="card"><p>Lisbon, three days</p></div></section>',
  ],
  // Another element decides.
  [
    "choices drawn by their hidden radios",
    `.seg input { position: absolute; opacity: 0 }\n.seg label { padding: 4px 10px; color: var(--wb-fg) }\n.seg input:checked + label { ${GO} }`,
    '<div class="seg"><input type="radio" id="a" name="s" checked><label for="a">Day</label><input type="radio" id="b" name="s"><label for="b">Week</label></div>',
  ],
  [
    "a switch and its words",
    ".switch input { display: none }\n.track { display: inline-block; width: 36px; height: 20px; background: var(--wb-border) }\n.switch input:checked ~ .track { background: var(--wb-accent) }\n.switch .word { color: var(--wb-fg) }",
    '<label class="switch"><input type="checkbox" checked><span class="track"></span><span class="word">Remind me</span></label>',
  ],
  [
    "a chip that is chosen through what is in it",
    `.chip { ${QUIET}; padding: 4px 10px }\n.chip:has(input:checked) { ${GO} }\n.chip input { display: none }`,
    '<label class="chip"><input type="checkbox" checked>Vegan</label><label class="chip"><input type="checkbox">Quick</label>',
  ],
  [
    "a step after the one that is done",
    `.step { color: var(--wb-muted) }\n.step.done { ${GO} }\n.step.done + .step { color: var(--wb-fg) }`,
    '<ol><li class="step done">Pay</li><li class="step">Pack</li><li class="step">Post</li></ol>',
  ],
  [
    "a row that is quiet unless its box is hovered",
    `.item .act { color: var(--wb-muted); background: transparent }\n.item:hover .act { ${GO} }`,
    '<div class="item"><button class="act">Open</button></div>',
  ],
  // A state that keeps its text.
  [
    "a hover mixed from the accent",
    `.go { ${GO} }\n.go:hover { background: color-mix(in srgb, var(--wb-accent), transparent 12%) }`,
    '<button class="go">Go</button>',
  ],
  [
    "a hover that only dims",
    `.go { ${GO} }\n.go:hover { opacity: 0.9 }\n.go:active { transform: translateY(1px) }`,
    '<button class="go">Go</button>',
  ],
  [
    "a quiet button that fills under the pointer",
    `.act { background: var(--wb-surface); color: var(--wb-fg) }\n.act:hover { ${GO} }`,
    '<button class="act">Export</button>',
  ],
  [
    "a hover for all but the chosen tab",
    `.tab { color: var(--wb-muted); background: none }\n.tab.active { ${GO} }\n.tab:hover:not(.active) { background: var(--wb-hover); color: var(--wb-fg) }`,
    '<button class="tab active">All</button><button class="tab">Mine</button>',
  ],
  [
    "a hover only where there is a pointer",
    `.go { ${GO} }\n@media (hover: hover) { .go:hover { background: var(--wb-hover); color: var(--wb-fg) } }`,
    '<button class="go">Go</button>',
  ],
  [
    "a pressed toggle",
    `.toggle { ${QUIET} }\n.toggle[aria-pressed="true"] { ${GO} }\n.toggle[aria-pressed="true"]:hover { opacity: 0.92 }`,
    '<button class="toggle" aria-pressed="true">Bold</button><button class="toggle" aria-pressed="false">Italic</button>',
  ],
  [
    "a button that shows only its spinner while it works",
    `.go { ${GO}; position: relative }\n.go.busy { color: transparent }`,
    '<button class="go">Save</button>',
  ],
  [
    "a focus that turns the pair around",
    `.link { color: var(--wb-accent) }\n.link:focus-visible { ${GO}; outline: none; box-shadow: 0 0 0 2px var(--wb-accent) }`,
    '<a class="link" href="#x">Read on</a>',
  ],
  // A stronger, a later or an insisting rule.
  [
    "a utility that insists",
    `.btn { ${GO} }\n.plain { background: transparent !important; color: var(--wb-fg) !important }`,
    '<button class="btn plain">Skip</button>',
  ],
  [
    "an insisting background under a later one",
    ".note { background: var(--wb-surface) !important; color: var(--wb-fg) }\n.note.big { background: var(--wb-accent) }",
    '<p class="note big">Shop closes at six</p>',
  ],
  [
    "the later of two equal rules",
    ".pill { background: var(--wb-accent) }\n.pill { background: var(--wb-surface); color: var(--wb-fg) }",
    '<span class="pill">new</span>',
  ],
  [
    "the later of two lines",
    ".pill { background: var(--wb-accent); background: var(--wb-surface); color: var(--wb-fg) }",
    '<span class="pill">new</span>',
  ],
  [
    "a colour set twice, the second time right",
    ".pill { background: var(--wb-accent); color: var(--wb-fg); color: var(--wb-accent-fg) }",
    '<span class="pill">new</span>',
  ],
  [
    "a rule by id over a rule by class",
    `.box { ${GO} }\n#summary { background: var(--wb-bg); color: var(--wb-fg) }`,
    '<div class="box" id="summary">Total 12.40</div>',
  ],
  [
    "a reset in a layer below",
    `@layer base { .btn { ${QUIET} } }\n@layer parts { .btn { ${GO} } }`,
    '<button class="btn">Add</button>',
  ],
  [
    "a pair written nested",
    `.card { background: var(--wb-surface); color: var(--wb-fg);\n  & .tag { ${GO} }\n  &.flat { background: none }\n}`,
    '<div class="card flat">Soup <span class="tag">hot</span></div>',
  ],
  // The page's own names.
  [
    "a button that is coloured through its own variables",
    ".btn { --back: var(--wb-surface); --ink: var(--wb-fg); background: var(--back); color: var(--ink) }\n.btn.main { --back: var(--wb-accent); --ink: var(--wb-accent-fg) }",
    '<button class="btn main">Order</button><button class="btn">Later</button>',
  ],
  [
    "a panel that turns its names around",
    ":root { --ink: var(--wb-fg); --paper: var(--wb-bg) }\n.turned { --ink: var(--wb-bg); --paper: var(--wb-fg) }\n.panel { background: var(--paper); color: var(--ink) }",
    '<div class="panel">Day</div><div class="panel turned">Night</div>',
  ],
  [
    "a name that is set again on a phone",
    `:root { --bar: var(--wb-accent); --on-bar: var(--wb-accent-fg) }\n@media (max-width: 500px) { :root { --bar: var(--wb-surface); --on-bar: var(--wb-fg) } }\n.bar { background: var(--bar); color: var(--on-bar) }`,
    '<div class="bar">Now playing</div>',
  ],
  [
    "a fallback nobody sees",
    ".go { background: var(--wb-accent, #333); color: var(--wb-accent-fg, #fff) }",
    '<button class="go">Go</button>',
  ],
  // The same colour under two names, and pairs that are pairs.
  [
    "the page's colour on its ink",
    ".toast { background: var(--wb-fg); color: var(--wb-bg) }",
    '<div class="toast">Saved</div>',
  ],
  [
    "the page's colour on its ink, by its other name",
    ".toast { background: var(--wb-fg); color: var(--wb-canvas) }",
    '<div class="toast">Saved</div>',
  ],
  [
    "the accent on the page's colour",
    ".link { background: var(--wb-bg); color: var(--wb-accent) }",
    '<a class="link" href="#x">All recipes</a>',
  ],
  [
    "the accent on a surface",
    ".tag { background: var(--wb-surface); color: var(--wb-accent) }",
    '<span class="tag">42</span>',
  ],
  [
    "a status on its tint",
    ".ok { background: var(--wb-tone-success-bg); color: var(--wb-tone-success-fg) }\n.bad { background: var(--wb-tone-danger-bg); color: var(--wb-tone-danger-fg) }",
    '<span class="ok">paid</span><span class="bad">late</span>',
  ],
  [
    "a quiet word on a surface",
    ".meta { background: var(--wb-surface); color: var(--wb-muted) }",
    '<p class="meta">12 minutes</p>',
  ],
  [
    "a status in words on the page",
    ".late { color: var(--wb-tone-danger-fg); background: var(--wb-bg) }",
    '<span class="late">Two days late</span>',
  ],
  // Nothing written on the fill.
  [
    "a progress bar with its words above",
    ".meter { background: var(--wb-border); height: 6px }\n.meter .fill { background: var(--wb-accent); height: 6px; width: 60% }\n.words { color: var(--wb-fg) }",
    '<div class="words">60 %</div><div class="meter"><div class="fill"></div></div>',
  ],
  [
    "a dot before a word",
    '.live { color: var(--wb-fg) }\n.live::before { content: ""; display: inline-block; width: 8px; height: 8px; background: var(--wb-accent) }',
    '<span class="live">On air</span>',
  ],
  [
    "a line under the chosen tab",
    '.tab { position: relative; background: none; color: var(--wb-muted) }\n.tab.on { color: var(--wb-fg) }\n.tab.on::after { content: ""; position: absolute; inset: auto 0 0; height: 2px; background: var(--wb-accent) }',
    '<button class="tab on">Lunch</button><button class="tab">Dinner</button>',
  ],
  [
    "marked words and picked words",
    `::selection { ${GO} }\nmark { background: var(--wb-tone-attention-bg); color: var(--wb-tone-attention-fg) }`,
    "<p>Bring <mark>two eggs</mark></p>",
  ],
  [
    "the words a field shows before it is filled",
    ".find { background: var(--wb-bg); color: var(--wb-fg) }\n.find::placeholder { color: var(--wb-muted) }",
    '<input class="find" placeholder="Search" aria-label="Search">',
  ],
  // The text's colour comes from somewhere else.
  [
    "a fill and an ink from two utility classes",
    ".bg-blue { background: #2563eb }\n.text-white { color: #fff }",
    '<button class="bg-blue text-white">Send invite</button>',
  ],
  [
    "a fill and an ink from two utility classes, both the theme's",
    ".fill { background: var(--wb-accent) }\n.on-fill { color: var(--wb-accent-fg) }",
    '<a class="fill on-fill" href="#x">Send invite</a>',
  ],
  [
    "a button that takes its ink from the bar around it",
    ".bar { background: #24292f; color: #fff }\n.bar .save { background: #1f883d }",
    '<div class="bar"><button class="save">Save</button></div>',
  ],
  [
    "a shared main button in another fill",
    ".danger { background: #dc2626; border-color: #dc2626 }",
    '<button class="wb-primary danger">Delete</button>',
  ],
  [
    "a filled badge with its ink in the style attribute",
    ".badge { background: var(--wb-accent) }",
    '<span class="badge" style="color: var(--wb-accent-fg)">new</span>',
  ],
  [
    "a dark page whose text is light all over",
    "body { background: #0f172a; color: #e2e8f0 }\n.go { background: #1d4ed8 }",
    '<button class="go">Go</button>',
  ],
  // Chosen by a script, an attribute or a place in the row.
  [
    "a chosen row of a table",
    `tbody tr:nth-child(even) { background: var(--wb-surface) }\ntbody tr[aria-selected="true"] { ${GO} }\ntbody td { color: inherit }`,
    '<table><tbody><tr><td>a</td></tr><tr aria-selected="true"><td>b</td></tr></tbody></table>',
  ],
  [
    "today in a calendar",
    `.day { color: var(--wb-fg) }\n.day.out { color: var(--wb-muted) }\n.day.today { ${GO}; border-radius: 50% }`,
    '<div class="day out">30</div><div class="day today">1</div><div class="day">2</div>',
  ],
  [
    "variants by attribute",
    `[data-kind="main"] { ${GO} }\n[data-kind="quiet"] { background: none; color: var(--wb-fg) }`,
    '<button data-kind="main">Pay</button><button data-kind="quiet">Back</button>',
  ],
  [
    "bubbles of a chat",
    `.msg { padding: 8px; ${QUIET} }\n.msg.me { ${GO} }\n.msg.me time { color: inherit; opacity: 1 }`,
    '<div class="msg">Hi <time>9:01</time></div><div class="msg me">Hello <time>9:02</time></div>',
  ],
  [
    "initials on a disc",
    ".who { display: inline-grid; place-items: center; width: 32px; height: 32px; border-radius: 50%; background: var(--wb-tone-info-bg); color: var(--wb-tone-info-fg) }",
    '<span class="who">MR</span>',
  ],
  [
    "a list of classes with one exception",
    `.a, .b, .c { ${GO} }\n.c { background: var(--wb-surface); color: var(--wb-fg) }`,
    '<span class="a">1</span><span class="b">2</span><span class="c">3</span>',
  ],
  [
    "a heading by where it stands",
    `.aside { ${QUIET} }\n.lead { ${GO} }\n.aside h3 { color: var(--wb-fg) }\n.lead h3 { color: inherit }`,
    '<div class="aside"><h3>Notes</h3></div><div class="lead"><h3>Today</h3></div>',
  ],
  [
    "one of several, asked for in brackets",
    `:is(.save, .send) { ${GO} }\n:is(.save, .send):is(.off) { background: var(--wb-surface); color: var(--wb-muted) }`,
    '<button class="save">Save</button><button class="send off">Send</button>',
  ],
  [
    "a wide card that gives up its fill",
    `.wrap { container-type: inline-size }\n.card { ${GO} }\n@container (min-width: 400px) { .card { background: none; color: var(--wb-fg) } }`,
    '<div class="wrap"><div class="card">Forecast</div></div>',
  ],
  [
    "a picture over the fill",
    `.cover { background: linear-gradient(var(--wb-surface), var(--wb-surface)), var(--wb-accent); color: var(--wb-fg) }`,
    '<div class="cover">Album</div>',
  ],
  [
    "a fill whose picture is laid on later",
    `.cover { background-color: var(--wb-accent); background-image: linear-gradient(var(--wb-bg), var(--wb-bg)); color: var(--wb-fg) }`,
    '<div class="cover">Album</div>',
  ],
  [
    "the shared primary, made wider",
    ".wide { width: 100% }",
    '<button class="wb-primary wide">Continue</button><button class="wide">Back</button>',
  ],
  [
    "a clear button on a surface",
    ".tools { background: var(--wb-surface) }\n.tools button { background: transparent; border: 0; color: var(--wb-muted) }\n.tools button:hover { color: var(--wb-fg) }",
    '<div class="tools"><button>Copy</button></div>',
  ],
  [
    "a style on the element over its class",
    `.badge { ${GO} }`,
    '<span class="badge" style="background: var(--wb-surface); color: var(--wb-fg)">draft</span>',
  ],
  [
    "everything taken back first",
    `.reset { all: unset; color: var(--wb-fg) }\n.go { ${GO} }`,
    '<button class="reset">Close</button><button class="go">Go</button>',
  ],
  [
    "a dark strip in both modes",
    ".strip { background: var(--wb-fg); color: var(--wb-bg) }\n.strip a { color: inherit }\n.strip:hover { opacity: 0.95 }",
    '<footer class="strip">Terms <a href="#t">here</a></footer>',
  ],
  // A colour that a stronger rule replaces wherever the background is.
  [
    "a tab that the markup only shows chosen",
    `.tab { color: var(--wb-fg) }\n.tab.on { ${GO} }`,
    '<button class="tab on">All</button>',
  ],
  [
    "a tab that a script lets go again",
    `.tab { color: var(--wb-fg) }\n.tab.on { ${GO} }`,
    '<button class="tab on">All</button><script>tab.classList.toggle("on")</script>',
  ],
  [
    "a button in a filled bar",
    `button { color: var(--wb-fg) }\n.bar button { ${GO} }`,
    '<div class="bar"><button>Play</button></div>',
  ],
  [
    "a filled heading",
    `h1 { color: var(--wb-fg) }\n.hero h1 { ${GO} }`,
    '<div class="hero"><h1>Recipes</h1></div>',
  ],
  [
    "a heading that brings the text colour of its hero",
    "h1 { color: var(--wb-fg) }\n.hero { background: var(--wb-accent) }\n.hero h1 { color: var(--wb-accent-fg) }",
    '<div class="hero"><h1>Recipes</h1></div>',
  ],
  [
    "a link in a filled footer",
    `a { color: var(--wb-accent) }\nfooter { ${GO} }\nfooter a { color: inherit }`,
    '<footer><a href="#a">Terms</a></footer>',
  ],
  [
    "a paragraph in a filled card",
    `p { color: var(--wb-muted) }\n.card { ${GO} }\n.card p { color: var(--wb-accent-fg) }`,
    '<div class="card"><p>Ready</p></div>',
  ],
  [
    "a paragraph in a filled card and one beside it",
    `p { color: var(--wb-muted) }\n.card { ${GO} }\n.card p { color: var(--wb-accent-fg) }`,
    '<div class="card"><p>Ready</p></div><p>Since noon</p>',
  ],
  [
    "a label chosen by an attribute",
    `label { color: var(--wb-fg) }\nlabel[data-on] { ${GO} }`,
    "<label data-on>Large</label>",
  ],
  [
    "a title in the filled head of a dialog",
    `h2 { color: var(--wb-fg) }\n.head { ${GO} }\n.head h2 { color: inherit }`,
    '<dialog><div class="head"><h2>Delete?</h2></div></dialog>',
  ],
  [
    "a count styled by its id",
    `span { color: var(--wb-fg) }\n#count { ${GO} }`,
    '<span id="count">3</span>',
  ],
  [
    "a text colour on the element",
    "span { color: var(--wb-fg) }\n.count { background: var(--wb-accent) }",
    '<span class="count" style="color: var(--wb-accent-fg)">3</span>',
  ],
  // Which rule is the stronger one.
  [
    "a calm start that any class outweighs",
    `.btn { ${GO} }\n:where(.btn, button) { ${QUIET} }`,
    '<button class="btn">Go</button>',
  ],
  [
    "a list of names that weighs as much as its heaviest",
    `:is(.a, .b, .c) .word { ${GO} }\n.row .word { ${QUIET} }`,
    '<div class="row a"><span class="word">Tea</span></div>',
  ],
  [
    "a layer under the page's own rules",
    `.chip.chip { ${QUIET} }\n@layer parts { #one.chip.chip { background: var(--wb-accent) } }`,
    '<span class="chip" id="one">Tea</span>',
  ],
  [
    "every second row, and the first of all",
    `li:nth-child(odd) { background: var(--wb-surface) }\nli:first-child { ${GO} }`,
    "<ul><li>One</li><li>Two</li></ul>",
  ],
  [
    "a hero whose every word is light",
    ".hero { background: var(--wb-accent) }\n.hero, .hero * { color: var(--wb-accent-fg) }",
    '<div class="hero"><p>Hi <b>there</b></p></div>',
  ],
  // At which moment.
  [
    "a row that is filled under the pointer with everything in it",
    `.row .name { color: var(--wb-fg) }\n.row:hover { ${GO} }\n.row:hover .name { color: inherit }`,
    '<a class="row" href="#a"><span class="name">Tea</span></a>',
  ],
  [
    "a chapter that is filled as long as it is open",
    `summary { color: var(--wb-fg) }\ndetails[open] summary { ${GO} }`,
    "<details><summary>More</summary><p>Text</p></details>",
  ],
  [
    "a choice drawn by the label after its box",
    `input:checked + label { ${GO} }\nlabel { color: var(--wb-fg) }`,
    '<input type="radio" id="s"><label for="s">Small</label>',
  ],
  [
    "a dark part of a page that has no dark mode of its own",
    ".hero { background: var(--wb-accent) }\n.dark { color: var(--wb-accent-fg) }",
    '<div class="hero dark"><p>Hi</p></div>',
  ],
  [
    "a button that lets the picture through under the pointer",
    `.go { ${GO} }\n.go:hover { background: transparent }`,
    '<div class="hero"><img src="/hill.jpg" alt="A hill"><button class="go">Go</button></div>',
  ],
  [
    "a variable that each part of the page sets for itself",
    ":root { --back: var(--wb-surface); --ink: var(--wb-fg) }\n.loud { --back: var(--wb-accent); --ink: var(--wb-accent-fg) }\n.box { background: var(--back); color: var(--ink) }",
    '<div class="box">Calm</div><div class="box loud">Loud</div>',
  ],
];

/** The same where a page is drawn by a script: only the scanner reads these. */
export const HONEST_CODE: readonly (readonly [name: string, path: string, text: string])[] = [
  [
    "two choices in two conditions",
    "ui/app.tsx",
    'const Tab = ({ on }) => <button style={{ background: on ? "var(--ui-accent)" : "transparent", color: on ? "var(--ui-accent-fg)" : "var(--ui-fg)" }}>All</button>;',
  ],
  [
    "two styles in one condition",
    "ui/app.tsx",
    'const Tab = ({ on }) => <button style={on ? { background: "var(--ui-accent)", color: "var(--ui-accent-fg)" } : { color: "var(--ui-fg)" }}>All</button>;',
  ],
  [
    "a style with a part laid over it",
    "ui/app.tsx",
    'const base = { background: "var(--ui-accent)", color: "var(--ui-accent-fg)" };\nconst Quiet = () => <button style={{ ...base, background: "none", color: "var(--ui-fg)" }}>All</button>;',
  ],
  [
    "classes a script turns on and off",
    "ui/app.js",
    'for (const tab of tabs) tab.style.cssText = tab === now ? "background: var(--wb-accent); color: var(--wb-accent-fg)" : "color: var(--wb-fg)";',
  ],
  [
    "a style written into a template",
    "ui/app.js",
    'list.innerHTML = days.map((d) => `<li style="background:${d.on ? "var(--wb-accent)" : "none"};color:${d.on ? "var(--wb-accent-fg)" : "var(--wb-fg)"}">${d.name}</li>`).join("");',
  ],
  [
    "a colour set and unset in two lines",
    "ui/app.js",
    'function mark(el, on) {\n  el.style.background = on ? "var(--wb-accent)" : "";\n  el.style.color = on ? "var(--wb-accent-fg)" : "var(--wb-fg)";\n}',
  ],
];
