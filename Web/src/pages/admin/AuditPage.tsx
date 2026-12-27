import '@mantine/core/styles/Code.layer.css';
import { Button, Code, Group, Modal, Pagination, Select, SimpleGrid, Stack, Table, Text, Title } from '@mantine/core';
import { getRouteApi } from '@tanstack/react-router';
import { useState, type JSX } from 'react';
import { useAudit, type AuditPage as AuditPageData } from '../../admin/api';
import { whenLabel } from '../../admin/format';
import { AdminPageHeader, QueryView } from '../../admin/ui';
import { AnchorLink } from '../../components/AnchorLink';
import { pagerControlProps } from '../../components/results/pagerControlProps';

const route = getRouteApi('/signed-in/admin/audit');
const PAGE_SIZE = 50;

const ENTITIES = [
  { value: 'hunt', label: 'Hunts' },
  { value: 'publicLand', label: 'Public lands' },
  { value: 'animal', label: 'Animals' },
  { value: 'weapon', label: 'Weapons' },
  { value: 'county', label: 'Counties' },
  { value: 'zone', label: 'Zones' },
  { value: 'report', label: 'Reported messages' },
  { value: 'user', label: 'Users and sign-ins' },
];

type Entry = AuditPageData['entries'][number];

/**
 * Who changed what, newest first. Nobody can edit or remove an entry here. The API does two things by itself: a deleted
 * account's name and email address leave it, and plain users' sign-ins go after 12 months.
 */
export function AuditPage(): JSX.Element {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const page = search.page ?? 1;
  const audit = useAudit({
    ...(search.entity ? { entity: search.entity } : {}),
    ...(search.entity_id ? { entity_id: search.entity_id } : {}),
    limit: String(PAGE_SIZE),
    offset: String((page - 1) * PAGE_SIZE),
  });
  const [open, setOpen] = useState<Entry | null>(null);

  return (
    <Stack gap="md">
      <AdminPageHeader title="Change history" description="Every staff change and account event, newest first." />
      <Group gap="sm" align="flex-end">
        <Select
          label="Show"
          placeholder="Everything"
          clearable
          w={220}
          data={ENTITIES}
          value={search.entity ?? null}
          onChange={(v) => void navigate({ search: { entity: v ?? undefined } })}
        />
        {search.entity_id && (
          <Button variant="subtle" onClick={() => void navigate({ search: { entity: search.entity } })}>
            Show all {search.entity ?? 'entries'} (not only #{search.entity_id})
          </Button>
        )}
      </Group>
      <QueryView query={audit}>
        {(data) => (
          <Stack gap="sm">
            <Table.ScrollContainer type="native" tabIndex={0} minWidth={720}>
              <Table striped verticalSpacing="xs">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>When</Table.Th>
                    <Table.Th>Who</Table.Th>
                    <Table.Th>What</Table.Th>
                    <Table.Th>Item</Table.Th>
                    <Table.Th aria-label="Details" />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {data.entries.map((e) => (
                    <Table.Tr key={e.id}>
                      <Table.Td>{whenLabel(e.at)}</Table.Td>
                      <Table.Td>{e.actorLabel ?? 'System'}</Table.Td>
                      <Table.Td>
                        <Code>{e.action}</Code>
                      </Table.Td>
                      <Table.Td>
                        <ItemLink entry={e} />
                      </Table.Td>
                      <Table.Td ta="right">
                        {(e.before !== null || e.after !== null) && (
                          <Button
                            size="compact-sm"
                            variant="subtle"
                            onClick={() => {
                              setOpen(e);
                            }}
                          >
                            Details
                          </Button>
                        )}
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
            {data.entries.length === 0 && (
              <Text size="sm" c="dimmed">
                Nothing recorded yet.
              </Text>
            )}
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
      <Modal
        opened={open !== null}
        onClose={() => {
          setOpen(null);
        }}
        title={open ? `${open.action} · ${whenLabel(open.at)}` : ''}
        size="xl"
      >
        {open && (
          <SimpleGrid cols={{ base: 1, md: 2 }}>
            <Stack gap={4}>
              <Title order={3} size="h6">
                Before
              </Title>
              <Code block>{JSON.stringify(open.before, null, 2)}</Code>
            </Stack>
            <Stack gap={4}>
              <Title order={3} size="h6">
                After
              </Title>
              <Code block>{JSON.stringify(open.after, null, 2)}</Code>
            </Stack>
          </SimpleGrid>
        )}
      </Modal>
    </Stack>
  );
}

function ItemLink({ entry }: { readonly entry: Entry }): JSX.Element {
  const id = entry.entityId;
  if (id === null) return <Text size="sm">{entry.entity}</Text>;
  if (entry.entity === 'hunt' && !entry.action.endsWith('.delete')) {
    return (
      <AnchorLink to="/admin/hunts/$huntId" params={{ huntId: id }} size="sm">
        Hunt #{id}
      </AnchorLink>
    );
  }
  if (entry.entity === 'publicLand' && !entry.action.endsWith('.delete')) {
    return (
      <AnchorLink to="/admin/public-lands/$landId" params={{ landId: id }} size="sm">
        Public land #{id}
      </AnchorLink>
    );
  }
  return (
    <Text size="sm">
      {entry.entity} #{id}
    </Text>
  );
}
