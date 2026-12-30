import { Badge, Button, Stack, Table, Text, TextInput } from '@mantine/core';
import { IconUserPlus } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type JSX } from 'react';
import { useUsers } from '../../admin/api';
import { saved, whenLabel } from '../../admin/format';
import { AdminPageHeader, ErrorAlert, QueryView } from '../../admin/ui';
import { samePageUser } from '../../api/pageUser';
import { can, useMe } from '../../auth/session';
import { AnchorLink } from '../../components/AnchorLink';
import { InviteDialog } from './users/InviteDialog';
import { methodLabels, roleLabel, STATUS, type Dialog } from './users/labels';
import { UserActionsMenu } from './users/UserActionsMenu';
import { UserDialog } from './users/UserDialog';

/** Staff accounts: invite, roles, disable or approve, signed-in devices, delete. */
export function UsersPage(): JSX.Element {
  const me = useMe().data?.user;
  const users = useUsers();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState('');
  const [inviting, setInviting] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [error, setError] = useState<unknown>(null);

  const refresh = (): Promise<void> => queryClient.invalidateQueries({ queryKey: ['admin'] });
  const run = async (work: () => Promise<unknown>, message: string): Promise<void> => {
    setError(null);
    const stillTheirs = samePageUser();
    try {
      await work();
      await refresh();
      if (stillTheirs()) saved(message);
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Stack gap="md">
      <AdminPageHeader
        title="Users"
        description="Accounts are by invitation. Staff must set up an authenticator app before the admin area opens."
        actions={
          can(me, { user: ['create', 'set-role'] }) && (
            <Button
              leftSection={<IconUserPlus size={16} />}
              onClick={() => {
                setInviting(true);
              }}
            >
              Invite
            </Button>
          )
        }
      />
      <TextInput
        label="Filter"
        placeholder="Name or email"
        value={filter}
        onChange={(e) => {
          setFilter(e.currentTarget.value);
        }}
        w={{ base: '100%', sm: 260 }}
      />
      <ErrorAlert error={error} />
      <QueryView query={users}>
        {({ users: list, total, limit }) => {
          const needle = filter.trim().toLowerCase();
          const shown = list.filter((u) => `${u.name} ${u.email}`.toLowerCase().includes(needle));
          return (
            <Table.ScrollContainer type="native" tabIndex={0} minWidth={760}>
              <Table striped verticalSpacing="xs">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Name</Table.Th>
                    <Table.Th>Role</Table.Th>
                    <Table.Th>Status</Table.Th>
                    <Table.Th>Signs in with</Table.Th>
                    <Table.Th>Added</Table.Th>
                    <Table.Th w={48} aria-label="Actions" />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {shown.map((u) => {
                    const self = u.id === me?.id;
                    return (
                      <Table.Tr key={u.id}>
                        <Table.Td>
                          <Text size="sm" fw={500}>
                            {u.name}{' '}
                            {self && (
                              <Badge size="xs" variant="outline">
                                You
                              </Badge>
                            )}
                          </Text>
                          <Text size="xs" c="dimmed">
                            {u.email}
                          </Text>
                        </Table.Td>
                        <Table.Td>{roleLabel(u.role)}</Table.Td>
                        <Table.Td>
                          <Badge variant="light" color={STATUS[u.status].color} size="sm">
                            {STATUS[u.status].label}
                          </Badge>
                          {u.disabledReason && (
                            <Text size="xs" c="dimmed">
                              {u.disabledReason}
                            </Text>
                          )}
                        </Table.Td>
                        <Table.Td>
                          <Text size="sm">{methodLabels(u.signInMethods)}</Text>
                          {u.status === 'active' && !u.mfaEnrolled && (
                            <Text size="xs" c="dimmed">
                              No authenticator app
                            </Text>
                          )}
                        </Table.Td>
                        <Table.Td>
                          <Text size="sm">{whenLabel(u.createdAt)}</Text>
                        </Table.Td>
                        <Table.Td>
                          {self ? (
                            <AnchorLink to="/account" size="sm">
                              Account
                            </AnchorLink>
                          ) : (
                            <UserActionsMenu
                              user={u}
                              me={me}
                              run={run}
                              open={(type) => {
                                setDialog({ type, user: u });
                              }}
                            />
                          )}
                        </Table.Td>
                      </Table.Tr>
                    );
                  })}
                </Table.Tbody>
              </Table>
              {shown.length === 0 && (
                <Text size="sm" c="dimmed" p="sm">
                  Nothing matches.
                </Text>
              )}
              {total > limit && (
                <Text size="sm" c="dimmed" p="sm">
                  Showing the newest {limit} of {total} accounts.
                </Text>
              )}
            </Table.ScrollContainer>
          );
        }}
      </QueryView>
      <InviteDialog
        opened={inviting}
        onClose={() => {
          setInviting(false);
        }}
        onDone={refresh}
      />
      <UserDialog
        key={dialog ? `${dialog.type}:${dialog.user.id}` : 'none'}
        dialog={dialog}
        onClose={() => {
          setDialog(null);
        }}
        onDone={refresh}
      />
    </Stack>
  );
}
