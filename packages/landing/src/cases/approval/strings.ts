/** The words of the workbench, and those of the purchasing site in its browser. */
import type { Approver, Field } from "./requests";

export const T = {
  queue: "Requests",
  states: {
    todo: "To do",
    filling: "Filling in",
    asks: "Needs info",
    ready: "To confirm",
    sent: "Submitted",
  },
  agent: "Agent at work",
  waits: "Filled in. Ready when you are",
  asks: (fields: string) => `The message doesn't say: ${fields}`,
  you: "You have control",
  take: "Take over",
  back: "Hand back",
  submit: "Confirm and submit",
  next: "Next request",
  all: "All requests are in",
  again: "Start over",
};

/** The browser window round the site. */
export const BROWSER = {
  host: "fernhill.example",
  path: (number?: number) => `/purchasing/requests/${number ?? "new"}`,
  tabs: [
    { icon: "mail", name: "Inbox (4)" },
    { icon: "site", name: "" },
    { icon: "sheet", name: "Q1 budget" },
    { icon: "date", name: "Team calendar" },
  ],
  front: (page = "New request") => `${page} | Fernhill Purchasing`,
} as const;

export const SITE = {
  name: "Fernhill Purchasing",
  search: "Search requests and vendors",
  user: "JW",
  menu: ["Dashboard", "Requests", "Orders", "Vendors", "Budgets", "Receiving"],
  path: "Requests",
  heading: "New purchase request",
  draft: "Draft",
  labels: {
    title: "Title",
    kind: "Category",
    amount: "Amount (USD)",
    vendor: "Vendor",
    reason: "Business reason",
  } satisfies Record<Field, string>,
  choose: "Select a category",
  kinds: {
    gear: "IT equipment",
    service: "Training",
    office: "Office supplies",
  },
  requester: "Requester",
  team: "Department",
  approvals: "Approvals",
  later: "Set once there is an amount",
  send: "Submit request",
  who: { manager: "Department manager", finance: "Finance" } satisfies Record<Approver, string>,
  done: "Request submitted",
  now: "In review",
  next: "Up next",
};
