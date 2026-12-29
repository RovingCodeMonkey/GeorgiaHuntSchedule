import { Badge, Group, Select, Stack, Table, Text, TextInput } from '@mantine/core';
import { IconPlus, IconSearch } from '@tabler/icons-react';
import { getRouteApi } from '@tanstack/react-router';
import type { JSX } from 'react';
import { usePublicLands } from '../../../admin/api';
import { LAND_HOG_COLORS, LAND_HOG_LABELS, LAND_HOG_STATUSES } from '../../../admin/feral-hogs';
import { OUTLINE_STATE_LABELS, OUTLINE_STATES, outlineState, type OutlineState } from '../../../admin/outline';
import { AdminPageHeader, QueryView } from '../../../admin/ui';
import { can, useMe } from '../../../auth/session';
import { AnchorLink } from '../../../components/AnchorLink';
import { ButtonLink } from '../../../components/ButtonLink';

const route = getRouteApi('/signed-in/admin/public-lands');

const OUTLINE_COLORS: Readonly<Record<OutlineState, string>> = {
  published: 'teal',
  guessed: 'orange',
  derived: 'cyan',
  staff: 'blue',
  none: 'gray',
};

/** Every public land: where it is on the map, its counties and zones, and how many hunts use it. */
export function PublicLandsPage(): JSX.Element {
  const { q = '', outline, hogs } = route.useSearch();
  const navigate = route.useNavigate();
  const user = useMe().data?.user;
  const lands = usePublicLands();

  return (
    <Stack gap="md">
      <AdminPageHeader
        title="Public lands"
        description="Hunts link to these for the map and distance search. A land without a point or shape isn’t on the map."
        actions={
          can(user, { publicLand: ['create'] }) && (
            <ButtonLink to="/admin/public-lands/new" leftSection={<IconPlus size={16} />}>
              Add a public land
            </ButtonLink>
          )
        }
      />
      <Group gap="sm" align="flex-end">
        <TextInput
          label="Find"
          placeholder="Name, county or zone"
          leftSection={<IconSearch size={16} />}
          w={{ base: '100%', sm: 320 }}
          value={q}
          onChange={(e) => {
            const next = e.currentTarget.value;
            void navigate({ search: (s) => ({ ...s, q: next === '' ? undefined : next }), replace: true });
          }}
        />
        <Select
          label="Outline"
          w={{ base: '100%', sm: 180 }}
          data={[
            { value: 'all', label: 'Any' },
            ...OUTLINE_STATES.map((s) => ({ value: s, label: OUTLINE_STATE_LABELS[s] })),
          ]}
          value={outline ?? 'all'}
          allowDeselect={false}
          onChange={(value) => {
            const next = OUTLINE_STATES.find((s) => s === value);
            void navigate({ search: (s) => ({ ...s, outline: next }), replace: true });
          }}
        />
        <Select
          label="Feral hogs"
          w={{ base: '100%', sm: 180 }}
          data={[
            { value: 'all', label: 'Any' },
            ...LAND_HOG_STATUSES.map((s) => ({ value: s, label: LAND_HOG_LABELS[s] })),
          ]}
          value={hogs ?? 'all'}
          allowDeselect={false}
          onChange={(value) => {
            const next = LAND_HOG_STATUSES.find((s) => s === value);
            void navigate({ search: (s) => ({ ...s, hogs: next }), replace: true });
          }}
        />
      </Group>
      <QueryView query={lands}>
        {(list) => {
          const needle = q.trim().toLowerCase();
          const shown = list.filter(
            (l) =>
              (!needle ||
                [l.name, ...l.counties, ...l.zones, l.locationType ?? ''].some((v) =>
                  v.toLowerCase().includes(needle),
                )) &&
              (!outline || outlineState(l) === outline) &&
              (!hogs || l.hogs === hogs),
          );
          return (
            <Stack gap="xs">
              <Text size="sm" c="dimmed">
                {shown.length} of {list.length} lands
              </Text>
              <Table.ScrollContainer type="native" tabIndex={0} minWidth={820}>
                <Table striped highlightOnHover verticalSpacing="xs">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Name</Table.Th>
                      <Table.Th>Type</Table.Th>
                      <Table.Th>Counties</Table.Th>
                      <Table.Th>On the map</Table.Th>
                      <Table.Th>Outline</Table.Th>
                      <Table.Th>Hogs</Table.Th>
                      <Table.Th ta="right">Hunts</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {shown.map((land) => {
                      const shapes = land.geometries.filter((g) => g.source !== 'csv').reduce((n, g) => n + g.count, 0);
                      const state = outlineState(land);
                      return (
                        <Table.Tr key={land.id}>
                          <Table.Td>
                            <AnchorLink to="/admin/public-lands/$landId" params={{ landId: String(land.id) }} fw={500}>
                              {land.name}
                            </AnchorLink>
                          </Table.Td>
                          <Table.Td>{land.locationType ?? '—'}</Table.Td>
                          <Table.Td>
                            <Text size="sm" lineClamp={1}>
                              {land.counties.join(', ') || '—'}
                            </Text>
                          </Table.Td>
                          <Table.Td>
                            <Group gap={4}>
                              {land.position && (
                                <Badge size="sm" variant="light">
                                  Point
                                </Badge>
                              )}
                              {shapes > 0 && (
                                <Badge size="sm" variant="light" color="teal">
                                  {shapes} {shapes === 1 ? 'shape' : 'shapes'}
                                </Badge>
                              )}
                              {land.geometries.length === 0 && (
                                <Badge size="sm" variant="light" color="orange">
                                  Missing
                                </Badge>
                              )}
                            </Group>
                          </Table.Td>
                          <Table.Td>
                            <Badge size="sm" variant="light" color={OUTLINE_COLORS[state]}>
                              {OUTLINE_STATE_LABELS[state]}
                            </Badge>
                          </Table.Td>
                          <Table.Td>
                            <Badge size="sm" variant="light" color={LAND_HOG_COLORS[land.hogs]}>
                              {LAND_HOG_LABELS[land.hogs]}
                            </Badge>
                          </Table.Td>
                          <Table.Td ta="right">{land.hunts.toLocaleString()}</Table.Td>
                        </Table.Tr>
                      );
                    })}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            </Stack>
          );
        }}
      </QueryView>
    </Stack>
  );
}
