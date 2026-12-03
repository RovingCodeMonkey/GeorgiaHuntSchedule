import { ActionIcon, Menu } from '@mantine/core';
import {
  IconCircleCheck,
  IconDeviceLaptop,
  IconDots,
  IconLock,
  IconLockOpen,
  IconMailForward,
  IconTrash,
  IconUserShield,
} from '@tabler/icons-react';
import type { JSX } from 'react';
import { adminWrites, type ManagedUser } from '../../../admin/api';
import { can, type MeUser } from '../../../auth/session';
import type { DialogType } from './labels';

/**
 * The ⋮ menu on another user's row. Items show only with the permission they need (the API
 * checks again). Quick actions run at once; the rest open a dialog.
 */
export function UserActionsMenu({
  user,
  me,
  run,
  open,
}: {
  readonly user: ManagedUser;
  readonly me: MeUser | null | undefined;
  /** Runs a write, then refreshes and shows the message. */
  readonly run: (work: () => Promise<unknown>, message: string) => Promise<void>;
  readonly open: (type: DialogType) => void;
}): JSX.Element {
  const u = user;
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <ActionIcon variant="subtle" aria-label={`Actions for ${u.name}`}>
          <IconDots size={16} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        {u.status === 'pending' && can(me, { user: ['ban'] }) && (
          <Menu.Item
            leftSection={<IconCircleCheck size={14} />}
            onClick={() => void run(() => adminWrites.enableUser(u.id), `Approved ${u.name}`)}
          >
            Approve
          </Menu.Item>
        )}
        {u.status === 'invited' && can(me, { user: ['create'] }) && (
          <Menu.Item
            leftSection={<IconMailForward size={14} />}
            onClick={() => void run(() => adminWrites.resendInvite(u.id), `Sent a new invitation to ${u.email}`)}
          >
            Send a new invitation
          </Menu.Item>
        )}
        {can(me, { user: ['set-role'] }) && (
          <Menu.Item
            leftSection={<IconUserShield size={14} />}
            onClick={() => {
              open('role');
            }}
          >
            Change role…
          </Menu.Item>
        )}
        {can(me, { session: ['list'] }) && (
          <Menu.Item
            leftSection={<IconDeviceLaptop size={14} />}
            onClick={() => {
              open('sessions');
            }}
          >
            Signed-in devices…
          </Menu.Item>
        )}
        {can(me, { user: ['ban'] }) &&
          (u.status === 'disabled' ? (
            <Menu.Item
              leftSection={<IconLockOpen size={14} />}
              onClick={() => void run(() => adminWrites.enableUser(u.id), `Enabled ${u.name}`)}
            >
              Enable
            </Menu.Item>
          ) : (
            u.status !== 'pending' && (
              <Menu.Item
                leftSection={<IconLock size={14} />}
                onClick={() => {
                  open('disable');
                }}
              >
                Disable…
              </Menu.Item>
            )
          ))}
        {can(me, { user: ['delete'] }) && (
          <Menu.Item
            color="red"
            leftSection={<IconTrash size={14} />}
            onClick={() => {
              open('delete');
            }}
          >
            Delete…
          </Menu.Item>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}
