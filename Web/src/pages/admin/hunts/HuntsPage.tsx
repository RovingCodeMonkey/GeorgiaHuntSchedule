import {
  Badge,
  Checkbox,
  Group,
  Pagination,
  SegmentedControl,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
} from '@mantine/core';
import { useDebouncedCallback } from '@mantine/hooks';
import { IconPlus, IconSearch } from '@tabler/icons-react';
import { getRouteApi } from '@tanstack/react-router';
import { AnchorLink } from '../../../components/AnchorLink';
import { ButtonLink } from '../../../components/ButtonLink';
import { useState, type JSX } from 'react';
import { useAdminHunts, type AdminHuntSearchBody } from '../../../admin/api';
import { datesLabel } from '../../../admin/format';
import { AdminPageHeader, QueryView, OriginBadge } from '../../../admin/ui';
import { useSeasons } from '../../../api/queries';
import { can, useMe } from '../../../auth/session';
import { pagerControlProps } from '../../../components/results/pagerControlProps';

const route = getRouteApi('/signed-in/admin/hunts');
const PAGE_SIZE = 50;

/** Every hunt row, searchable by year, text and origin; each opens its edit page. */
export function HuntsPage(): JSX.Element {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const me = useMe();
  const seasons = useSeasons();
  const latest = seasons.data?.at(-1);
  const season = search.season ?? latest;
  const page = search.page ?? 1;

  const [text, setText] = useState(search.q ?? '');
  const applyText = useDebouncedCallback((q: string) => {
    void navigate({ search: (s) => ({ ...s, q: q.trim() || undefined, page: undefined }), replace: true });
  }, 350);

  const body: AdminHuntSearchBody = {
    ...(season === undefined ? {} : { season: String(season) }),
    ...(search.q ? { q: search.q } : {}),
    ...(search.origin ? { origin: search.origin } : {}),
    ...(search.pending ? { pending: true } : {}),
    sort: ['location_name', 'animal', 'weapon', 'start_date'],
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  };
  const hunts = useAdminHunts(body);

  return (
    <Stack gap="md">
      <AdminPageHeader
        title="Hunts"
        description="Edited rows are kept when a booklet is imported again."
        actions={
          can(me.data?.user, { hunt: ['create'] }) && (
            <ButtonLink to="/admin/hunts/new" leftSection={<IconPlus size={16} />}>
              Add a hunt
            </ButtonLink>
          )
        }
      />

      <Group gap="sm" align="flex-end" wrap="wrap">
        <Select
          label="Hunt year"
          w={150}
          data={[...(seasons.data ?? [])]
            .reverse()
            .map((y) => ({ value: String(y), label: `${String(y)}–${String(y + 1)}` }))}
          value={season === undefined ? null : String(season)}
          onChange={(v) =>
            void navigate({ search: (s) => ({ ...s, season: v ? Number(v) : undefined, page: undefined }) })
          }
          allowDeselect={false}
        />
        <TextInput
          label="Find"
          placeholder="Place, notes or booklet text"
          leftSection={<IconSearch size={16} />}
          w={{ base: '100%', sm: 300 }}
          value={text}
          onChange={(e) => {
            setText(e.currentTarget.value);
            applyText(e.currentTarget.value);
          }}
        />
        <SegmentedControl
          aria-label="Origin"
          data={[
            { value: 'all', label: 'All' },
            { value: 'import', label: 'Booklet' },
            { value: 'manual', label: 'Staff edits' },
            { value: 'hog-rule', label: 'Hog rule' },
            { value: 'corps-rule', label: 'Corps rule' },
          ]}
          value={search.origin ?? 'all'}
          onChange={(v) =>
            void navigate({
              search: (s) => ({
                ...s,
                origin: v === 'import' || v === 'manual' || v === 'hog-rule' || v === 'corps-rule' ? v : undefined,
                page: undefined,
              }),
            })
          }
        />
        <Checkbox
          label="Newer booklet data waiting"
          checked={search.pending === true}
          onChange={(e) => {
            const pending = e.currentTarget.checked || undefined;
            void navigate({ search: (s) => ({ ...s, pending, page: undefined }) });
          }}
          mb={6}
        />
      </Group>

      <QueryView query={hunts}>
        {(data) => (
          <Stack gap="sm">
            <Text size="sm" c="dimmed">
              {data.total.toLocaleString()} hunts
            </Text>
            <Table.ScrollContainer type="native" tabIndex={0} minWidth={760}>
              <Table striped highlightOnHover verticalSpacing="xs">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Location</Table.Th>
                    <Table.Th>Animal</Table.Th>
                    <Table.Th>Weapon</Table.Th>
                    <Table.Th>Dates</Table.Th>
                    <Table.Th>Page</Table.Th>
                    <Table.Th>Origin</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {data.hunts.map((h) => (
                    <Table.Tr key={h.id}>
                      <Table.Td>
                        <AnchorLink to="/admin/hunts/$huntId" params={{ huntId: String(h.id) }} fw={500}>
                          {h.location_name}
                        </AnchorLink>
                        <Badge variant="outline" size="xs" ml={6}>
                          {h.location_type}
                        </Badge>
                      </Table.Td>
                      <Table.Td>{h.animal}</Table.Td>
                      <Table.Td>{h.weapon_type}</Table.Td>
                      <Table.Td>{datesLabel(h.start_date, h.end_date)}</Table.Td>
                      <Table.Td>{h.source_page}</Table.Td>
                      <Table.Td>
                        <Group gap={6} wrap="nowrap">
                          <OriginBadge origin={h.origin} />
                          {h.has_pending_import && (
                            <Badge variant="light" color="blue" size="sm">
                              Newer booklet data
                            </Badge>
                          )}
                        </Group>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
            {data.total > PAGE_SIZE && (
              <Pagination
                total={Math.ceil(data.total / PAGE_SIZE)}
                value={page}
                onChange={(p) => void navigate({ search: (s) => ({ ...s, page: p === 1 ? undefined : p }) })}
                getControlProps={pagerControlProps}
              />
            )}
          </Stack>
        )}
      </QueryView>
    </Stack>
  );
}
