import type { SupplierNames } from './plain';
import type { LineageDto } from 'src/data/evidence';

import { useState } from 'react';

import Box from '@mui/material/Box';
import Menu from '@mui/material/Menu';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Typography from '@mui/material/Typography';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';

import { TOUR_FILE } from './next-steps';
import { refusal, MODE_TEXT } from './plain';

// ----------------------------------------------------------------------

const WRONG_LABELS: LineageDto['mode'][] = ['replace_market', 'add_supplier', 'replace_supplier_subset'];

type Props = {
  lineage: LineageDto[];
  names: SupplierNames;
  disabled: boolean;
  onDeliver: (lineageId: string, asMode?: LineageDto['mode']) => void;
};

export function EventQueue({ lineage, names, disabled, onDeliver }: Props) {
  const [menu, setMenu] = useState<{ anchor: HTMLElement; item: LineageDto } | null>(null);

  // The guided demo uses the French file, so it comes first.
  const ordered = [...lineage].sort((a, b) => Number(b.id === TOUR_FILE) - Number(a.id === TOUR_FILE));

  return (
    <Stack spacing={1.5}>
      {ordered.map((l) => (
        <Box
          key={l.id}
          sx={{ p: 1.5, borderRadius: 1.5, border: (t) => `1px solid ${t.vars.palette.divider}` }}
        >
          <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.5 }}>
            <Typography variant="subtitle2">{l.id}</Typography>
            {l.status === 'applied' && <Label color="success">Applied</Label>}
            {l.status === 'pending' && <Label color="info">Waiting</Label>}
            {l.status === 'refused' && <Label color="error">Refused</Label>}
          </Stack>
          <Typography variant="body2" color="text.secondary">
            {l.incoming}: {MODE_TEXT[l.mode]}
            {l.scopeSupplierId ? ` (${names.get(l.scopeSupplierId) ?? l.scopeSupplierId})` : ''}. Follows {l.previous}.
          </Typography>
          {l.status === 'refused' && l.lastDetail && (
            <Typography variant="body2" color="error.main" sx={{ mt: 0.5 }}>
              {refusal(l.lastDetail, names).title}. {refusal(l.lastDetail, names).detail}
            </Typography>
          )}
          <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
            <Button
              size="small"
              variant={l.status === 'applied' ? 'outlined' : 'contained'}
              startIcon={<Iconify icon={l.status === 'applied' ? 'solar:restart-bold' : 'solar:inbox-in-bold'} />}
              disabled={disabled}
              onClick={() => onDeliver(l.id)}
            >
              {l.status === 'applied' ? 'Deliver again' : 'Deliver file'}
            </Button>
            <Button
              size="small"
              color="inherit"
              startIcon={<Iconify icon="solar:danger-triangle-bold" />}
              disabled={disabled}
              onClick={(e) => setMenu({ anchor: e.currentTarget, item: l })}
            >
              Wrong label…
            </Button>
          </Stack>
        </Box>
      ))}

      <Menu anchorEl={menu?.anchor} open={!!menu} onClose={() => setMenu(null)}>
        <MenuItem disabled sx={{ typography: 'caption' }}>
          Test the guard: deliver this file labelled as…
        </MenuItem>
        {menu &&
          WRONG_LABELS.filter((m) => m !== menu.item.mode).map((m) => (
            <MenuItem
              key={m}
              onClick={() => {
                onDeliver(menu.item.id, m);
                setMenu(null);
              }}
            >
              {MODE_TEXT[m]}
            </MenuItem>
          ))}
      </Menu>
    </Stack>
  );
}
