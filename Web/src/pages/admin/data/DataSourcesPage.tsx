import { Badge, Group, Stack, Table, Text, Title } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import type { JSX } from 'react';
import { adminWrites, useAliases, useDataSources } from '../../../admin/api';
import { originLabel, seasonsHeld } from '../../../admin/data';
import { SourceBadgeView } from './SourceBadgeView';
import { saved, whenLabel } from '../../../admin/format';
import { AdminPageHeader, ConfirmButton, QueryView } from '../../../admin/ui';
import { samePageUser } from '../../../api/pageUser';
import { can, useMe } from '../../../auth/session';
import { AnchorLink } from '../../../components/AnchorLink';

/** Every published source the app loads, how current it is, and the staff-kept place spellings. */
export function DataSourcesPage(): JSX.Element {
  const sources = useDataSources();
  return (
    <Stack gap="lg">
      <AdminPageHeader
        title="Data sources"
        description="Published figures the site loads. Every load is previewed before it is applied, and any earlier load can be restored."
      />
      <QueryView query={sources}>
        {(list) => (
          <Table.ScrollContainer type="native" tabIndex={0} minWidth={860}>
            <Table striped verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Source</Table.Th>
                  <Table.Th>Seasons held</Table.Th>
                  <Table.Th>Last applied</Table.Th>
                  <Table.Th>Last checked</Table.Th>
                  <Table.Th>State</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {list.map((source) => (
                  <Table.Tr key={source.key}>
                    <Table.Td>
                      <AnchorLink to="/admin/data/$key" params={{ key: source.key }} fw={500}>
                        {source.name}
                      </AnchorLink>
                      <Text size="xs" c="dimmed">
                        {source.publisher}. {source.description}
                      </Text>
                    </Table.Td>
                    <Table.Td>{seasonsHeld(source.seasons, source.seasonUnit)}</Table.Td>
                    <Table.Td>
                      {source.lastApplied ? (
                        <>
                          <Text size="sm">{whenLabel(source.lastApplied.appliedAt)}</Text>
                          <Text size="xs" c="dimmed">
                            {originLabel(source.lastApplied)}
                          </Text>
                        </>
                      ) : (
                        <Text size="sm" c="dimmed">
                          Never
                        </Text>
                      )}
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm" c={source.lastChecked ? undefined : 'dimmed'}>
                        {source.lastChecked ? whenLabel(source.lastChecked) : 'Never'}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <SourceBadgeView badge={source.badge} />
                    </Table.Td>
                  </Table.Tr>
                ))}
                <Table.Tr>
                  <Table.Td>
                    <AnchorLink to="/admin/imports" fw={500}>
                      Hunting regulations booklet
                    </AnchorLink>
                    <Text size="xs" c="dimmed">
                      Georgia DNR. The seasons themselves, imported on their own page.
                    </Text>
                  </Table.Td>
                  <Table.Td colSpan={4}>
                    <Text size="sm" c="dimmed">
                      See Booklet imports
                    </Text>
                  </Table.Td>
                </Table.Tr>
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )}
      </QueryView>
      <AliasesSection />
    </Stack>
  );
}

/** Staff-kept spellings: added from a preview's "Not matched" list, removed here. */
function AliasesSection(): JSX.Element {
  const user = useMe().data?.user;
  const aliases = useAliases();
  const queryClient = useQueryClient();
  const canEdit = can(user, { data: ['apply'] });
  return (
    <Stack gap="xs">
      <Title order={2} size="h4">
        Place spellings
      </Title>
      <Text size="sm" c="dimmed">
        How a source names one of our places. Add one from a load’s “Not matched” list; it applies to the next preview.
      </Text>
      <QueryView query={aliases}>
        {(list) =>
          list.length === 0 ? (
            <Text size="sm" c="dimmed">
              None yet.
            </Text>
          ) : (
            <Table.ScrollContainer type="native" tabIndex={0} minWidth={560}>
              <Table verticalSpacing="xs">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>The source says</Table.Th>
                    <Table.Th>Our place</Table.Th>
                    {canEdit && <Table.Th />}
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {list.map((alias) => (
                    <Table.Tr key={alias.id}>
                      <Table.Td>{alias.sourceName}</Table.Td>
                      <Table.Td>
                        {alias.ignore ? (
                          <Badge variant="light" color="gray">
                            Not one of ours
                          </Badge>
                        ) : (
                          (alias.publicLandName ?? alias.locationName)
                        )}
                      </Table.Td>
                      {canEdit && (
                        <Table.Td>
                          <Group justify="flex-end">
                            <ConfirmButton
                              size="xs"
                              label="Remove"
                              title="Remove this spelling?"
                              message={`Previews will stop matching “${alias.sourceName}” this way.`}
                              confirmLabel="Remove"
                              onConfirm={async () => {
                                const stillTheirs = samePageUser();
                                await adminWrites.deleteAlias(alias.id, alias.version);
                                await queryClient.invalidateQueries({ queryKey: ['admin', 'data'] });
                                if (stillTheirs()) saved('Spelling removed');
                              }}
                            />
                          </Group>
                        </Table.Td>
                      )}
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          )
        }
      </QueryView>
    </Stack>
  );
}
