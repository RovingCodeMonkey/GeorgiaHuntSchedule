import { Button, Group, Loader, Stack, Switch, TextInput } from '@mantine/core';
import { schemaResolver, useForm } from '@mantine/form';
import { useState, type JSX } from 'react';
import { z } from 'zod';
import { phoneLabel } from '../../friends/people';
import { useFriendProfile, useSaveFriendProfile, type FriendProfile } from '../../friends/useFriends';
import { ErrorText, Section } from './shared';

/** A 10-digit US number in any common spelling (the server keeps it as +1…), or blank for none. */
const phoneSchema = z
  .string()
  .trim()
  .refine((v) => v === '' || /^\+?1?[\s().-]*(\d[\s().-]*){10}$/.test(v), 'Enter a 10-digit US phone number');
const schema = z.object({
  phone: phoneSchema,
  findable_by_name: z.boolean(),
  share_marks: z.boolean(),
  email_notices: z.boolean(),
});
type Values = z.infer<typeof schema>;

/** Phone, who can find the user, whether friends see their marks, and friend emails. */
export function FriendSettingsSection(): JSX.Element {
  const profile = useFriendProfile();
  // Only what this card holds: saving "Asking nearby groups" must not throw away what is typed here.
  const own = profile.data && friendValues(profile.data);
  return (
    <Section
      title="Friends"
      description="Friends can find you by your exact email address, or by your phone number if you add one. They never see either."
    >
      {profile.data ? (
        <FriendSettingsForm key={JSON.stringify(own)} profile={profile.data} />
      ) : profile.error ? (
        <ErrorText message="Could not load your friend settings. Reload the page to try again." />
      ) : (
        <Loader size="sm" />
      )}
    </Section>
  );
}

function friendValues(profile: FriendProfile): Values {
  return {
    phone: phoneLabel(profile.phone),
    findable_by_name: profile.findable_by_name,
    share_marks: profile.share_marks,
    email_notices: profile.email_notices,
  };
}

function FriendSettingsForm({ profile }: { readonly profile: FriendProfile }): JSX.Element {
  const save = useSaveFriendProfile(profile);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useForm<Values>({
    mode: 'uncontrolled',
    initialValues: friendValues(profile),
    validate: schemaResolver(schema, { sync: true }),
  });

  const submit = async (values: Values): Promise<void> => {
    setBusy(true);
    const typed = values.phone.trim();
    const phone = typed === phoneLabel(profile.phone) ? profile.phone : typed === '' ? null : typed;
    setError(await save({ ...values, phone }));
    setBusy(false);
  };

  return (
    <form onSubmit={form.onSubmit((v) => void submit(v))}>
      <Stack gap="sm">
        <ErrorText message={error} />
        <TextInput
          label="Phone number (optional)"
          description="US numbers only. It isn’t checked, so anyone who knows it can find you."
          type="tel"
          autoComplete="tel-national"
          maw={280}
          key={form.key('phone')}
          {...form.getInputProps('phone')}
        />
        <Switch
          label="Let people find me by name"
          key={form.key('findable_by_name')}
          {...form.getInputProps('findable_by_name', { type: 'checkbox' })}
        />
        <Switch
          label="Share my Interested and Going marks with friends"
          key={form.key('share_marks')}
          {...form.getInputProps('share_marks', { type: 'checkbox' })}
        />
        <Switch
          label="Email me about friend requests, invitations and trips"
          description="Emails about someone overdue on a trip with you always come."
          key={form.key('email_notices')}
          {...form.getInputProps('email_notices', { type: 'checkbox' })}
        />
        <Group>
          <Button type="submit" variant="default" loading={busy}>
            Save friend settings
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
