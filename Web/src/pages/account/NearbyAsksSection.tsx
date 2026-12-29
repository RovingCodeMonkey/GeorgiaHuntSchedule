import { Button, Group, Loader, Stack, Switch } from '@mantine/core';
import { useState, type JSX, type SyntheticEvent } from 'react';
import { useFriendProfile, useSaveFriendProfile, type FriendProfile } from '../../friends/useFriends';
import { ErrorText, Section } from './shared';

/** Whether hunters nearby, who aren't friends, may be asked about the user when overdue, and may ask the user. */
export function NearbyAsksSection(): JSX.Element {
  const profile = useFriendProfile();
  return (
    <Section
      title="Asking nearby groups"
      description="When someone on a trip is 3 hours overdue, other hunters near them can be asked if they saw them. Only people who turned this on are asked, or asked about."
    >
      {profile.data ? (
        <NearbyAsksForm
          key={`${String(profile.data.allow_nearby_asks)} ${String(profile.data.receive_nearby_asks)}`}
          profile={profile.data}
        />
      ) : profile.error ? (
        <ErrorText message="Could not load these settings. Reload the page to try again." />
      ) : (
        <Loader size="sm" />
      )}
    </Section>
  );
}

function NearbyAsksForm({ profile }: { readonly profile: FriendProfile }): JSX.Element {
  const save = useSaveFriendProfile(profile, 'Nearby settings saved');
  const [allow, setAllow] = useState(profile.allow_nearby_asks);
  const [receive, setReceive] = useState(profile.receive_nearby_asks);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(await save({ allow_nearby_asks: allow, receive_nearby_asks: receive }));
    setBusy(false);
  };

  return (
    <form onSubmit={(e) => void submit(e)}>
      <Stack gap="sm">
        <ErrorText message={error} />
        <Switch
          label="Let others ask nearby groups if I’m overdue"
          description="Off by default. Requires at least 2 confirmed members on the trip, a saved check-in location from your phone, and only shares your first name, general area, and short vehicle description."
          checked={allow}
          onChange={(e) => {
            setAllow(e.currentTarget.checked);
          }}
        />
        <Switch
          label="Let nearby groups ask me if someone is overdue"
          description="Off by default. At most 3 requests a day when another opted-in group is hunting the same public land or within 10 miles of your pin."
          checked={receive}
          onChange={(e) => {
            setReceive(e.currentTarget.checked);
          }}
        />
        <Group>
          <Button type="submit" variant="default" loading={busy}>
            Save nearby settings
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
