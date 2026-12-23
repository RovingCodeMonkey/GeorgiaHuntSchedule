import { Badge, Button, VisuallyHidden } from '@mantine/core';
import { IconAdjustmentsHorizontal } from '@tabler/icons-react';
import { useId, type JSX } from 'react';
import classes from './FiltersButton.module.css';
import { FILTERS_BUTTON_ID, FILTERS_PANEL_ID } from './ids';

export interface FiltersButtonProps {
  /** Whether the filters show (sidebar on desktop, drawer elsewhere). */
  readonly open: boolean;
  /** How many filters are active; no badge at 0. */
  readonly count: number;
  readonly onToggle: () => void;
  /** `header`: in the desktop header bar; `row`: first in the phone and tablet animals row. */
  readonly placement: 'header' | 'row';
}

/** Hides, shows or opens the filters. Its name is "Filters" in every state; the count is its description. */
export function FiltersButton({ open, count, onToggle, placement }: FiltersButtonProps): JSX.Element {
  const header = placement === 'header';
  const filled = header && open;
  const countId = useId();
  return (
    <>
      <Button
        id={header ? FILTERS_BUTTON_ID : undefined}
        size={header ? 'xs' : 'sm'}
        h={header ? 32 : 40}
        px={12}
        radius="xl"
        variant={filled ? 'filled' : 'default'}
        classNames={{ section: classes.section }}
        leftSection={<IconAdjustmentsHorizontal size={18} aria-hidden />}
        rightSection={
          count > 0 ? (
            <Badge size="sm" px={5} miw={18} variant={filled ? 'white' : 'filled'} aria-hidden>
              {/* Drawn by CSS: as text it would have to be part of the name, which stays "Filters". */}
              <span className={classes.count} data-count={count} />
            </Badge>
          ) : undefined
        }
        style={{ flexShrink: 0 }}
        aria-label="Filters"
        aria-expanded={open}
        aria-controls={FILTERS_PANEL_ID}
        aria-describedby={count > 0 ? countId : undefined}
        onClick={onToggle}
      >
        Filters
      </Button>
      {count > 0 && <VisuallyHidden id={countId}>{String(count)} active</VisuallyHidden>}
    </>
  );
}
