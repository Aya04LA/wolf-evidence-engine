import type { StateDto } from 'src/data/evidence';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';

import { Label } from 'src/components/label';

// ----------------------------------------------------------------------

export const TOUR_FINDING = 'FR:spend-total';
export const TOUR_FILE = 'UPD-FR-002';

type Props = {
  state: StateDto;
  disabled: boolean;
  onOpen: (key: string) => void;
  onDeliver: (lineageId: string) => void;
};

/** The shortest path through the demo. Progress is read from the state, not stored. */
export function NextSteps({ state, disabled, onOpen, onDeliver }: Props) {
  const approvals = state.findings.find((f) => f.key === TOUR_FINDING)?.approvals ?? [];
  const delivered = state.lineage.find((l) => l.id === TOUR_FILE)?.status === 'applied';

  const steps = [
    {
      title: 'Approve a number',
      text: 'Open the French net spend and approve it.',
      done: approvals.length > 0,
      button: 'Open French spend',
      onClick: () => onOpen(TOUR_FINDING),
    },
    {
      title: 'Let a late file arrive',
      text: 'The French file repairs one supplier. Your approval turns stale.',
      done: delivered,
      button: 'Deliver French file',
      onClick: () => onDeliver(TOUR_FILE),
    },
    {
      title: 'Check and decide again',
      text: 'See which rows changed, then approve the new number.',
      done: delivered && approvals.some((a) => a.status === 'current'),
      button: 'Review the change',
      onClick: () => onOpen(TOUR_FINDING),
    },
  ];
  const next = steps.findIndex((s) => !s.done);

  return (
    <Card component="section" aria-label="Try it in three steps" sx={{ mb: 3, p: 3 }}>
      <Typography variant="h6" component="h2" sx={{ mb: 2 }}>
        Try it in three steps
      </Typography>
      <Box component="ol" sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' } }}>
        {steps.map((s, i) => (
          <Stack component="li" key={s.title} spacing={0.75} alignItems="flex-start">
            <Stack direction="row" spacing={1} alignItems="center">
              <Typography variant="subtitle1" component="h3">
                {i + 1}. {s.title}
              </Typography>
              {s.done && <Label color="success">Done</Label>}
            </Stack>
            <Typography variant="body2" color="text.secondary" sx={{ flexGrow: 1 }}>
              {s.text}
            </Typography>
            <Button size="small" variant={i === next ? 'contained' : 'outlined'} disabled={disabled || s.done} onClick={s.onClick}>
              {s.button}
            </Button>
          </Stack>
        ))}
      </Box>
    </Card>
  );
}
