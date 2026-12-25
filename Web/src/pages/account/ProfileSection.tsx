import { Button, Group, Stack, Text, TextInput } from '@mantine/core';
import { schemaResolver, useForm } from '@mantine/form';
import { useState, type JSX } from 'react';
import { z } from 'zod';
import { authClient } from '../../auth/client';
import { useRefreshMe, type MeUser } from '../../auth/session';
import { userNameSchema } from '../../auth/userName';
import { runAction } from './account-data';
import { ErrorText, Section } from './shared';

const nameSchema = z.object({ name: userNameSchema });
const emailSchema = z.object({ email: z.email('Enter an email address') });

export function ProfileSection({ user }: { readonly user: MeUser }): JSX.Element {
  const refreshMe = useRefreshMe();
  const [error, setError] = useState<string | null>(null);
  const [emailNotice, setEmailNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<'name' | 'email' | null>(null);

  const nameForm = useForm({
    mode: 'uncontrolled',
    initialValues: { name: user.name },
    validate: schemaResolver(nameSchema, { sync: true }),
  });
  const emailForm = useForm({
    mode: 'uncontrolled',
    initialValues: { email: '' },
    validate: schemaResolver(emailSchema, { sync: true }),
  });

  const saveName = async ({ name }: z.infer<typeof nameSchema>): Promise<void> => {
    setBusy('name');
    setError(await runAction(() => authClient.updateUser({ name: name.trim() }), 'Name saved'));
    await refreshMe();
    setBusy(null);
  };

  const changeEmail = async ({ email }: z.infer<typeof emailSchema>): Promise<void> => {
    setBusy('email');
    const message = await runAction(() => authClient.changeEmail({ newEmail: email, callbackURL: '/account' }));
    setError(message);
    if (!message) {
      setEmailNotice(`We’ve emailed ${user.email} to approve the change to ${email}.`);
      emailForm.reset();
    }
    setBusy(null);
  };

  return (
    <Section title="Profile">
      <ErrorText message={error} />
      <form onSubmit={nameForm.onSubmit((v) => void saveName(v))}>
        <Group align="flex-end" gap="sm">
          <TextInput
            label="Name"
            autoComplete="name"
            style={{ flex: 1, minWidth: 200 }}
            key={nameForm.key('name')}
            {...nameForm.getInputProps('name')}
          />
          <Button type="submit" variant="default" loading={busy === 'name'}>
            Save
          </Button>
        </Group>
      </form>
      <Stack gap={4}>
        <Text size="sm" fw={500}>
          Email
        </Text>
        <Text size="sm">{user.email}</Text>
      </Stack>
      <form onSubmit={emailForm.onSubmit((v) => void changeEmail(v))}>
        <Group align="flex-end" gap="sm">
          <TextInput
            label="Change email to"
            type="email"
            autoComplete="email"
            style={{ flex: 1, minWidth: 200 }}
            key={emailForm.key('email')}
            {...emailForm.getInputProps('email')}
          />
          <Button type="submit" variant="default" loading={busy === 'email'}>
            Change
          </Button>
        </Group>
      </form>
      {emailNotice && (
        <Text size="sm" c="green">
          {emailNotice}
        </Text>
      )}
    </Section>
  );
}
