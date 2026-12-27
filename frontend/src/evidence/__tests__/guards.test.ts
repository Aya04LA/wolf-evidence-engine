import type { FixtureRecord } from '../ingest/load-event';
import type { Command, Workspace } from '../store/workspace';
import type { SourceEvent, LineageEntry, CanonicalRecord } from '../domain/types';

import os from 'node:os';
import path from 'node:path';
import { it, vi, expect, describe, afterEach } from 'vitest';
import { cpSync, rmSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';

import { merge } from '../merge';
import { parseCsv } from '../ingest/csv';
import { ref, versions } from './helpers';
import { parseIt } from '../ingest/parse-it';
import { parseXk } from '../ingest/parse-xk';
import { sealRecord } from '../ingest/record';
import { scaleHalfEven } from '../domain/money';
import { apply, replay } from '../store/event-log';
import { approvalStatus } from '../approval/approve';
import { supplierFromPrevious } from '../ingest/common';
import { applyCorrections } from '../approval/corrections';
import { DEFAULT_POLICY, computeFindings } from '../findings/compute';
import { dispatch, workspaceHash, replayCommands } from '../store/workspace';
import { readFixtureJson, readFixtureText, referencePrices } from '../ingest/fixtures';
import { advance, versionIdOf, EMPTY_HISTORY, currentVersion } from '../provenance/graph';
import { sealEvent, fixtureEvent, baselineLineage, loadLineageEvent } from '../ingest/load-event';

/**
 * One test per guard. Each fails when its guard is switched off, so a guard cannot be removed or
 * weakened unnoticed.
 */

const R = ref();
const ctx = { ref: R, referencePrices: referencePrices(R) };
const lineages = readFixtureJson<LineageEntry[]>('update-lineage.json')!;
const lineage = (m: string) => lineages.find((l) => l.market === m)!;
const v = versions() as unknown as Record<string, Record<'v1' | 'v2', FixtureRecord[]>>;
const MARKETS = ['FR', 'HU', 'XK', 'IT'] as const;
const AT = '2026-09-27T10:00:00Z';

const unwrap = <T>(o: { status: string; value?: T; detail?: string }): T => {
  if (o.status !== 'ok') throw new Error(`${o.status}: ${o.detail}`);
  return o.value as T;
};
const baseline = (): SourceEvent[] =>
  MARKETS.map((m) => unwrap(fixtureEvent(baselineLineage(m), v[m].v1, `${m}.v1`)));
const ledger = () => replay(baseline());
const workspace = () => replayCommands(baseline().map((event): Command => ({ type: 'ingest', event })), ctx);
const load = (m: string, l: LineageEntry = lineage(m)) => loadLineageEvent(l, R, ledger().records);
const cur = (ws: Workspace, key: string) => currentVersion(ws.history, key)!;

const approve = (ws: Workspace, key: string, reviewer = 'A. Buyer') =>
  dispatch(ws, { type: 'approve', input: { findingKey: key, versionId: cur(ws, key).versionId, reviewer, at: AT } }, ctx);
const correction = (r: CanonicalRecord, field: 'qty' | 'unitPriceEURCents' | 'supplierId', to: number | string, at = AT): Command => ({
  type: 'correct',
  input: { recordId: r.id, recordContentId: r.contentId, field, to, reason: 'Delivery note', reviewer: 'A. Buyer', at },
});
const record = (ws: Workspace, id: string) => ws.effective.find((r) => r.id === id)!;

// ---------------------------------------------------------------------------------------------

describe('incomplete files are refused, not merged', () => {
  const dirs: string[] = [];
  const real = process.env.WOLF_KIT_DIR;
  afterEach(() => {
    if (real === undefined) delete process.env.WOLF_KIT_DIR;
    else process.env.WOLF_KIT_DIR = real;
    dirs.splice(0).forEach((d) => rmSync(d, { recursive: true }));
  });

  /** Points the engine at a copy of the dataset with one sheet rewritten. */
  const withSheet = (file: string, edit: (text: string) => string) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'wolf-kit-'));
    dirs.push(dir);
    cpSync(real ?? path.resolve(process.cwd(), '..', 'kit', 'dataset'), dir, { recursive: true });
    const p = path.join(dir, 'input-sheets', file);
    writeFileSync(p, edit(readFileSync(p, 'utf8')));
    process.env.WOLF_KIT_DIR = dir;
  };
  const lines = (n: number) => (t: string) => `${t.split('\n').slice(0, n).join('\n')}\n`;
  const SHEETS = [
    ['FR', 'FR-v2--Sheet1.csv', 1],
    ['HU', 'HU-v2--Sheet1.csv', 1],
    ['XK', 'XK-v2--Report.csv', 4],
    ['IT', 'IT-v2--MA CARR.csv', 2],
  ] as const;

  it.each(SHEETS)('%s: a file with headers only', (m, file, headerRows) => {
    withSheet(file, lines(headerRows));
    expect(load(m)).toMatchObject({ status: 'rejected', reason: 'incomplete_delivery' });
  });

  it.each(SHEETS)('%s: a file missing its last row', (m, file) => {
    withSheet(file, (t) => `${t.trimEnd().split('\n').slice(0, -1).join('\n')}\n`);
    // FR also reconciles invoice totals, so it may stop one step earlier. Either way: not merged.
    expect(load(m).status).not.toBe('ok');
  });

  it('a file cut off inside a quoted field is malformed, not a crash', () => {
    withSheet('HU-v2--Sheet1.csv', (t) => `${t}"cut off here`);
    expect(load('HU')).toMatchObject({ status: 'rejected', reason: 'malformed_input' });
  });

  it('an event without rows is refused by every merge mode', () => {
    const ev = unwrap(load('FR'));
    for (const mode of ['replace_market', 'add_supplier', 'replace_supplier_subset'] as const) {
      expect(merge(ledger().records, { ...ev, mode, records: [] })).toMatchObject({ reason: 'incomplete_delivery' });
    }
  });
});

