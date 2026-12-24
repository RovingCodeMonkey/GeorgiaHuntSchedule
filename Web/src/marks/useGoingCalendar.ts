/**
 * "Add my Going hunts to my calendar": one `.ics` of every hunt the user marked Going, made in the
 * browser from their marks (`calendar/ics.ts`). Used by the account menu and the calendar's My season.
 */
import { notifications } from '@mantine/notifications';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { api, unwrap } from '../api/client';
import { saveBlob } from '../api/download';
import type { ApiSearchBody } from '../search/request';
import { ACTIONS } from '../stats/names';
import { countUse } from '../stats/track';
import type { HuntMarkDto } from './marks';
import { useMyMarks } from './useMarks';

/** The file's name and calendar name. */
export const GOING_FILE_TITLE = 'My Going hunts';

/**
 * The search that finds the Going hunts' booklet pages: the user's Going hunts in every hunt year
 * they have one (the API allows 1,000 a page). Null without any.
 */
export function goingSearchBody(
  marks: readonly Pick<HuntMarkDto, 'status' | 'season_start_year'>[],
): ApiSearchBody | null {
  const seasons = [...new Set(marks.filter((m) => m.status === 'going').map((m) => m.season_start_year))].sort(
    (a, b) => a - b,
  );
  if (seasons.length === 0) return null;
  return { season: seasons.map(String), marks: ['going'], limit: 1000, offset: 0 };
}

export interface GoingCalendar {
  /** How many hunts are marked Going. */
  readonly going: number;
  /** True while the file is being made. */
  readonly busy: boolean;
  /** Makes and saves the file (a no-op without Going hunts). */
  readonly download: () => Promise<void>;
}

export function useGoingCalendar(): GoingCalendar {
  const { marks } = useMyMarks();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const going = marks.filter((m) => m.status === 'going').length;

  const download = useCallback(async (): Promise<void> => {
    const body = goingSearchBody(marks);
    if (body === null) return;
    setBusy(true);
    try {
      // The marks carry place, animal, weapon and dates; only the booklet pages need the hunts.
      const found = await queryClient.query({
        queryKey: ['hunts', 'signed-in', body],
        queryFn: () => unwrap(api.hunts.search.$post({ json: body })),
      });
      const pages = new Map(found.hunts.map((h) => [h.id, h.source_page]));
      const { buildCalendar, goingEvents, icsFileName } = await import('../calendar/ics');
      const { events } = goingEvents(marks, pages);
      const file = buildCalendar(events, GOING_FILE_TITLE, new Date());
      saveBlob(new Blob([file], { type: 'text/calendar;charset=utf-8' }), icsFileName(GOING_FILE_TITLE));
      countUse(ACTIONS.calendarFile);
    } catch {
      notifications.show({ color: 'red', message: 'Could not make the calendar file. Try again when online.' });
    } finally {
      setBusy(false);
    }
  }, [marks, queryClient]);

  return { going, busy, download };
}
