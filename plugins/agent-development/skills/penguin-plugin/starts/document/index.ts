import type { WorkbenchPackage, WorkbenchResponse } from "@prismshadow/penguin-server/plugin";

type Thing = { id: string };
const TEXTS = ["from", "fromContact", "to", "toContact", "note"] as const;
type Quote = Thing & Record<(typeof TEXTS)[number], string> & { lines: unknown[] };
type Book = { products: Thing[]; quote: Quote; earlier: Quote[] };
/** `version` counts the saves, so that a window with an older book is noticed. */
type Stored = { version: number; book: Book | null };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Two windows changed the same list, starting from `base`: what each of them did stays. */
function joinLists<T extends Thing>(base: T[], mine: T[], theirs: T[]): T[] {
  const untouched = (one: T) =>
    same(
      one,
      base.find((each) => each.id === one.id),
    );
  const added = mine.filter((one) => !theirs.some((each) => each.id === one.id) && !untouched(one));
  const rest = theirs.flatMap((one) => {
    const here = mine.find((each) => each.id === one.id);
    if (here) return [untouched(here) ? one : here];
    return untouched(one) ? [] : [one]; // Removed here, unless it was changed there.
  });
  return [...added, ...rest];
}
/** The quote both windows were writing on: this one stays, the other goes to the earlier ones. */
function join(base: Book, mine: Book, theirs: Book) {
  const mineIsNew = !same(mine.quote, base.quote);
  const both = mineIsNew && ![base.quote, mine.quote].some((one) => same(one, theirs.quote));
  // One that was only begun has nothing on it that would be missed.
  const written = TEXTS.some((key) => !["", base.quote[key]].includes(theirs.quote[key]));
  const moved = both && (written || theirs.quote.to !== "" || theirs.quote.lines.length > 0);
  const other = { ...theirs.quote, id: crypto.randomUUID() };
  // The other window has finished the quote that is still written on here: from now on it is two.
  const finished = mineIsNew && theirs.earlier.some((one) => one.id === mine.quote.id);
  const own = finished ? { ...mine.quote, id: crypto.randomUUID() } : mine.quote;
  const book: Book = {
    products: joinLists(base.products, mine.products, theirs.products),
    quote: mineIsNew ? own : theirs.quote,
    earlier: [...(moved ? [other] : []), ...joinLists(base.earlier, mine.earlier, theirs.earlier)],
  };
  return { book, moved };
}

const isBook = (sent: unknown): sent is Book => {
  const book = sent as Partial<Book> | null | undefined;
  return [book?.products, book?.quote?.lines, book?.earlier].every(Array.isArray);
};

export default {
  modules: {
    Workbench: {
      create({ use }) {
        const host = use.host;
        const stored = () => (host.getState() as Stored | null) ?? { version: 0, book: null };
        // One save after the other, each on the newest state.
        let last: Promise<unknown> = Promise.resolve();
        const next = <T>(work: () => Promise<T>) => {
          const done = last.catch(() => {}).then(work);
          last = done;
          return done;
        };
        return {
          api: {
            main: {
              async handle(req): Promise<WorkbenchResponse> {
                if (req.path === "/book" && req.method === "GET") return { body: stored() };
                if (req.path === "/book" && req.method === "PUT") {
                  // `base` is the book this window had before its changes.
                  const sent = req.body as { version?: number; base?: unknown; book?: unknown };
                  const { base, book } = sent ?? {};
                  if (!isBook(book) || !isBook(base))
                    return { status: 400, body: { error: "Send products, quote and earlier." } };
                  return next(async () => {
                    const now = stored();
                    const version = now.version + 1;
                    if (now.book === null || now.version === sent.version) {
                      await host.setState({ version, book });
                      return { body: { version } };
                    }
                    const joined = join(base, book, now.book);
                    await host.setState({ version, book: joined.book });
                    return { body: { version, ...joined } };
                  });
                }
                // Back to the first look, with the example: after a trial, before you hand it over.
                if (req.path === "/book" && req.method === "DELETE")
                  return next(async () => {
                    await host.setState(null);
                    return { body: {} };
                  });
                return { status: 404, body: { error: "no such route" } };
              },
            },
          },
        };
      },
    },
  },
} satisfies WorkbenchPackage;
