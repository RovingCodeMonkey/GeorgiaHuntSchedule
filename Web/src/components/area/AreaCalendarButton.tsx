import { Button, Group, Text } from '@mantine/core';
import { IconCalendarPlus } from '@tabler/icons-react';
import type { JSX } from 'react';
import type { HuntDto } from '../../api/client';
import { saveBlob } from '../../api/download';
import { areaOpenings, buildCalendar, icsFileName } from '../../calendar/ics';
import { countLabel, seasonLabelShort } from '../../search/format';
import { ACTIONS } from '../../stats/names';
import { countUse } from '../../stats/track';

/**
 * "Add to my calendar": an `.ics` with one all-day event per opening of the seasons the page shows
 * (made in the browser). Says how many undated seasons it leaves out. Nothing when none is dated.
 */
export function AreaCalendarButton({
  hunts,
  landName,
  season,
}: {
  readonly hunts: readonly HuntDto[];
  readonly landName: string;
  readonly season: number;
}): JSX.Element | null {
  const { events, undated } = areaOpenings(hunts, landName);
  if (events.length === 0) return null;
  const title = `${landName} ${seasonLabelShort(season)}`;
  return (
    <Group gap="xs" wrap="wrap" align="center">
      <Button
        variant="default"
        size="compact-sm"
        leftSection={<IconCalendarPlus size={16} aria-hidden />}
        onClick={() => {
          const file = buildCalendar(events, title, new Date());
          saveBlob(new Blob([file], { type: 'text/calendar;charset=utf-8' }), icsFileName(title));
          countUse(ACTIONS.calendarFile);
        }}
      >
        Add to my calendar
      </Button>
      <Text size="xs" c="dimmed">
        {countLabel(events.length, 'opening')}
        {undated > 0 && ` · ${countLabel(undated, 'season')} without published dates left out`}
      </Text>
    </Group>
  );
}
