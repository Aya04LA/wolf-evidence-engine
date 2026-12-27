import type { SupplierNames } from './plain';
import type { EvidenceNotice } from 'src/hooks/use-evidence';

import Alert from '@mui/material/Alert';
import Typography from '@mui/material/Typography';

import { resultText } from './plain';

// ----------------------------------------------------------------------

const SEVERITY = { ok: 'success', duplicate: 'info', abstain: 'warning', conflict: 'warning', rejected: 'warning' } as const;

type Props = { notice: EvidenceNotice; names: SupplierNames; onClose: () => void };

/** Outcome of the last command. Shown on the page, or in the evidence panel while that is open. */
export function CommandNotice({ notice, names, onClose }: Props) {
  if (notice.kind === 'error') {
    return (
      <Alert severity="error" onClose={onClose}>
        <Typography variant="subtitle2">{notice.message}</Typography>
        {notice.issues.map((i) => (
          <Typography key={i} variant="caption" component="div">
            {i}
          </Typography>
        ))}
      </Alert>
    );
  }
  const { title, detail } = resultText(notice.result, names);
  return (
    <Alert severity={SEVERITY[notice.result.status]} onClose={onClose} sx={{ wordBreak: 'break-word' }}>
      <Typography variant="subtitle2">{title}</Typography>
      {detail && <Typography variant="body2">{detail}</Typography>}
    </Alert>
  );
}