describe('versions arrive in order', () => {
  const later = (n: number, previous: number): SourceEvent => {
    const rows = v.XK.v2.map((r, i) => (i === 0 ? { ...r, qty: r.qty + n } : r));
    return unwrap(fixtureEvent({ ...lineage('XK'), id: `UPD-XK-00${n}`, previous: `XK-v${previous}`, incoming: `XK-v${n}` }, rows, 't'));
  };

  it('v2 then v3 applies; v3 first is refused and leaves the state alone', () => {
    const s = ledger();
    expect(apply(apply(s, later(2, 1)), later(3, 2)).log.at(-1)!.status).toBe('applied');
    const early = apply(s, later(3, 2));
    expect(early.log.at(-1)!.detail).toMatch(/^out_of_order.*XK is at XK-v1/);
    expect(early.stateHash).toBe(s.stateHash);
  });

  it('an older file arriving after a newer one cannot overwrite it', () => {
    const s = apply(ledger(), later(3, 1));
    const old = apply(s, later(2, 1));
    expect(old.log.at(-1)!.detail).toMatch(/^out_of_order/);
    expect(old.stateHash).toBe(s.stateHash);
  });

  it('a second baseline with different rows is refused', () => {
    const s = apply(ledger(), unwrap(fixtureEvent(baselineLineage('XK'), v.XK.v2, 't')));
    expect(s.log.at(-1)!.detail).toMatch(/^out_of_order/);
  });
});

describe('malformed rows and prices', () => {
  const sheet = (key: Parameters<typeof readFixtureText>[0]) => parseCsv(readFixtureText(key)!);
  const xk = (edit: (m: string[][]) => void) => {
    const m = sheet('XK-v2');
    edit(m);
    return parseXk(m, { file: 'xk', market: 'XK', idPrefix: 'XK-LATEST', ref: R, resolveSupplier: supplierFromPrevious(ledger().records, 'XK') });
  };
  const it2 = (edit: (m: string[][]) => void) => {
    const m = sheet('IT-v2:MA CARR');
    edit(m);
    return parseIt([{ name: 'MA CARR', file: 'it', matrix: m }], {
      market: 'IT', idPrefix: 'IT-LATEST', ref: R, resolveSupplier: supplierFromPrevious(ledger().records, 'IT'),
    });
  };
  const firstLine = (m: string[][]) => m.findIndex((r, i) => i >= 4 && r[1].trim() === '' && r[0].trim() !== '');

  it('the unedited sheets parse, so each refusal below comes from the edit', () => {
    expect([xk(() => {}).status, it2(() => {}).status]).toEqual(['ok', 'ok']);
  });

  it('short rows are malformed, not a crash', () => {
    expect(xk((m) => { m[firstLine(m)].length = 5; })).toMatchObject({ reason: 'malformed_input' });
    expect(it2((m) => { m[2].length = 5; })).toMatchObject({ reason: 'malformed_input' });
  });

  it('XK: zero and negative amounts are refused even when they add up', () => {
    for (const [gross, vat, net] of [['0.00', '0.00', '0.00'], ['-118.00', '-18.00', '-100.00']]) {
      const out = xk((m) => { const r = m[firstLine(m)]; [r[6], r[7], r[8]] = [gross, vat, net]; });
      expect(out).toMatchObject({ status: 'rejected', reason: 'malformed_input' });
    }
  });

  it('XK: VAT that is consistent with gross and net but not with the rate is a conflict', () => {
    const out = xk((m) => { const r = m[firstLine(m)]; [r[6], r[7], r[8]] = ['150.00', '50.00', '100.00']; });
    expect(out).toMatchObject({ status: 'conflict', reason: 'arithmetic_mismatch' });
  });

  it('IT: a zero or negative purchasing price is refused even when it adds up', () => {
    for (const pa of [0, -5]) {
      const out = it2((m) => { m[2][11] = `${pa}.00`; m[2][10] = `${pa * Number(m[2][13])}.00`; });
      expect(out).toMatchObject({ status: 'rejected', reason: 'malformed_input' });
    }
  });

  it('IT: a row from another site is refused', () => {
    expect(it2((m) => { m[2][14] = 'MA VERN'; })).toMatchObject({ status: 'rejected', reason: 'malformed_input' });
  });
});

