import { IconArrowLeft } from '@tabler/icons-react';
import type { JSX } from 'react';
import { SEARCH_LINK } from '../../app/addresses';
import { returnLabel, useCalendarReturn } from '../../state/calendarReturn';
import { todayIso } from '../../search/when';
import { ButtonLink } from '../ButtonLink';

/**
 * "Back to calendar · Sep 7 – 13, 2026": shown on a List or Map opened from the calendar, it opens
 * the calendar again with the week and filters exactly as left (a new history entry). Nothing
 * without a saved calendar.
 */
export function BackToCalendar(): JSX.Element | null {
  const saved = useCalendarReturn((s) => s.search);
  if (!saved) return null;
  return (
    <ButtonLink
      {...SEARCH_LINK}
      search={saved}
      variant="light"
      size="sm"
      leftSection={<IconArrowLeft size={16} />}
      style={{ alignSelf: 'flex-start' }}
    >
      {returnLabel(saved, todayIso())}
    </ButtonLink>
  );
}
