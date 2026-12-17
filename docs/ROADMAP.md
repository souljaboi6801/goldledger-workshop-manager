# Roadmap

v1 was a working app I built for a real gold workshop. v2 is the rebuild, delivered in three
steps. Items are ticked when they are finished.

## v2.0 Public — the app, rebuilt and online
- [x] Python backend foundation, with gold weight calculations checked by automated tests
- [x] Secure login: password plus an emailed code, checked on the server
- [x] Database closed to everyone except the backend
- [x] Customers, jewellery models, employees, gold rates and expenses
- [x] Orders from receiving to delivery, including bills with several items
- [x] Gold dues, payments, reports and dashboard
- [x] WhatsApp messages and live gold rates
- [x] Live demo: one click, no sign-up, with fictional data that resets every night

## v2.1 AI — an assistant that knows the workshop
- [x] Ask questions in plain language ("How much gold is due from Ramesh?") and get exact
      answers with the source records
- [x] Speak or type an order in Tanglish and get a filled-in form to check and save
- [x] Morning report: yesterday's summary, unusual gold loss, and draft reminders that are
      sent only after approval
- [x] Published test results for the AI features (README, Evals)

## v2.2 Polish — design and extras
- [x] New design for every screen, on desktop and mobile
- [x] Read-only connection for AI tools such as Claude Desktop (MCP server)
- [ ] Optional experiment: compare one agent with a multi-agent version
