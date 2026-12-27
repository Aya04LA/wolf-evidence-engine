import type { AuditDto, StateDto, LineageDto, VersionDto, FindingSummaryDto } from 'src/data/evidence';

import { eur } from 'src/data/evidence';

/**
 * Engine wording → buyer wording. The engine and its audit trail keep stable codes; only the
 * screen translates them.
 */

export type SupplierNames = ReadonlyMap<string, string>;

export const supplierNames = (state: StateDto | null): SupplierNames =>
  new Map((state?.suppliers ?? []).map((s) => [s.id, s.name]));

export const MODE_TEXT: Record<LineageDto['mode'], string> = {
  replace_market: 'replace the whole market',
  add_supplier: 'add a new supplier',
  replace_supplier_subset: "replace one supplier's rows",
};

/** Why a finding gives no answer, or why a command was refused. */
const REASON: Record<string, string> = {
  // no answer
  price_inconsistent: 'prices vary too much',
  insufficient_rows: 'too few invoice lines',
  missing_source: 'no source rows',
  price_tie: 'two suppliers tie on price',
  // refused file
  wrong_scope: 'The file does not do what its label says',
  market_mismatch: 'The file contains rows from another market',
  incomplete_delivery: 'The file is incomplete',
  out_of_order: 'The file arrived out of order',
  malformed_input: 'The input could not be read',
  unknown_lineage: 'Not recognised',
  reconciliation_failed: 'The totals in the file do not add up',
  arithmetic_mismatch: 'The amounts in the file do not add up',
  duplicate_record_id: 'The file contains the same row twice',
  currency_mismatch: 'The file mixes currencies',
  unknown_currency: 'There is no exchange rate for this currency',
  unknown_product: 'The file names an unknown product',
  unresolved_supplier: 'The supplier is not clear',
  supplier_mismatch: 'The file is from a different supplier',
  unit_unverified: 'The unit is not clear',
  // refused decision
  stale_version: 'The evidence changed while you were looking at it',
  not_approvable: 'There is no recommendation to approve',
  invalid_correction: 'This correction cannot be recorded',
};

export const reasonText = (code: string | null): string => (code && REASON[code]) || 'reason unknown';

/** Replaces supplier ids, reason codes and mode codes inside an engine sentence. */
export function plain(text: string, names: SupplierNames): string {
  return text
    .replace(/sup-[a-z]+/g, (id) => names.get(id) ?? id)
    .replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (code) => {
      const mode = MODE_TEXT[code as LineageDto['mode']];
      return mode ? `“${mode}”` : (REASON[code] ?? code);
    });
}

/** "wrong_scope: UPD-…: detail" → a plain title and the engine's detail in plain words. */
export function refusal(detail: string, names: SupplierNames): { title: string; detail: string } {
  const [, code, rest] = /^([a-z_]+): ([\s\S]*)$/.exec(detail) ?? [null, '', detail];
  return { title: REASON[code] ?? 'Refused', detail: plain(rest, names) };
}

export const headlineText = (f: Pick<FindingSummaryDto, 'status' | 'reason' | 'headline'>): string =>
  f.status === 'ok' ? f.headline : `No recommendation: ${reasonText(f.reason)}`;

export const findingTitle = (f: Pick<FindingSummaryDto, 'kind' | 'market' | 'productCode' | 'productName'>): string =>
  f.kind === 'spend_total' ? `${f.market} · net spend` : `${f.market} · ${f.productName ?? f.productCode}`;

/** Why there is no recommendation, with the prices behind it in euros. */
export function whyNot(v: VersionDto, names: SupplierNames): string {
  const { facts } = v;
  if (facts.kind === 'price_decision') {
    const name = (id: string) => names.get(id) ?? id;
    if (v.reason === 'price_inconsistent') {
      const c = facts.candidates.find((x) => x.status === 'unstable_price');
      if (c) {
        return `${name(c.supplierId)} charged between ${eur(c.minUnitPriceEURCents)} and ${eur(c.maxUnitPriceEURCents)} for the same part. That is more than the 25% spread the rule allows, and no other supplier has steady prices.`;
      }
    }
    if (v.reason === 'insufficient_rows') return 'No supplier has at least 3 invoice lines for this part.';
    if (v.reason === 'price_tie') return 'The cheapest suppliers have the same average price, so a buyer has to choose.';
  }
  return v.detail ? plain(v.detail, names) : '';
}

const DONE: Record<AuditDto['command'], string> = {
  ingest: 'File applied',
  approve: 'Approval recorded',
  correct: 'Correction recorded',
};
const REPEATED: Record<AuditDto['command'], string> = {
  ingest: 'This file was already applied. Nothing changed and nothing was counted twice.',
  approve: 'This approval was already recorded. Nothing changed.',
  correct: 'This correction was already recorded. Nothing changed.',
};

export function resultText(r: AuditDto, names: SupplierNames): { title: string; detail: string } {
  if (r.status === 'duplicate') return { title: `${r.subject}: ${REPEATED[r.command]}`, detail: '' };
  if (r.status !== 'ok') {
    const why = refusal(r.detail, names);
    return { title: `Refused, nothing changed. ${why.title}.`, detail: why.detail };
  }
  const n = r.changedFindings.length;
  return {
    title: `${DONE[r.command]}: ${r.subject}`,
    detail: r.command === 'approve' ? '' : `${n} finding${n === 1 ? '' : 's'} changed.`,
  };
}
