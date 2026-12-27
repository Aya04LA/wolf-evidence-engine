# Procurement Evidence Engine

**A late supplier file can quietly break a decision someone already approved. This catches it.**

A buyer approves a number. A corrected file arrives afterwards. The engine works out which rows
changed, recalculates the results that used them, and marks any approval that relied on the old
data as stale. The buyer sees the exact rows, corrects one if needed, and approves again.

![After a corrected French file arrives, the earlier approval is flagged as no longer safe](docs/stale-approval.png)

## What I built

My machine failed during the Casablanca hackathon (September 2026), so I built Track 1 afterwards, on the organisers' starter kit, with Claude as a coding assistant.

| Mine | From the starter kit |
| --- | --- |
| The engine: `frontend/src/evidence/` | The other dashboard pages, theme and components |
| Its API: `frontend/src/app/api/evidence/` | The synthetic dataset: `kit/dataset/` |
| The Evidence screen: `frontend/src/sections/evidenz/` | The challenge and guides: `kit/docs/` |
| 162 tests: `frontend/src/evidence/__tests__/` | |

That is about 7,000 lines, tests included.
[See everything added to the untouched kit](https://github.com/Aya04LA/wolf-evidence-engine/compare/aa3cdd6...main).

## Run it

You need Node.js 24 with npm 11 (older npm versions reject the lock file). No Python, database or API key.

```bash
cd frontend
npm ci
npm run dev
```

Open <http://127.0.0.1:8084/>. For the checks: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.

## Try it (3 minutes)

The screen guides you through the first three steps.

1. **Approve.** Open the French net spend (€171,941.83) and approve it.
2. **Deliver the French file.** Three results change and your approval turns stale. The paint cup goes from "prices vary too much" to "3M at €50.16".
3. **Review.** The panel shows 16 rows replaced, 8 unchanged, and the file and row number behind each one. Approve the new number.
4. **Correct a row.** On `FR-LATEST-0002`, change the quantity to 164 and give a reason. The total becomes €116,045.24 and the approval is stale again.
5. **Deliver the same file again.** Nothing changes and nothing is counted twice. *Prove replay* rebuilds everything from the recorded steps and compares.
6. **Use a wrong label.** On the Hungarian file, choose *Wrong label… → replace the whole market*. It is refused, because it would delete 3M's rows.

## How it works

- **Every result has a version**, which is a hash of its inputs. An approval names one version, so "stale" means that version is no longer the current one.
- **Files are refused, never guessed at.** Reasons include a wrong label, missing rows, an older file after a newer one, amounts that do not add up, and unknown units or products.
- **No answer is a valid answer.** The engine recommends the cheapest supplier with at least 3 invoice lines and at most 25% between its lowest and highest price. If nobody qualifies, it says so.
- **Corrections sit on top of the source row.** If a later file replaces the row, the correction is no longer used and the buyer is told.
- **Money is whole cents.** No floating-point arithmetic.

The engine reads four different raw layouts and reproduces the kit's expected totals:

| Market | What the file does | Result |
| --- | --- | --- |
| FR | Replaces one supplier's rows | 24 rows · €116,546.84 |
| HU | Adds a supplier, priced in forints | 48 rows · €389,114.61 |
| XK | Replaces the market; grouped report with VAT | 24 rows · €161,363.98 |
| IT | Replaces the market; two sheets | 24 rows · €204,983.76 |

Design, security and accepted risks: [docs/DESIGN.md](docs/DESIGN.md).

## Limits

- **It is a demo.** State is in memory and is lost on restart. There is no sign-in, so a reviewer is just a typed name. Files are delivered by button.
- **The data is synthetic.** Supplier names are real; prices, volumes and agreements are generated.
- **Kosovo and Italy files name no supplier.** The engine keeps the supplier a product had before. If a real delivery switched supplier, it would be credited to the wrong one. This needs a supplier column or a person.
- **Dates are not used.** Some sheets print dates that differ from the expected data, and some print none. No result depends on them.

## Licence

There is no open-source licence. The starter kit includes a third-party dashboard template with
its own licence, and the organisers grant no broader redistribution right ([kit guide](kit/docs/README.md#distribution)).
