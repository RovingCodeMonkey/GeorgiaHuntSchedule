import { Button, Collapse, Paper, SimpleGrid, Stack, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconChevronDown, IconChevronUp } from '@tabler/icons-react';
import { useId, type JSX } from 'react';
import { SEARCH_LINK } from '../../app/addresses';
import type { HuntDto, PublicLandDto } from '../../api/client';
import { areaSearchLink } from '../../area/seasons';
import { countLabel, seasonLabelShort } from '../../search/format';
import { AnchorLink } from '../AnchorLink';
import { HuntCard } from '../results/HuntCard';

/**
 * The land's feral hog hunts, collapsed under the seasons: the booklet's own and those DNR's rule makes
 * from the other seasons (hogs may be taken during them, with their weapons). Shown when the land has
 * hogs or any hog hunt; each card can be marked.
 */
export function AreaFeralHogs({
  land,
  season,
  hunts,
}: {
  readonly land: PublicLandDto;
  readonly season: number;
  readonly hunts: readonly HuntDto[];
}): JSX.Element | null {
  const [opened, { toggle }] = useDisclosure(false);
  const headingId = useId();
  const panelId = useId();
  const hogs = land.feralHogs;
  if (hogs.status !== 'yes' && hunts.length === 0) return null;
  const ruleMade = hunts.some((h) => h.hog_rule !== null);

  return (
    <Paper withBorder p="sm" radius="md" component="section" aria-labelledby={headingId}>
      <Stack gap="xs">
        <Button
          variant="subtle"
          color="gray"
          justify="space-between"
          fullWidth
          px={0}
          onClick={toggle}
          aria-expanded={opened}
          aria-controls={panelId}
          rightSection={opened ? <IconChevronUp size={16} /> : <IconChevronDown size={16} />}
        >
          <Text id={headingId} span fw={700} size="sm">
            Feral hogs · {countLabel(hunts.length, 'hunt')}
          </Text>
        </Button>
        <Collapse expanded={opened}>
          <Stack gap="sm" id={panelId}>
            {ruleMade && (
              <Text size="sm" c="dimmed">
                Feral hogs may be taken here during the area&apos;s other seasons, with those seasons&apos; weapons.
              </Text>
            )}
            {hogs.sections_without.length > 0 && (
              <Text size="sm" c="dimmed">
                Not in {hogs.sections_without.join(', ')}.
              </Text>
            )}
            {hunts.length === 0 ? (
              <Text size="sm" c="dimmed">
                No feral hog hunts here in {seasonLabelShort(season)}.
              </Text>
            ) : (
              <SimpleGrid cols={{ base: 1, md: 2 }} spacing="sm">
                {hunts.map((h) => (
                  <HuntCard key={h.id} hunt={h} areaLink={false} />
                ))}
              </SimpleGrid>
            )}
            <AnchorLink
              {...SEARCH_LINK}
              search={{ ...areaSearchLink(land.id, season), animal: [hogs.animal] }}
              size="sm"
            >
              Feral hog hunts here in the search
            </AnchorLink>
          </Stack>
        </Collapse>
      </Stack>
    </Paper>
  );
}
