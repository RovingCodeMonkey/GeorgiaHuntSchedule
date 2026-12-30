import { Button, Group, Modal, Select, Stack, Text, TextInput } from '@mantine/core';
import { schemaResolver, useForm } from '@mantine/form';
import { ROLE_NAMES, type RoleName } from '@ga-hunts/api/permissions';
import { useState, type JSX } from 'react';
import { z } from 'zod';
import { adminWrites } from '../../../admin/api';
import { saved } from '../../../admin/format';
import { ErrorAlert } from '../../../admin/ui';
import { samePageUser } from '../../../api/pageUser';
import { ROLE_OPTIONS } from './labels';

const inviteSchema = z.object({
  email: z.email('Enter an email address'),
  name: z.string().trim().min(1, 'Enter their name').max(100),
  role: z.enum(ROLE_NAMES as [RoleName, ...RoleName[]]),
});

/** Invites someone by email (the link itself is never shown here). */
export function InviteDialog({
  opened,
  onClose,
  onDone,
}: {
  readonly opened: boolean;
  readonly onClose: () => void;
  readonly onDone: () => Promise<void>;
}): JSX.Element {
  const form = useForm({
    initialValues: { email: '', name: '', role: 'admin' as RoleName },
    validate: schemaResolver(inviteSchema, { sync: true }),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const close = (): void => {
    form.reset();
    setError(null);
    onClose();
  };
  const submit = form.onSubmit(async (values) => {
    setBusy(true);
    setError(null);
    const stillTheirs = samePageUser();
    try {
      await adminWrites.inviteUser({ email: values.email.trim(), name: values.name.trim(), role: values.role });
      await onDone();
      if (stillTheirs()) saved(`Invitation sent to ${values.email.trim()}`);
      close();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  });

  return (
    <Modal opened={opened} onClose={close} title="Invite someone" centered>
      <form onSubmit={submit}>
        <Stack gap="md">
          <TextInput label="Email" type="email" required data-autofocus {...form.getInputProps('email')} />
          <TextInput label="Name" required {...form.getInputProps('name')} />
          <Select label="Role" required allowDeselect={false} data={ROLE_OPTIONS} {...form.getInputProps('role')} />
          <Text size="sm" c="dimmed">
            They get an email with a single-use link (valid for 72 hours) to choose a password or continue with Google
            or Microsoft.
          </Text>
          <ErrorAlert error={error} />
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={close} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Send invitation
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
