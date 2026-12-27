'use client';

import type { RecordDto, ReplayDto, LineageDto, FindingDetailDto } from 'src/data/evidence';

import { useRef, useMemo, useState, useCallback } from 'react';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Grid from '@mui/material/Grid';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Tooltip from '@mui/material/Tooltip';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';
import LinearProgress from '@mui/material/LinearProgress';

import { useEvidence } from 'src/hooks/use-evidence';

import { evidenceApi } from 'src/data/evidence';
import { DashboardContent } from 'src/layouts/dashboard';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';

import { CommandNotice } from './notice';
import { NextSteps } from './next-steps';
import { EventQueue } from './event-queue';
import { shortId, needsReview } from './labels';
import { FindingDrawer } from './finding-drawer';
import { FindingsTable } from './findings-table';
import { ApproveDialog, CorrectDialog } from './decision-dialogs';
import { plain, refusal, findingTitle, headlineText, supplierNames } from './plain';

// ----------------------------------------------------------------------

const titleSx = { color: 'primary.main', fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase' } as const;
const ruleSx = { mx: 3, mt: 2, mb: 2, height: 3, flexShrink: 0, bgcolor: 'primary.main' } as const;

const AUDIT_COLOR = { ok: 'success', duplicate: 'info', abstain: 'warning', conflict: 'error', rejected: 'error' } as const;

export function EvidenzView() {
  const { state, loading, notice, clearNotice, justChanged, run, fail, setState } = useEvidence();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [detail, setDetail] = useState<FindingDetailDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [approving, setApproving] = useState<FindingDetailDto | null>(null);
  const [correcting, setCorrecting] = useState<RecordDto | null>(null);
  const [reviewer, setReviewer] = useState('');
  const [replayResult, setReplayResult] = useState<ReplayDto | null>(null);
  const [busy, setBusy] = useState(false);
  const outcome = useRef<HTMLDivElement>(null);

  const names = useMemo(() => supplierNames(state), [state]);

  /** Brings the outcome into view: the buttons that cause it are often far below it. */
  const showOutcome = () =>
    requestAnimationFrame(() => {
      outcome.current?.focus({ preventScroll: true });
      outcome.current?.scrollIntoView({ block: 'center' });
    });

  const loadDetail = useCallback(async (key: string) => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      setDetail(await evidenceApi.finding(key));
    } catch (e) {
      setDetail(null);
      setDetailError(e instanceof Error ? e.message : 'Evidence could not be loaded.');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const open = (key: string) => {
    clearNotice();
    setOpenKey(key);
    loadDetail(key);
  };

  const deliver = async (lineageId: string, asMode?: LineageDto['mode']) => {
    setReplayResult(null);
    setBusy(true);
    await run(() => evidenceApi.ingest(lineageId, asMode));
    setBusy(false);
    showOutcome();
  };

  /**
   * Sends a decision, then reloads the open evidence panel so it never shows an old version.
   * Returns why it was not accepted, so the dialog can stay open with what was typed.
   */
  const decide = async (fn: Parameters<typeof run>[0]): Promise<string | null> => {
    setBusy(true);
    const out = await run(fn);
    if (openKey) await loadDetail(openKey);
    setBusy(false);
    if (out && (out.result.status === 'ok' || out.result.status === 'duplicate')) return null;
    clearNotice();
    if (!out) return 'The request failed and nothing was recorded. Please try again.';
    const why = refusal(out.result.detail, supplierNames(out.state));
    return `${why.title}. ${why.detail}`;
  };

  const proveReplay = async () => {
    setBusy(true);
    clearNotice();
    setReplayResult(null);
    try {
      setReplayResult(await evidenceApi.replay());
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
      showOutcome();
    }
  };

  const reset = async () => {
    setBusy(true);
    setReplayResult(null);
    try {
      setState(await evidenceApi.reset());
      clearNotice();
    } catch (e) {
      fail(e);
      showOutcome();
    } finally {
      setBusy(false);
    }
  };

  const stale = state?.findings.filter((f) => needsReview(f.approvals)) ?? [];
  const lostCorrections = state?.staleCorrections ?? [];
  const commandNotice = notice && <CommandNotice notice={notice} names={names} onClose={clearNotice} />;

  return (
    <DashboardContent maxWidth="xl">
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems="flex-start" justifyContent="space-between" sx={{ mb: 3 }}>
        <Box sx={{ maxWidth: 720 }}>
          <Typography variant="h4" component="h1">
            Is this decision still safe?
          </Typography>
          <Typography variant="body1" color="text.secondary" sx={{ mt: 1 }}>
            Buyers approve numbers, then a late supplier file changes them. This screen shows which approvals no longer
            hold, and the exact rows behind every result.
          </Typography>
          <Typography variant="caption" component="p" color="text.secondary" sx={{ mt: 1 }}>
            Demo limits: synthetic data, files are delivered by button, everything is kept in memory until the server
            restarts, and reviewer names are not checked.
            {state && ` State ${shortId(state.stateHash)}, ${state.recordCount} rows.`}
          </Typography>
        </Box>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ flexShrink: 0 }}>
          <Tooltip title="Rebuilds everything from the recorded steps, once and twice, and compares the results">
            <span>
              <Button
                variant="outlined"
                startIcon={<Iconify icon="solar:shield-check-bold" />}
                disabled={busy || !state}
                onClick={proveReplay}
              >
                Prove replay
              </Button>
            </span>
          </Tooltip>
          {state?.resettable && (
            <Button color="inherit" startIcon={<Iconify icon="solar:restart-bold" />} disabled={busy} onClick={reset}>
              Reset demo
            </Button>
          )}
        </Stack>
      </Stack>
      <Box sx={{ height: 4, mb: 1 }}>{(loading || busy) && <LinearProgress />}</Box>

      <Stack ref={outcome} tabIndex={-1} role="status" spacing={2} sx={{ mb: 3, outline: 'none', '&:empty': { mb: 0 } }}>
        {!openKey && commandNotice}
        {stale.length > 0 && (
          <Alert severity="error" icon={<Iconify icon="solar:danger-triangle-bold" />}>
            <Typography variant="subtitle2">
              {stale.length === 1 ? '1 approval is' : `${stale.length} approvals are`} no longer safe to rely on
            </Typography>
            {stale.map((f) => (
              <Typography key={f.key} variant="body2">
                {findingTitle(f)}: the approved result was replaced. It is now “{headlineText(f)}”.{' '}
                <Button size="small" color="inherit" variant="outlined" onClick={() => open(f.key)}>
                  Review evidence
                </Button>
              </Typography>
            ))}
          </Alert>
        )}
        {lostCorrections.length > 0 && (
          <Alert severity="warning">
            <Typography variant="subtitle2">
              {lostCorrections.length === 1 ? '1 correction is' : `${lostCorrections.length} corrections are`} no longer used
            </Typography>
            {lostCorrections.map((c) => (
              <Typography key={c.correctionId} variant="body2">
                {c.detail}
              </Typography>
            ))}
            <Typography variant="body2">A later file replaced the row. Check whether it still needs correcting.</Typography>
          </Alert>
        )}
        {replayResult && (
          <Alert severity={replayResult.identical ? 'success' : 'error'} onClose={() => setReplayResult(null)}>
            <Typography variant="subtitle2">
              {replayResult.identical
                ? `Replay is safe: rebuilding from all ${replayResult.commands} recorded steps, once and twice, gives the same result`
                : 'Replay gave a different result. This is a defect.'}
            </Typography>
            <Typography variant="caption" sx={{ fontFamily: 'monospace' }} component="div">
              now {shortId(replayResult.liveStateHash)} · rebuilt once {shortId(replayResult.replayedStateHash)} · rebuilt
              twice {shortId(replayResult.replayedTwiceStateHash)}
            </Typography>
          </Alert>
        )}
      </Stack>

      {state && <NextSteps state={state} disabled={busy} onOpen={open} onDeliver={deliver} />}

      <Grid container spacing={3}>
        <Grid size={{ xs: 12, lg: 4 }}>
          <Card sx={{ height: 1 }}>
            <CardHeader
              title={<Typography component="h2" sx={titleSx}>Incoming source files</Typography>}
              subheader="Late files waiting to be delivered"
            />
            <Box sx={ruleSx} />
            <Box sx={{ px: 3, pb: 3 }}>
              {state && <EventQueue lineage={state.lineage} names={names} disabled={busy} onDeliver={deliver} />}
            </Box>
          </Card>
        </Grid>

        <Grid size={{ xs: 12, lg: 8 }}>
          <Card sx={{ height: 1 }}>
            <CardHeader
              title={<Typography component="h2" sx={titleSx}>Findings</Typography>}
              subheader="Open one to see the rows behind it"
            />
            <Box sx={ruleSx} />
            {state && <FindingsTable findings={state.findings} justChanged={justChanged} onOpen={open} />}
          </Card>
        </Grid>

        <Grid size={12}>
          <Card>
            <CardHeader title={<Typography component="h2" sx={titleSx}>Audit trail</Typography>} subheader="Every step, newest first, including refusals" />
            <Box sx={ruleSx} />
            <Stack spacing={1} sx={{ px: 3, pb: 3, maxHeight: 320, overflow: 'auto' }}>
              {[...(state?.audit ?? [])].reverse().map((a) => (
                <Stack key={a.seq} direction="row" spacing={1.5} alignItems="baseline" flexWrap="wrap" useFlexGap sx={{ wordBreak: 'break-word' }}>
                  <Typography variant="caption" color="text.secondary" sx={{ minWidth: 32 }}>
                    #{a.seq}
                  </Typography>
                  <Label color={AUDIT_COLOR[a.status]}>{a.status}</Label>
                  <Typography variant="body2" sx={{ minWidth: 70 }}>
                    {a.command}
                  </Typography>
                  <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>
                    {a.subject}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {plain(a.detail, names)}
                    {a.changedFindings.length > 0 && ` → ${a.changedFindings.length} finding${a.changedFindings.length === 1 ? '' : 's'} changed`}
                  </Typography>
                </Stack>
              ))}
            </Stack>
          </Card>
        </Grid>
      </Grid>

      <FindingDrawer
        open={!!openKey}
        detail={detail}
        loading={detailLoading}
        error={detailError}
        onRetry={() => openKey && loadDetail(openKey)}
        onClose={() => {
          setOpenKey(null);
          setDetail(null);
        }}
        onApprove={setApproving}
        onCorrect={setCorrecting}
        names={names}
        notice={commandNotice}
      />

      {approving && (
        <ApproveDialog
          detail={approving}
          reviewer={reviewer}
          onReviewer={setReviewer}
          onClose={() => setApproving(null)}
          onSubmit={(body) => decide(() => evidenceApi.approve(body))}
        />
      )}

      {correcting && (
        <CorrectDialog
          record={correcting}
          suppliers={state?.suppliers ?? []}
          reviewer={reviewer}
          onReviewer={setReviewer}
          onClose={() => setCorrecting(null)}
          onSubmit={(body) => decide(() => evidenceApi.correct(body))}
        />
      )}
    </DashboardContent>
  );
}
