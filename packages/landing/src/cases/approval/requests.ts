/**
 * The purchases that wait, as people wrote them, and what the form wants to know of each. All of it
 * is sample data. A value that is not in the message is left out: nobody guesses it.
 */
export const FIELDS = ["title", "kind", "amount", "vendor", "reason"] as const;
export type Field = (typeof FIELDS)[number];
export type Form = Record<Field, string>;
export const EMPTY: Form = { title: "", kind: "", amount: "", vendor: "", reason: "" };

export interface Request {
  id: string;
  from: string;
  team: string;
  message: string;
  /** What goes into each field, and the words of the message it was read from. */
  values: Partial<Record<Field, { value: string; read: string }>>;
}

export const REQUESTS: readonly Request[] = [
  {
    id: "monitors",
    from: "Priya Nair",
    team: "Design",
    message:
      "Two new hires start Monday and need monitors. Two 27-inch ones from Northgate Office Supply come to $640.",
    values: {
      title: { value: "Two 27-inch monitors", read: "Two 27-inch ones" },
      kind: { value: "gear", read: "monitors" },
      amount: { value: "640", read: "$640" },
      vendor: { value: "Northgate Office Supply", read: "Northgate Office Supply" },
      reason: { value: "Two new hires start Monday", read: "Two new hires start Monday" },
    },
  },
  {
    id: "training",
    from: "Marcus Hill",
    team: "Customer Support",
    message:
      "Can we book a one-day de-escalation workshop for the 12 of us? Clear Path Training quoted $2,400. We want fewer calls passed up to managers.",
    values: {
      title: { value: "One-day de-escalation workshop", read: "one-day de-escalation workshop" },
      kind: { value: "service", read: "workshop" },
      amount: { value: "2,400", read: "$2,400" },
      vendor: { value: "Clear Path Training", read: "Clear Path Training" },
      reason: {
        value: "Fewer calls passed up to managers",
        read: "fewer calls passed up to managers",
      },
    },
  },
  {
    id: "chairs",
    from: "Elena Ruiz",
    team: "Facilities",
    message:
      "Six chairs in the third-floor conference room are broken. I'd like to get new ones from Oak Street Furniture. Still waiting on their quote.",
    values: {
      title: { value: "Six conference room chairs", read: "Six chairs" },
      kind: { value: "office", read: "chairs" },
      vendor: { value: "Oak Street Furniture", read: "Oak Street Furniture" },
      reason: { value: "Third-floor chairs are broken", read: "are broken" },
    },
  },
  {
    id: "paper",
    from: "Tom Becker",
    team: "Accounting",
    message:
      "We're down to our last box of printer paper. Please order 20 boxes from Northgate Office Supply, $560 total, to get us through Q1.",
    values: {
      title: { value: "20 boxes of printer paper", read: "20 boxes" },
      kind: { value: "office", read: "printer paper" },
      amount: { value: "560", read: "$560" },
      vendor: { value: "Northgate Office Supply", read: "Northgate Office Supply" },
      reason: { value: "To get us through Q1", read: "to get us through Q1" },
    },
  },
];

/** From this amount on, in dollars, finance has a look as well. */
export const LIMIT = 1000;
export const amountOf = (text: string) => Number(text.replace(/[$,\s]/g, "")) || 0;
export type Approver = "manager" | "finance";
/** Who has to agree, in turn; nobody yet while there is no amount. */
export function approversOf(amount: number): readonly Approver[] {
  if (amount <= 0) return [];
  return amount >= LIMIT ? ["manager", "finance"] : ["manager"];
}
/** What still has to be filled in before the form can go. */
export const missing = (form: Form): Field[] =>
  FIELDS.filter((field) => (field === "amount" ? amountOf(form.amount) <= 0 : !form[field].trim()));

/** What the Agent does next with a form: the first empty field it can answer. */
export const nextField = (form: Form, request: Request): Field | null =>
  FIELDS.find((field) => !form[field].trim() && request.values[field]) ?? null;
