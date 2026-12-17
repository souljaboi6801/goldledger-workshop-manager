# Portfolio video: the hero flow (about 2 minutes)

One take on the live demo, in demo mode. Every name and number is demo data. Speak over it, or
add captions. Times are a guide.

| Time | On screen | Say |
|---|---|---|
| 0:00 | Login page, click **Try the live demo** | "GoldLedger runs a gold workshop: orders, gold weights, dues. This is the public demo, no sign-up." |
| 0:10 | Dashboard | "Every number here is worked out in Python with exact decimals, never by the AI." |
| 0:18 | Click **Assistant**, press the mic, say: *"Ramesh Babu ku oru rope chain, 18 inch, half touch 20, fineness 92, delivery 28 December"*, press stop | "The owner speaks in Tanglish, like they would to a worker." |
| 0:30 | The transcript in the chat box; fix a word if needed, press Send | "The text is shown first. Nothing runs until the owner checks it." |
| 0:40 | The order draft card: 21.630 g, Rope Chain · 18 INCH | "The model only passes on what was said. Python finds the customer, works out the date and the weight, and removes anything that was not said." |
| 0:55 | Click **Fill the order form**, the Receiving form is filled; type a bill number, Submit | "The AI never saves. It fills the normal form, and the owner clicks Submit." |
| 1:05 | The new bill in the list, open it, show the printable bill | "Same bill, same print as always." |
| 1:15 | Sidebar → **Morning report**, click **Make today's report** (in production this is made at 8:00 by a scheduled job) | "Every morning a fixed LangGraph workflow runs three steps in parallel: yesterday's summary, a loss check, and due reminders." |
| 1:30 | The loss check with an unusual bill | "Python flags bills that lost more gold than usual; the AI explains it in plain words, without blaming anyone." |
| 1:40 | The reminder drafts; untick one, edit another's text | "Reminders wait for approval. The workflow is paused in Postgres until the owner decides." |
| 1:50 | Click **Approve**; results show "Demo: not sent" | "In the demo nothing is ever sent. In the shop, approved reminders go out on WhatsApp." |
| 1:58 | README Evals section | "40 questions, 30 orders and the morning texts are scored with code checks before any model change." |

Before recording: reset the demo for a clean shop (GitHub Actions → Reset the demo → Run
workflow). A report already made today shows at once; a new one takes a few seconds.
