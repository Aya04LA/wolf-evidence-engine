import type { StackProps } from '@mui/material/Stack';
import type { FindingSummaryDto } from 'src/data/evidence';

import { useMemo, useState } from 'react';
import { varAlpha } from 'minimal-shared/utils';

import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Link from '@mui/material/Link';
import Table from '@mui/material/Table';
import Stack from '@mui/material/Stack';
import TableRow from '@mui/material/TableRow';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import Typography from '@mui/material/Typography';
import TableContainer from '@mui/material/TableContainer';

import { reasonText, findingTitle } from './plain';
import { VersionTag, ApprovalLabel, FindingStatusLabel } from './labels';

// ----------------------------------------------------------------------

type Props = {
  findings: FindingSummaryDto[];
  justChanged: ReadonlySet<string>;
  onOpen: (key: string) => void;
};

/** On a phone the approval moves under the result, so no column is cut off. */
const wideOnly = { display: { xs: 'none', sm: 'table-cell' } };

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function Decision({ finding: f, sx }: { finding: FindingSummaryDto; sx?: StackProps['sx'] }) {
  return (
    <Stack spacing={0.5} alignItems="flex-start" sx={sx}>
      {f.status !== 'ok' && <FindingStatusLabel status={f.status} />}
      {(f.status === 'ok' || f.approvals.length > 0) && <ApprovalLabel approvals={f.approvals} />}
      <VersionTag id={f.versionId} count={f.versionCount} />
    </Stack>
  );
}

export function FindingsTable({ findings, justChanged, onOpen }: Props) {
  const markets = useMemo(() => [...new Set(findings.map((f) => f.market))].sort(), [findings]);
  const [market, setMarket] = useState<string>('all');
  const visible = findings.filter((f) => market === 'all' || f.market === market);

  return (
    <>
      <Tabs
        value={market}
        onChange={(_, v) => setMarket(v)}
        variant="scrollable"
        scrollButtons="auto"
        allowScrollButtonsMobile
        sx={{ px: 3 }}
      >
        <Tab value="all" label="All markets" />
        {markets.map((m) => (
          <Tab key={m} value={m} label={m} />
        ))}
      </Tabs>
      <TableContainer sx={{ overflowX: 'auto' }}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Finding</TableCell>
              <TableCell>Current result</TableCell>
              <TableCell sx={wideOnly}>Approval</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {visible.map((f) => (
              <TableRow
                key={f.key}
                hover
                sx={
                  justChanged.has(f.key)
                    ? { bgcolor: (t) => varAlpha(t.vars.palette.warning.mainChannel, 0.16) }
                    : undefined
                }
              >
                <TableCell>
                  <Link
                    component="button"
                    type="button"
                    variant="subtitle2"
                    color="inherit"
                    underline="always"
                    sx={{ textAlign: 'left' }}
                    onClick={() => onOpen(f.key)}
                  >
                    {findingTitle(f)}
                  </Link>
                  {f.productCode && (
                    <Typography variant="caption" component="div" color="text.secondary">
                      {f.productCode} · which supplier?
                    </Typography>
                  )}
                  {justChanged.has(f.key) && (
                    <Typography variant="caption" component="div" color="warning.main">
                      Just changed
                    </Typography>
                  )}
                </TableCell>
                <TableCell>
                  <Typography variant="body2">
                    {f.status === 'ok' ? f.headline : sentence(reasonText(f.reason))}
                  </Typography>
                  <Decision finding={f} sx={{ mt: 1, display: { sm: 'none' } }} />
                </TableCell>
                <TableCell sx={wideOnly}>
                  <Decision finding={f} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </>
  );
}