describe('merge and event log', () => {
  it('the same record id twice in one file is a conflict', () => {
    const ev = unwrap(load('FR'));
    expect(merge(ledger().records, { ...ev, records: [...ev.records, ev.records[0]] })).toMatchObject({
      status: 'conflict',
      reason: 'duplicate_record_id',
    });
  });

  it('an event with a failed check is not merged', () => {
    const s = ledger();
    const ev = unwrap(load('FR'));
    const out = apply(s, sealEvent(lineage('FR'), ev.records, [{ name: 'total', passed: false, detail: 'off by 1', evidence: [] }]));
    expect(out.log.at(-1)).toMatchObject({ status: 'conflict' });
    expect(out.stateHash).toBe(s.stateHash);
  });
});

describe('finding versions', () => {
  const rows = () => ledger().records;
  const find = (rs: readonly CanonicalRecord[], key: string, policy = DEFAULT_POLICY) =>
    computeFindings(rs, ctx.referencePrices, policy).find((f) => f.findingKey === key)!;
  const KEY = 'FR:WLF-1001:price-decision';

  it('changing the policy changes the version id even when the answer stays the same', () => {
    const f = find(rows(), KEY);
    expect(versionIdOf(f, { ...DEFAULT_POLICY, maxPriceSpreadPct: 26 })).not.toBe(versionIdOf(f, DEFAULT_POLICY));
  });

  it('replacing a contributing row changes the version id even when the totals stay the same', () => {
    const f = find(rows(), 'FR:spend-total');
    const [first, ...rest] = f.contributing;
    const swapped = { ...f, contributing: [sealRecord({ ...first, date: '2026-01-02' }), ...rest] };
    expect(swapped.finding).toEqual(f.finding);
    expect(versionIdOf(swapped, DEFAULT_POLICY)).not.toBe(versionIdOf(f, DEFAULT_POLICY));
  });

  it('a finding whose rows are all gone is retired once, and its approval becomes stale', () => {
    const all = computeFindings(rows(), ctx.referencePrices);
    const one = advance(EMPTY_HISTORY, all, DEFAULT_POLICY, 1).history;
    const two = advance(one, all.filter((f) => f.findingKey !== KEY), DEFAULT_POLICY, 2);
    expect(two.changedKeys).toEqual([KEY]);
    expect(currentVersion(two.history, KEY)!.finding.value).toMatchObject({ status: 'abstain', reason: 'missing_source' });
    const a = { id: 'a', findingKey: KEY, versionId: currentVersion(one, KEY)!.versionId, reviewer: 'A', note: '', at: AT };
    expect(approvalStatus(a as never, two.history)).toBe('stale');
    expect(advance(two.history, all.filter((f) => f.findingKey !== KEY), DEFAULT_POLICY, 3).changedKeys).toEqual([]);
  });

  const mixing = () => rows().filter((r) => r.iso === 'FR' && r.productCode === 'WLF-1001' && r.kind === 'invoice');

  it('two suppliers at the same average price are a tie for a buyer to resolve', () => {
    const copy = mixing().map((r) => sealRecord({ ...r, id: `${r.id}-B`, supplierId: 'sup-orbit' }));
    expect(find([...mixing(), ...copy], KEY).finding.value).toMatchObject({ status: 'conflict', reason: 'price_tie' });
  });

  it('two invoice lines are not enough evidence; three are', () => {
    expect(find(mixing().slice(0, 2), KEY).finding.value).toMatchObject({ status: 'abstain', reason: 'insufficient_rows' });
    expect(find(mixing().slice(0, 3), KEY).finding.value.status).toBe('ok');
  });
});

