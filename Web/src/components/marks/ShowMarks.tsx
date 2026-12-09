import { Button, Checkbox, Group, Pill, Stack, Text } from '@mantine/core';
import { IconBookmark } from '@tabler/icons-react';
import { useId, type JSX } from 'react';
import {
  DEFAULT_SHOW_MARKS,
  isDefaultShow,
  SHOW_MARK_OPTIONS,
  showMarksLabel,
  toggleShowMark,
} from '../../marks/marks';
import { useMyMarks, useSetShowMarks, useShowMarks } from '../../marks/useMarks';

/**
 * The account's "My marks" choice: which hunts every page shows, by the user's mark (Not marked,
 * Interested, Going, Ignored). Saved on every change; the last ticked box can't be unticked.
 */
export function ShowMarksControl({ title = 'My marks' }: { readonly title?: string }): JSX.Element {
  const show = useShowMarks();
  const setShow = useSetShowMarks();
  const labelId = useId();
  return (
    <Stack gap={4}>
      <Text id={labelId} size="xs" fw={600} c="dimmed">
        {title}
      </Text>
      <Group gap="xs" role="group" aria-labelledby={labelId}>
        {SHOW_MARK_OPTIONS.map((o) => {
          const checked = show.includes(o.value);
          return (
            <Checkbox
              key={o.value}
              size="xs"
              label={o.label}
              checked={checked}
              disabled={checked && show.length === 1}
              onChange={(e) => void setShow(toggleShowMark(show, o.value, e.currentTarget.checked))}
            />
          );
        })}
      </Group>
    </Stack>
  );
}

/** The removable chip for the account's choice while it isn't the default; nothing otherwise. */
export function MarkedChip(): JSX.Element | null {
  const show = useShowMarks();
  const setShow = useSetShowMarks();
  const label = showMarksLabel(show);
  if (!label) return null;
  return (
    <Pill
      size="md"
      withRemoveButton
      onRemove={() => void setShow(DEFAULT_SHOW_MARKS)}
      // Mantine hides a pill's remove button from keyboards and screen readers; this one is the
      // only way back to the default outside the account menu and filters, so it stays reachable.
      removeButtonProps={{ 'aria-label': 'Show all hunts', 'aria-hidden': false, tabIndex: 0 }}
    >
      <IconBookmark size={12} aria-hidden style={{ marginRight: 4, verticalAlign: '-1px' }} />
      {label}
    </Pill>
  );
}

/** "Show all hunts" (back to the default choice), for empty states and notes; nothing at the default. */
export function ShowAllHuntsButton(): JSX.Element | null {
  const show = useShowMarks();
  const setShow = useSetShowMarks();
  if (isDefaultShow(show)) return null;
  return (
    <Button size="compact-sm" variant="light" onClick={() => void setShow(DEFAULT_SHOW_MARKS)}>
      Show all hunts
    </Button>
  );
}

/**
 * "Show ignored" (ticks Ignored), for empty states and the area page's note: only while the user
 * has Ignored hunts that the choice hides (`force`: the caller knows some are hidden here).
 */
export function ShowIgnoredButton({ force = false }: { readonly force?: boolean }): JSX.Element | null {
  const show = useShowMarks();
  const setShow = useSetShowMarks();
  const { marks } = useMyMarks();
  const hasIgnored = force || marks.some((m) => m.status === 'ignored');
  if (show.includes('ignored') || !hasIgnored) return null;
  return (
    <Button size="compact-sm" variant="light" onClick={() => void setShow(toggleShowMark(show, 'ignored', true))}>
      Show ignored
    </Button>
  );
}
