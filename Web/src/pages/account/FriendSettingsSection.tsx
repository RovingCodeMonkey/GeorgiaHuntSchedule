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
  allow_nearby_asks: z.boolean(),
  receive_nearby_asks: z.boolean(),
});
type Values = z.infer<typeof schema>;

/** Phone, who can find the user, whether friends see their marks, and friend emails. */
export function FriendSettingsSection(): JSX.Element {
  const profile = useFriendProfile();
  return (
    <Section
      title="Friends"
      description="Friends can find you by your exact email address, or by your phone number if you add one. They never see either."
    >
      {profile.data ? (
        <FriendSettingsForm key={JSON.stringify(profile.data)} profile={profile.data} />
      ) : profile.error ? (
        <ErrorText message="Could not load your friend settings. Reload the page to try again." />
      ) : (
        <Loader size="sm" />
      )}
    </Section>
  );
}

function FriendSettingsForm({ profile }: { readonly profile: FriendProfile }): JSX.Element {
  const save = useSaveFriendProfile();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useForm<Values>({
    mode: 'uncontrolled',
    initialValues: { ...profile, phone: phoneLabel(profile.phone) },
    validate: schemaResolver(schema, { sync: true }),
  });

  const submit = async (values: Values): Promise<void> => {
    setBusy(true);
    setError(await save({ ...values, phone: values.phone.trim() === '' ? null : values.phone.trim() }));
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
        <Switch
          label="Let others ask nearby groups if I’m overdue"
          description="Off by default. Requires at least 2 confirmed members on the trip, a saved check-in location from your phone, and only shares your first name, general area, and short vehicle description."
          key={form.key('allow_nearby_asks')}
          {...form.getInputProps('allow_nearby_asks', { type: 'checkbox' })}
        />
        <Switch
          label="Let nearby groups ask me if someone is overdue"
          description="Off by default. At most 3 requests a day when another opted-in group is hunting the same public land or within 10 miles of your pin."
          key={form.key('receive_nearby_asks')}
          {...form.getInputProps('receive_nearby_asks', { type: 'checkbox' })}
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