describe('corrections', () => {
  const any = (ws: Workspace) => ws.effective.find((r) => r.iso === 'FR' && r.supplierId === 'sup-novex' && r.kind === 'invoice')!;

  it('undoing a correction brings back the approved version, and the approval with it', () => {
    const s1 = approve(workspace(), 'FR:spend-total');
    const r = any(s1);
    const s2 = dispatch(s1, correction(r, 'qty', r.qty + 1), ctx);
    const s3 = approve(s2, 'FR:spend-total', 'B. Reviewer');
    const s4 = dispatch(s3, correction(record(s3, r.id), 'qty', r.qty, 'later'), ctx);
    expect(s4.approvals.map((a) => approvalStatus(a, s4.history))).toEqual(['current', 'stale']);

    // Replaying the first correction must not apply it again.
    const s5 = dispatch(s4, correction(r, 'qty', r.qty + 1), ctx);
    expect(s5.audit.at(-1)!.status).toBe('duplicate');
    expect(workspaceHash(s5)).toBe(workspaceHash(s4));
  });

  it('at apply time, a correction is skipped when its record has changed underneath it', () => {
    const s = workspace();
    const r = any(s);
    const s1 = dispatch(s, correction(r, 'qty', r.qty + 1), ctx);
    const changed = s.ledger.records.map((x) => (x.id === r.id ? sealRecord({ ...x, qty: 7 }) : x));
    const out = applyCorrections(changed, s1.corrections, R);
    expect(out.stale).toEqual([expect.objectContaining({ recordId: r.id })]);
    expect(out.records.find((x) => x.id === r.id)!.qty).toBe(7);
  });

  it('refuses a value that changes nothing, and values no order line could have', () => {
    const s = workspace();
    const r = any(s);
    for (const cmd of [
      correction(r, 'qty', r.qty),
      correction(r, 'qty', 999_999_999_999),
      correction(r, 'unitPriceEURCents', 99_999_999_999),
      correction(r, 'supplierId', r.supplierId),
    ]) {
      expect(dispatch(s, cmd, ctx).audit.at(-1)).toMatchObject({ status: 'rejected' });
    }
  });

  it('the local-currency value follows the corrected quantity', () => {
    const s = workspace();
    const s1 = dispatch(s, { type: 'ingest', event: unwrap(load('HU')) }, ctx);
    const r = s1.effective.find((x) => x.currency === 'HUF')!;
    const after = record(dispatch(s1, correction(r, 'qty', r.qty * 2), ctx), r.id);
    expect(after.valueLocalCents).toBe(r.valueLocalCents * 2);
    expect(after.valueEURCents).toBe(r.valueEURCents * 2);
  });

  it('scaling stays exact beyond 2^53 and rounds half to even', () => {
    expect(scaleHalfEven(9_007_199_254_740_991, 3, 3)).toBe(9_007_199_254_740_991);
    expect([scaleHalfEven(5, 1, 2), scaleHalfEven(7, 1, 2), scaleHalfEven(-5, 1, 2)]).toEqual([2, 4, -2]);
  });
});

describe('reviewer names', () => {
  it.each(['O’Brien', "O'Brien", 'अनीता', 'Zoë Müller-Weiß', 'ليلى'])('%s is accepted', (name) => {
    expect(approve(workspace(), 'FR:spend-total', name).audit.at(-1)).toMatchObject({ status: 'ok' });
  });
  it.each(['<b>x</b>', 'a\nb', '.'])('%j is refused', (name) => {
    expect(approve(workspace(), 'FR:spend-total', name).audit.at(-1)).toMatchObject({ status: 'rejected' });
  });
});

describe('prove replay can fail', () => {
  afterEach(() => vi.resetModules());

  it('reports a difference when live state does not match the command log', async () => {
    const service = await import('../api/service');
    service.__resetForTests();
    const key = 'FR:spend-total';
    const { versionId } = service.getState().findings.find((f) => f.key === key)!;
    service.approveFinding({ findingKey: key, versionId, reviewer: 'A. Buyer' });
    expect(service.replay().identical).toBe(true);
    const live = (globalThis as unknown as { __wolfEvidence: { ws: Workspace } }).__wolfEvidence;
    live.ws = { ...live.ws, approvals: [] };
    expect(service.replay().identical).toBe(false);
    service.__resetForTests();
  });
});
