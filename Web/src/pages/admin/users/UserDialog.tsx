import { Button, Group, List, Modal, Select, Stack, Text, TextInput } from '@mantine/core';
import type { RoleName } from '@ga-hunts/api/permissions';
import { useState, type JSX, type ReactNode } from 'react';
import { adminWrites, useUserSessions } from '../../../admin/api';
import { saved, whenLabel } from '../../../admin/format';
import { ErrorAlert, QueryView } from '../../../admin/ui';
import { samePageUser } from '../../../api/pageUser';
import { can, useMe } from '../../../auth/session';
import { roleLabel, ROLE_OPTIONS, type Dialog, type DialogType } from './labels';

const TITLES: Readonly<Record<DialogType, string>> = {
  role: 'Change role',
  disable: 'Disable account',
  sessions: 'Signed-in devices',
  delete: 'Delete account',
};

/** The per-user dialogs. Keyed by user and type, so each opens fresh. */
export function UserDialog({
  dialog,
  onClose,
  onDone,
}: {
  readonly dialog: Dialog;
  readonly onClose: () => void;
  readonly onDone: () => Promise<void>;
}): JSX.Element {
  const [role, setRole] = useState<string | null>(dialog?.user.role?.split(',')[0] ?? null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const sessions = useUserSessions(dialog?.type === 'sessions' ? dialog.user.id : null);
  const me = useMe().data?.user;

  if (!dialog) return <Modal opened={false} onClose={onClose} />;
  const { user } = dialog;

  const act = async (work: () => Promise<unknown>, message: string): Promise<void> => {
    setBusy(true);
    setError(null);
    const stillTheirs = samePageUser();
    try {
      await work();
      await onDone();
      if (stillTheirs()) saved(message);
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  let body: ReactNode;
  let action: { label: string; color?: string; disabled?: boolean; run: () => Promise<void> } | null = null;
  switch (dialog.type) {
    case 'role':
      body = (
        <Select label="Role" allowDeselect={false} data={ROLE_OPTIONS} value={role} onChange={setRole} data-autofocus />
      );
      action = {
        label: 'Save role',
        disabled: role === null,
        run: () =>
          act(() => adminWrites.setUserRole(user.id, role as RoleName), `${user.name} is now ${roleLabel(role)}`),
      };
      break;
    case 'disable':
      body = (
        <>
          <Text size="sm">
            {user.name} is signed out everywhere, taken off their trips, and can’t sign in until the account is enabled
            again.
          </Text>
          <TextInput
            label="Reason (optional)"
            description="Shown to other staff on this page"
            maxLength={200}
            value={reason}
            onChange={(e) => {
              setReason(e.currentTarget.value);
            }}
          />
        </>
      );
      action = {
        label: 'Disable',
        color: 'red',
        run: () => act(() => adminWrites.disableUser(user.id, reason.trim()), `Disabled ${user.name}`),
      };
      break;
    case 'sessions':
      body = (
        <QueryView query={sessions}>
          {(list) =>
            list.length === 0 ? (
              <Text size="sm" c="dimmed">
                Not signed in anywhere.
              </Text>
            ) : (
              <List size="sm" spacing="xs">
                {list.map((s) => (
                  <List.Item key={s.createdAt}>
                    <Text size="sm">{s.userAgent ?? 'Unknown device'}</Text>
                    <Text size="xs" c="dimmed">
                      Signed in {whenLabel(s.createdAt)}
                      {s.ipAddress ? ` from ${s.ipAddress}` : ''}
                    </Text>
                  </List.Item>
                ))}
              </List>
            )
          }
        </QueryView>
      );
      if (can(me, { session: ['revoke'] })) {
        action = {
          label: 'Sign out everywhere',
          color: 'red',
          disabled: (sessions.data?.length ?? 0) === 0,
          run: () => act(() => adminWrites.signOutUser(user.id), `Signed ${user.name} out everywhere`),
        };
      }
      break;
    case 'delete':
      body = (
        <Text size="sm">
          {user.name} ({user.email}) loses access for good. Their past changes stay in the change history.
        </Text>
      );
      action = {
        label: 'Delete account',
        color: 'red',
        run: () => act(() => adminWrites.deleteUser(user.id), `Deleted ${user.name}`),
      };
      break;
  }

  return (
    <Modal opened onClose={onClose} title={`${TITLES[dialog.type]}: ${user.name}`} centered>
      <Stack gap="md">
        {body}
        <ErrorAlert error={error} />
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={onClose} disabled={busy}>
            {action ? 'Cancel' : 'Close'}
          </Button>
          {action && (
            <Button color={action.color} loading={busy} disabled={action.disabled} onClick={() => void action.run()}>
              {action.label}
            </Button>
          )}
        </Group>
      </Stack>
    </Modal>
  );
}
