import { Button, Group, Text } from '@mantine/core';
import type { JSX } from 'react';
import { markSpan } from '../../calendar/conflicts';
import type { FriendHunt } from '../../calendar/highlights';
import { daysSummary } from '../../marks/days';
import { huntOfMark, MARK_LABELS, type HuntMarkDto } from '../../marks/marks';
import { huntTitle } from '../../search/format';
import type { PlanRequest } from './usePlanSheet';

/**
 * A friend's hunt as one line ("👥 Sam · Going · Cedar Creek WMA · Deer · Archery · Sep 12–13"), with
 * **Join** when it is a Going hunt with days on a hunt the user isn't going to: Join opens the plan
 * sheet on the friend's days. The day drawer's pinned plans and a bar opened in place both show it.
 */
export function FriendHuntLine({
  friendHunt,
  marks,
  season,
  onPlan,
}: {
  readonly friendHunt: FriendHunt;
  readonly marks: readonly HuntMarkDto[];
  readonly season: number | null;
  readonly onPlan: (request: PlanRequest) => void;
}): JSX.Element {
  const { friend, mark } = friendHunt;
  const own = marks.find((m) => m.hunt_id === mark.hunt_id) ?? null;
  const joinable = mark.status === 'going' && own?.status !== 'going' && markSpan(mark) !== null;
  return (
    <Group justify="space-between" wrap="nowrap" gap="xs">
      <Text size="sm">
        👥 {friend.name} · {MARK_LABELS[mark.status]} · {mark.location_name} · {huntTitle(mark)}
        {mark.days ? ` · ${daysSummary(mark.days, 2)}` : ''}
      </Text>
      {joinable && season !== null && (
        <Button
          size="compact-sm"
          variant="light"
          aria-label={`Join ${friend.name} at ${mark.location_name}, ${huntTitle(mark)}`}
          style={{ flexShrink: 0 }}
          onClick={() => {
            onPlan({ hunt: huntOfMark(mark, season), mark: own, initialDays: mark.days, initialStatus: 'going' });
          }}
        >
          Join
        </Button>
      )}
    </Group>
  );
}
