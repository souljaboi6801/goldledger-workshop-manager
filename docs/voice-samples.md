# Voice samples for the speech-to-text comparison

20 short voice notes, read the way the owner would speak them. They are used to compare 2–3
speech-to-text providers on what matters in this shop: names, numbers, grams, karat and shop words.
Only demo customers and models: never a real customer or phone number.

## How to record

- Record each line as its own file, on a phone, in a normal room (a little background noise is fine).
- Speak naturally, the way you would to a worker. Mixing Tamil and English is the point.
- Save as `backend/evals/voice/01.m4a` … `20.m4a` (any common audio format works).
- The text below is the exact transcript each provider is checked against. If you say something
  different, change the line here to match what you said.
- The recordings stay out of git (`backend/evals/voice/` is ignored); only the scores are saved.

## Lines

| # | Say | What it tests |
|---|---|---|
| 01 | Ramesh Babu ku due evlo? | name, Tanglish question |
| 02 | Murugan K oda balance enna? | name with an initial |
| 03 | Bhuvaneswari T ku shop evlo tharanum? | long name, direction of the due |
| 04 | Bill 2431 due evlo irukku? | four-digit bill number |
| 05 | Nethu ethana bill delivery pannom? | relative day in Tamil |
| 06 | Indha vaaram evlo gold vandhuchu? | week, gold received |
| 07 | Ramesh Babu ku oru rope chain, 18 inch, half touch 20, fineness 92. | full order |
| 08 | Anitha J ku Lakshmi Ring size 14, full touch 15.5, fineness 91.6. | decimals, size |
| 09 | Priya Dharshini ku kolusu anklet, 12.5 plus 12.5 inch. | "plus" length |
| 10 | Karthik V ku plain band ring, touch 10 purity 99, fineness 92, 22 karat. | purity, karat |
| 11 | Divya L ku box chain 20 inch, 12 gram venum, phone order. | grams, phone order |
| 12 | Senthil Kumar ku rope chain, delivery nalaiku. | tomorrow in Tamil |
| 13 | Arun Prakash ku box chain 22 inch, velli kizhamai delivery. | weekday in Tamil |
| 14 | Meena A ku kada bangle 2.6 inch, innum 10 naal la venum. | days from today |
| 15 | Lakshmi R ku 25.5 gram thangam vaanginom. | grams, Tamil word for gold |
| 16 | 916 seal podunga, S-Hook kokki. | stamp, clip in Tamil |
| 17 | Saedham evlo aachu bill 2450 la? | wastage (சேதம்) |
| 18 | Theermanam edai 9.86 gram. | finished weight in Tamil |
| 19 | Velu M oda average loss evlo? | worker name, loss |
| 20 | Divya L ku 18 carat seal, delivery December 30. | carat, month name |
