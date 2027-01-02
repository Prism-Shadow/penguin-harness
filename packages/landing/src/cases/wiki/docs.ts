/**
 * The knowledge base: what was read out of a company's files, page by page. All of it is sample
 * text of an invented company's handbook. A page keeps the name of its file; a paragraph is a list of sentences, since
 * an answer is made of sentences and leads back to them.
 */

export interface Part {
  head: string;
  /** One paragraph each; `steps` are numbered. */
  text: readonly string[];
  steps?: readonly string[];
}
export interface Doc {
  id: string;
  title: string;
  /** The file it was read from. */
  file: string;
  lead: string;
  parts: readonly Part[];
}
export interface Base {
  groups: readonly { title: string; docs: readonly Doc[] }[];
  /** Questions to start with; the first is the one that is open at the beginning. */
  questions: readonly string[];
}

export const BASE: Base = {
  questions: [
    "How much can I spend on a hotel?",
    "How does the 401(k) match work?",
    "How many PTO days do I get?",
    "Who fixes a broken laptop?",
  ],
  groups: [
    {
      title: "People",
      docs: [
        {
          id: "start",
          title: "Your first week",
          file: "New hire handbook.docx",
          lead: "What to bring and who to meet.",
          parts: [
            {
              head: "Day one",
              text: [
                "On day one, pick up your badge and laptop at the front desk, then meet your manager.",
                "Bring ID for your Form I-9 and your bank details for direct deposit.",
              ],
              steps: [
                "Activate your account and turn on two-step verification",
                "Join your team's channel and calendar",
                "Read and sign the security guide",
              ],
            },
            {
              head: "Week one",
              text: [
                "Your manager pairs you with an onboarding buddy for everyday questions.",
                "By Friday, agree on your 90-day goals with your manager.",
              ],
            },
          ],
        },
        {
          id: "pto",
          title: "Paid time off",
          file: "PTO policy.pdf",
          lead: "Vacation, sick days, and company holidays for full-time employees.",
          parts: [
            {
              head: "How much you get",
              text: [
                "Full-time employees get 20 PTO days a year, plus 11 company holidays.",
                "PTO builds up with every paycheck; up to five unused days roll over into the new year.",
              ],
            },
            {
              head: "Request time off",
              text: [
                "Request PTO in the HR portal at least two weeks ahead; your manager approves it.",
              ],
            },
            {
              head: "Sick days",
              text: [
                "Sick days are separate from PTO, and you can report one the same morning.",
                "After three sick days in a row, upload a doctor's note.",
              ],
            },
          ],
        },
        {
          id: "benefits",
          title: "Benefits and 401(k)",
          file: "2027 benefits guide.pdf",
          lead: "Health coverage and retirement savings.",
          parts: [
            {
              head: "Health coverage",
              text: [
                "Medical, dental, and vision coverage starts on the first of the month after you join.",
                "Outside open enrollment in November, you can change plans only after a life event, such as a marriage or a new baby.",
              ],
            },
            {
              head: "401(k)",
              text: [
                "You can join the 401(k) plan after 30 days.",
                "We match 100% of what you put in, up to 4% of your salary, and the match is yours right away.",
                "Change your contribution at any time in the benefits portal.",
              ],
            },
          ],
        },
        {
          id: "hours",
          title: "Hours and remote work",
          file: "Work hours.docx",
          lead: "Core hours and working from home.",
          parts: [
            {
              head: "Core hours",
              text: ["Hours are flexible; core hours run from 10 a.m. to 3 p.m. Central."],
            },
            {
              head: "Remote days",
              text: [
                "You can work remotely up to three days a week; mark them on your calendar.",
                "Stay reachable in chat while you are remote.",
              ],
            },
          ],
        },
      ],
    },
    {
      title: "Finance",
      docs: [
        {
          id: "travel",
          title: "Travel and expenses",
          file: "Travel policy.docx",
          lead: "From booking a trip to getting paid back.",
          parts: [
            {
              head: "Before you book",
              text: [
                "Get your manager's OK, then book flights in the travel portal on the company card.",
                "Fly economy on trips under six hours.",
              ],
            },
            {
              head: "Hotels",
              text: [
                "You can spend up to $225 a night on a hotel, before taxes, and up to $325 in New York and San Francisco.",
                "Keep the itemized hotel bill; a card statement is not enough.",
                "If nothing is available at that price, ask your manager before you book.",
              ],
            },
            {
              head: "Meals and driving",
              text: [
                "Meals are covered up to $75 a day, tips included.",
                "If you drive your own car, we pay the IRS mileage rate.",
              ],
            },
            {
              head: "Getting paid back",
              text: [
                "File your expense report within 30 days of the trip; the money comes with your next paycheck.",
              ],
            },
          ],
        },
        {
          id: "receipts",
          title: "Receipts",
          file: "Receipt guide.pdf",
          lead: "What counts as a receipt.",
          parts: [
            {
              head: "When you need one",
              text: [
                "Attach a receipt for anything over $25.",
                "It has to show the vendor, the date, each item, and the total.",
              ],
            },
            {
              head: "Digital receipts",
              text: ["A clear phone photo is fine; the same receipt can't be used twice."],
            },
          ],
        },
        {
          id: "buy",
          title: "Purchasing",
          file: "Purchasing policy.docx",
          lead: "Supplies, equipment, and services.",
          parts: [
            {
              head: "Start a purchase",
              text: [
                "Submit a purchase request with the vendor, the amount, and the business reason.",
                "Your manager approves it; from $1,000 up, finance does too.",
              ],
            },
            {
              head: "On delivery",
              text: ["Check the delivery and upload the packing slip within three days."],
            },
          ],
        },
      ],
    },
    {
      title: "Office and IT",
      docs: [
        {
          id: "gear",
          title: "Equipment",
          file: "Equipment list.xlsx",
          lead: "Pick up, repair, and return.",
          parts: [
            {
              head: "Pick up",
              text: ["Sign out laptops and monitors at the IT help desk."],
            },
            {
              head: "Repairs",
              text: [
                "For a broken laptop, open a ticket with the IT help desk, and they fix or replace it.",
                "You can borrow a loaner laptop in the meantime.",
              ],
            },
          ],
        },
        {
          id: "account",
          title: "Accounts and access",
          file: "Security guide.pdf",
          lead: "Passwords and customer data.",
          parts: [
            {
              head: "Passwords",
              text: [
                "Forgot your password? Reset it on the sign-in page; the link goes to your phone.",
              ],
            },
            {
              head: "Request access",
              text: [
                "The data owner approves access to customer data, and it expires after 90 days.",
              ],
            },
          ],
        },
        {
          id: "room",
          title: "Conference rooms",
          file: "Office guide.pptx",
          lead: "Booking and visitors.",
          parts: [
            {
              head: "Booking",
              text: [
                "Book a room on the calendar; it is released if nobody checks in within ten minutes.",
              ],
            },
            {
              head: "Visitors",
              text: [
                "Add visitors to the front desk list the day before; they sign in and get a badge.",
              ],
            },
          ],
        },
      ],
    },
  ],
};
