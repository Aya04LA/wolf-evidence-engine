import type { StateDto, RecordDto, FindingDetailDto } from 'src/data/evidence';

import { useId, useState } from 'react';

import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Checkbox from '@mui/material/Checkbox';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import FormControlLabel from '@mui/material/FormControlLabel';

import { eur } from 'src/data/evidence';

import { shortId } from './labels';

// ----------------------------------------------------------------------

/** Resolves to null when the command was accepted, or to the reason it was not. */
type Submit<T> = (body: T) => Promise<string | null>;

/** Keeps the dialog, and what was typed, until the server accepts the command. */
function useSubmit<T>(onSubmit: Submit<T>, onClose: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const submit = async (body: T) => {
    setSending(true);
    setError(null);
    const reason = await onSubmit(body);
    setSending(false);
    if (reason === null) onClose();
    else setError(reason);
  };
  return { error, sending, submit };
}

/** The first thing still missing, so a disabled button is never a riddle. */
function Missing({ text }: { text: string | null }) {
  return (
    <Typography variant="caption" color="text.secondary" sx={{ flexGrow: 1, pl: 1 }} aria-live="polite">
      {text}
    </Typography>
  );
}

const reviewerMissing = (name: string) => (name.trim().length < 2 ? 'Enter the reviewer’s name.' : null);

// ----------------------------------------------------------------------

type ApproveBody = { findingKey: string; versionId: string; reviewer: string; note?: string };

type ApproveProps = {
  detail: FindingDetailDto;
  reviewer: string;
  onReviewer: (name: string) => void;
  onClose: () => void;
  onSubmit: Submit<ApproveBody>;
};

