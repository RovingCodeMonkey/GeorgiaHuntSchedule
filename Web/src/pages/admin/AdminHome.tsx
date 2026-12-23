import { Alert, Badge, Group, Paper, SimpleGrid, Stack, Table, Text, Title } from '@mantine/core';
import { AnchorLink } from '../../components/AnchorLink';
import { IconAlertTriangle } from '@tabler/icons-react';
import type { JSX } from 'react';
import { clashHeading } from '../../admin/antlers';
import { useDataSources, useOverview } from '../../admin/api';
import { whenLabel } from '../../admin/format';
import { AdminPageHeader, QueryView } from '../../admin/ui';
import { can, useMe } from '../../auth/session';

/** Admin overview: what is in the database and what last changed it. */
export function AdminHome(): JSX.Element {
  const me = useMe();
  const overview = useOverview();
  const sources = useDataSources(can(me.data?.user, { data: ['read'] }));
  return (
    <Stack gap="lg">
      <AdminPageHeader title="Admin area" description={`Signed in as ${me.data?.user?.email ?? ''}`} />
      {(sources.data ?? []).map(
        ({ key, name, clash }) =>
          clash && (
            <Alert key={key} color="orange" icon={<IconAlertTriangle size={18} />} title={clashHeading(clash.open)}>
              <Text size="sm">
                A new list of {name} is waiting.{' '}
                <AnchorLink to="/admin/data/loads/$loadId" params={{ loadId: String(clash.loadId) }} size="sm">
                  Choose which scores to use
                </AnchorLink>
              </Text>
            </Alert>
          ),
      )}
      <QueryView query={overview}>
        {(data) => (
          <SimpleGrid cols={{ base: 1, md: 3 }} spacing="md">
            <Paper withBorder radius="md" p="md">
              <Title order={2} size="h4" mb="xs">
                Hunts by year
              </Title>
              <Table>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Year</Table.Th>
                    <Table.Th ta="right">Hunts</Table.Th>
                    <Table.Th ta="right">Staff edits</Table.Th>
                    <Table.Th ta="right">Newer booklet data</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {data.seasons.map((s) => (
                    <Table.Tr key={s.seasonStartYear}>
                      <Table.Td>
                        <AnchorLink to="/admin/hunts" search={{ season: s.seasonStartYear }}>
                          {s.seasonStartYear}–{s.seasonStartYear + 1}
                        </AnchorLink>
                      </Table.Td>
                      <Table.Td ta="right">{s.hunts.toLocaleString()}</Table.Td>
                      <Table.Td ta="right">
                        {s.manual > 0 ? (
                          <AnchorLink to="/admin/hunts" search={{ season: s.seasonStartYear, origin: 'manual' }}>
                            {s.manual}
                          </AnchorLink>
                        ) : (
                          0
                        )}
                      </Table.Td>
                      <Table.Td ta="right">
                        {s.pending > 0 ? (
                          <AnchorLink to="/admin/hunts" search={{ season: s.seasonStartYear, pending: true }} c="blue">
                            {s.pending}
                          </AnchorLink>
                        ) : (
                          0
                        )}
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Paper>

            <Paper withBorder radius="md" p="md">
              <Stack gap="xs">
                <Title order={2} size="h4">
                  Public lands
                </Title>
                <Text size="xl" fw={600}>
                  {data.publicLands.total.toLocaleString()}
                </Text>
                <Text size="sm" c={data.publicLands.withoutLocation > 0 ? 'orange' : 'dimmed'}>
                  {data.publicLands.withoutLocation} without a map location
                </Text>
                <AnchorLink to="/admin/public-lands" size="sm">
                  Manage public lands
                </AnchorLink>
              </Stack>
            </Paper>

            <Paper withBorder radius="md" p="md">
              <Stack gap="xs">
                <Title order={2} size="h4">
                  Latest import
                </Title>
                {data.latestImport ? (
                  <>
                    <Text fw={600}>{data.latestImport.sourceFile}</Text>
                    <Text size="sm" c="dimmed">
                      {whenLabel(data.latestImport.importedAt)}
                    </Text>
                    <Group gap="xs">
                      <Badge variant="light">{data.latestImport.rowsUpdated} updated</Badge>
                      <Badge variant="light">{data.latestImport.rowsInserted} added</Badge>
                      {data.latestImport.warningCount > 0 && (
                        <Badge variant="light" color="orange">
                          {data.latestImport.warningCount} warnings
                        </Badge>
                      )}
                    </Group>
                  </>
                ) : (
                  <Text size="sm" c="dimmed">
                    No imports yet.
                  </Text>
                )}
                <AnchorLink to="/admin/imports" size="sm">
                  Booklet imports
                </AnchorLink>
              </Stack>
            </Paper>
          </SimpleGrid>
        )}
      </QueryView>
    </Stack>
  );
}
