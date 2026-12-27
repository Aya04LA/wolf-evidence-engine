# Design

## Layers

Dependencies point one way only, and ESLint enforces it (`evidenceLayerRules()` in
`frontend/eslint.config.mjs`). The engine imports no React, Next.js or UI code. The UI may import
only the wire types in `api/dto.ts`.

| Layer | In `frontend/src/evidence/` | Job |
| --- | --- | --- |
| Domain | `domain/` | Types, content hashes, whole-cent money |
| Ingest | `ingest/` | One parser per raw layout; reads columns by position because header names repeat |
| Merge | `merge/` | One pure function per kind of update, with scope guards |
| Findings | `findings/` | Net spend per market; which supplier per product |
| Provenance | `provenance/` | Version history of each finding, and the rows behind each version |
| Approval | `approval/` | Approvals and corrections |
| Store | `store/` | `event-log.ts` for files, `workspace.ts` for files, corrections and approvals together |
| Explain | `explain/` | "What changed and why", written by code; a model may optionally reword it |
| API | `api/` | Validation, limits and the in-memory session |

Every layer returns `ok`, `abstain`, `conflict` or `rejected`, so no layer can fill a gap silently.

## The main ideas

**Versions are hashes.** A finding version hashes its key, the decision rule, the result and the
content of every contributing row. Undoing a change therefore brings back the earlier version, and
an approval of it counts again. Changing the 3-line or 25% rule makes old approvals stale.

**State is a fold.** The workspace is the accepted commands applied in order of arrival. An
identical file has an identical id, so delivering it twice does nothing. *Prove replay* rebuilds
from the command list once and twice, and compares records, corrections, versions and approvals.
Refused commands change nothing, so they are kept in the audit trail but not replayed.

**Three kinds of update, three sets of guards.**

| Mode | Refused when |
| --- | --- |
| `replace_market` | A supplier would disappear. There is no override yet |
| `add_supplier` | The supplier already has rows, which would count them twice |
| `replace_supplier_subset` | The supplier has no rows to replace, or a row belongs to someone else |

All modes also refuse a file with no rows, a different number of rows than announced, rows from
another market, a repeated row id, a failed arithmetic check, or a version that does not follow the
one the market holds. A corrected re-delivery therefore needs a new version name.

**Corrections name the exact row content the buyer saw.** If a later file changes that row, the
correction is not applied, and the screen says so. A supplier correction is also used when a later
Kosovo or Italy file needs to know a product's supplier; if that leaves two candidates, the file is
refused as unclear.

## Rules worth knowing

- **Prices** come from invoice lines, weighted by quantity. Credit notes reduce spend but do not affect price.
- **FR** uses the line net value, never the invoice total that repeats on every line. The lines must add up to that total.
- **HU** converts the unit price from forints at 394, rounds once (half to even), then multiplies. Converting line totals would differ by cents.
- **XK** uses the total without VAT. Gross, VAT, net and the VAT rate must agree on every line.
- **IT** uses the net position and the purchasing price, never the sales price. Price × quantity must equal net.
- **Fields not read from the sheet** (for example a supplier carried over from the previous version) are labelled on screen.

## Security

| Control | Stops |
| --- | --- |
| Host allowlist (421) | DNS rebinding. Set `WOLF_ALLOWED_HOSTS` when deploying |
| Same-origin, JSON-only writes (403/415) | Requests forged by another site |
| 16 KB streamed body limit (413) | Memory exhaustion |
| Strict request schemas (400) | Unknown fields, client-set times, path-like ids |
| Fixed list of readable files | Path traversal |
| 200 decisions at most (429), 1,000 audit entries | Unbounded memory. Past 1,000 entries, refusals are answered but not stored, so failed requests cannot lock the demo |
| Opaque errors (500/503) | Leaked paths and stack traces |

Text in supplier files is treated as data and never reaches a model. The optional model sees only
the finished sentence. Its answer is dropped if it contains a number the sentence does not. That
check does not catch swapped numbers or numbers written as words.

**Accepted risks:** no sign-in; the content security policy does not restrict scripts, because the
template needs inline ones; the remaining `npm audit` items need `next@16`, a major upgrade.

## Tests

`frontend/src/evidence/__tests__/`, run on the kit's real sheets with `npm test`.

| File | Covers |
| --- | --- |
| `domain`, `fr.parse`, `markets` | Money, hashing and the four parsers |
| `merge`, `workflow` | Updates, wrong labels, replay, stale approvals, corrections |
| `guards` | One test per guard. Each of 23 guards was switched off in turn, and a test failed every time |
| `api`, `security` | Routes, limits, hostile input |
| `explain` | Sentences and the optional model |

The screen itself has no automated tests.

## Next

1. A database behind `store/`, and real sign-in.
2. A supplier column, or a labelling step, for XK and IT.
3. A real source, such as a watched folder.
4. Layouts the parsers were not written against.