/** Approval pins the exact version shown. If it changes before submit, the server refuses it. */
export function ApproveDialog({ detail, reviewer, onReviewer, onClose, onSubmit }: ApproveProps) {
  const [note, setNote] = useState('');
  const { error, sending, submit } = useSubmit(onSubmit, onClose);
  const missing = reviewerMissing(reviewer);
  const titleId = useId();

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" aria-labelledby={titleId}>
      <DialogTitle id={titleId}>Approve this version</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Alert severity="info">
            <strong>{detail.current.headline}</strong> ({detail.key}, version {shortId(detail.current.versionId)}). If a
            later file changes this result, your approval becomes stale automatically.
          </Alert>
          <TextField
            label="Reviewer"
            value={reviewer}
            onChange={(e) => onReviewer(e.target.value)}
            helperText="Any name works in this demo: there is no sign-in"
            inputProps={{ maxLength: 80 }}
            required
          />
          <TextField
            label="Note (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            multiline
            minRows={2}
            inputProps={{ maxLength: 500 }}
          />
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Missing text={missing} />
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          disabled={missing !== null || sending}
          onClick={() =>
            submit({
              findingKey: detail.key,
              versionId: detail.current.versionId,
              reviewer: reviewer.trim(),
              ...(note.trim() ? { note: note.trim() } : {}),
            })
          }
        >
          Approve
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ----------------------------------------------------------------------

type Field = 'qty' | 'unitPriceEURCents' | 'supplierId';

type CorrectBody = {
  recordId: string;
  recordContentId: string;
  field: Field;
  to: number | string;
  reason: string;
  reviewer: string;
};

type CorrectProps = {
  record: RecordDto;
  suppliers: StateDto['suppliers'];
  reviewer: string;
  onReviewer: (name: string) => void;
  onClose: () => void;
  onSubmit: Submit<CorrectBody>;
};

const EURO = /^\d+(?:[.,]\d{1,2})?$/;

/** The same limits as the engine, so a slipped key is explained before it is sent. */
const MAX_QTY = 1_000_000;
const MAX_UNIT_PRICE_CENTS = 10_000_000;

/** Parses "49.5" / "49,50" into cents without floating point. Null if not a plain amount. */
const toCents = (raw: string): number | null => {
  const s = raw.trim();
  if (!EURO.test(s)) return null;
  const [whole, frac = ''] = s.replace(',', '.').split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
};

/** The new value, or what is wrong with it. An empty field is not an error yet. */
function parse(field: Field, raw: string, r: RecordDto): { to: number | string | null; problem: string | null } {
  const bad = (problem: string) => ({ to: null, problem });
  if (raw.trim() === '') return { to: null, problem: null };
  if (field === 'supplierId') {
    return raw === r.supplierId ? bad(`It is already ${r.brand}.`) : { to: raw, problem: null };
  }
  if (field === 'unitPriceEURCents') {
    const cents = toCents(raw);
    if (cents === null) return bad('Enter an amount in euros, for example 49.50.');
    if (cents === 0) return bad('The price must be more than zero.');
    if (cents > MAX_UNIT_PRICE_CENTS) return bad(`The price can be at most ${eur(MAX_UNIT_PRICE_CENTS)}.`);
    if (cents === r.unitPriceEURCents) return bad(`It is already ${eur(cents)}.`);
    return { to: cents, problem: null };
  }
  if (!/^-?\d+$/.test(raw.trim())) return bad('Enter a whole number of pieces.');
  const qty = Number(raw.trim());
  if (qty === 0) return bad('The quantity cannot be zero.');
  if (r.qty < 0 && qty > 0) return bad('This is a credit note, so the quantity must stay negative.');
  if (r.qty > 0 && qty < 0) return bad('This is an invoice line, so the quantity must stay positive.');
  if (Math.abs(qty) > MAX_QTY) return bad(`The quantity can be at most ${MAX_QTY.toLocaleString('en-GB')}.`);
  if (qty === r.qty) return bad(`It is already ${qty}.`);
  return { to: qty, problem: null };
}

export function CorrectDialog({ record, suppliers, reviewer, onReviewer, onClose, onSubmit }: CorrectProps) {
  const [field, setField] = useState<Field>('qty');
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const { error, sending, submit } = useSubmit(onSubmit, onClose);
  const titleId = useId();

  const { to, problem } = parse(field, value, record);
  const change = (next: string) => {
    setValue(next);
    setConfirmed(false);
  };

  const qty = field === 'qty' && typeof to === 'number' ? to : record.qty;
  const price = field === 'unitPriceEURCents' && typeof to === 'number' ? to : record.unitPriceEURCents;
  const ratio = (qty * price) / (record.qty * record.unitPriceEURCents);
  // Doubling or halving a line is more often a slipped key than a real correction.
  const large = field !== 'supplierId' && to !== null && (ratio >= 2 || ratio <= 0.5);

  const missing =
    to === null
      ? (problem ?? 'Enter the new value.')
      : large && !confirmed
        ? 'Confirm the large change.'
        : reason.trim().length < 5
          ? 'Give a reason of at least 5 characters.'
          : reviewerMissing(reviewer);

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" aria-labelledby={titleId}>
      <DialogTitle id={titleId}>Correct {record.id}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            {record.brand} · {record.description} · {record.source.file.replace('input-sheets/', '')} row {record.source.row}
          </Typography>
          <Alert severity="warning">
            The row in the file is kept and your correction sits on top. Results that use it change, and approvals of the
            old results become stale. If a later file replaces this row, your correction is no longer used and you are told.
          </Alert>
          <TextField
            select
            label="What is wrong?"
            value={field}
            onChange={(e) => {
              setField(e.target.value as Field);
              change('');
            }}
          >
            <MenuItem value="qty">Quantity (pieces)</MenuItem>
            <MenuItem value="unitPriceEURCents">Unit price (€)</MenuItem>
            <MenuItem value="supplierId">Supplier</MenuItem>
          </TextField>
          {field === 'supplierId' ? (
            <TextField
              select
              label="New supplier"
              value={value}
              onChange={(e) => change(e.target.value)}
              error={problem !== null}
              helperText={problem ?? `Now ${record.brand}`}
            >
              {suppliers.map((s) => (
                <MenuItem key={s.id} value={s.id}>
                  {s.name}
                </MenuItem>
              ))}
            </TextField>
          ) : (
            <TextField
              label={field === 'qty' ? 'New quantity' : 'New unit price (€)'}
              value={value}
              onChange={(e) => change(e.target.value)}
              error={problem !== null}
              helperText={problem ?? `Now ${field === 'qty' ? record.qty : eur(record.unitPriceEURCents)}`}
              inputProps={{ inputMode: field === 'qty' && record.qty > 0 ? 'numeric' : 'text', maxLength: 20 }}
            />
          )}
          {to !== null && field !== 'supplierId' && (
            <Alert severity={large ? 'warning' : 'info'} icon={false}>
              <Typography variant="body2">
                Line total: {eur(record.valueEURCents)} → <strong>{eur(qty * price)}</strong> ({qty} × {eur(price)})
              </Typography>
              {large && (
                <FormControlLabel
                  control={<Checkbox size="small" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />}
                  label="This is a large change, and it is what I mean"
                />
              )}
            </Alert>
          )}
          <TextField
            label="Reason (what shows the new value is right?)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            multiline
            minRows={2}
            inputProps={{ maxLength: 500 }}
            required
          />
          <TextField
            label="Reviewer"
            value={reviewer}
            onChange={(e) => onReviewer(e.target.value)}
            inputProps={{ maxLength: 80 }}
            required
          />
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Missing text={missing} />
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          color="warning"
          disabled={missing !== null || sending}
          onClick={() =>
            to !== null &&
            submit({
              recordId: record.id,
              recordContentId: record.contentId,
              field,
              to,
              reason: reason.trim(),
              reviewer: reviewer.trim(),
            })
          }
        >
          Save correction
        </Button>
      </DialogActions>
    </Dialog>
  );
}
