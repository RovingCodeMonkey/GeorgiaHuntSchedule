import { Button, Group, Paper, Stack, Text, Title } from '@mantine/core';
import { IconAntennaBarsOff } from '@tabler/icons-react';
import { useId, type JSX } from 'react';
import type { TripDto } from '../../trips/core/plan';
import { stillExpected, waitingLine } from '../../trips/core/waiting';
import type { WaitingCheckIn } from '../../trips/core/waitingItem';
import { useTouch } from '../../trips/useTouch';
import { forgetCheckIns } from '../../trips/useWaiting';
import classes from './LatePanels.module.css';

/**
 * This user's check-ins that are still on the phone, first on the trip's page until the site has them: never called sent, with
 * what the others go by meanwhile. One the site refused stays here too, with why. `trip`: as the site gave it.
 */
export function WaitingPanel({
  trip,
  waiting,
  now,
}: {
  readonly trip: TripDto;
  readonly waiting: readonly WaitingCheckIn[];
  readonly now: Date;
}): JSX.Element | null {
  const { touch } = useTouch();
  const title = useId();
  const refusedTitle = useId();
  const going = waiting.filter((w) => w.refused === null);
  const refused = waiting.filter((w) => w.refused !== null);
  const byItself = going.every((w) => w.by_itself);
  const expected = stillExpected(trip, now);
  const drop = (item: WaitingCheckIn): void => {
    void forgetCheckIns([item.client_id]);
  };
  return (
    <>
      {going.length > 0 && (
        <Paper component="section" aria-labelledby={title} withBorder radius="md" p="md" className={classes.question}>
          <Stack gap="sm">
            <Group gap="xs" wrap="nowrap">
              <IconAntennaBarsOff size={22} aria-hidden style={{ flexShrink: 0 }} />
              <Title id={title} order={2} size="h4">
                Waiting for signal
              </Title>
            </Group>
            <Stack gap={6} component="ul" m={0} p={0} style={{ listStyle: 'none' }}>
              {going.map((item) => (
                <Group key={item.client_id} component="li" justify="space-between" gap="xs">
                  <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere', flex: '1 1 10rem' }}>
                    {waitingLine(item, now)}
                  </Text>
                  {/* Once a request went out, the site may have it: Undo is offered when it answers. */}
                  {!item.tried && (
                    <Button
                      variant="default"
                      size="compact-sm"
                      style={touch}
                      onClick={() => {
                        drop(item);
                      }}
                    >
                      Take back
                    </Button>
                  )}
                </Group>
              ))}
            </Stack>
            <Text size="sm">
              {byItself ? (
                'It’s on this phone, not sent yet. Your phone sends it by itself once there is signal.'
              ) : (
                <>
                  It’s on this phone, not sent yet.{' '}
                  <strong>It goes only while this site is open: open it again when you have signal.</strong>
                </>
              )}
            </Text>
            {expected && <Text size="sm">{expected}</Text>}
          </Stack>
        </Paper>
      )}
      {refused.length > 0 && (
        <Paper
          component="section"
          aria-labelledby={refusedTitle}
          withBorder
          radius="md"
          p="md"
          className={classes.told}
        >
          <Stack gap="sm">
            <Title id={refusedTitle} order={2} size="h4">
              {refused.length === 1 ? 'A check-in didn’t go' : 'Some check-ins didn’t go'}
            </Title>
            {refused.map((item) => (
              <Stack key={item.client_id} gap={4} align="flex-start">
                <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>
                  {waitingLine(item, now)}
                </Text>
                <Text size="sm">{item.refused} The others didn’t get it: check in again.</Text>
                <Button
                  variant="default"
                  size="compact-sm"
                  style={touch}
                  onClick={() => {
                    drop(item);
                  }}
                >
                  Got it
                </Button>
              </Stack>
            ))}
          </Stack>
        </Paper>
      )}
    </>
  );
}
