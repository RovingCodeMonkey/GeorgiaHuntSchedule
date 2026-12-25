import { Button, List, Stack, Text } from '@mantine/core';
import type { JSX } from 'react';
import { TripSheet } from '../components/trips/TripSheet';
import { useTouch } from '../trips/useTouch';

/** On an iPhone or iPad only a site on the Home Screen may show notifications: how to put it there. */
export function HomeScreenSheet({ onClose }: { readonly onClose: () => void }): JSX.Element {
  const { touch } = useTouch();
  return (
    <TripSheet
      title="One more step on an iPhone"
      onClose={onClose}
      size="sm"
      footer={
        <Button onClick={onClose} style={touch}>
          Got it
        </Button>
      }
    >
      <Stack gap="sm">
        <Text size="sm">iPhones and iPads only allow notifications from sites on your Home Screen.</Text>
        <List type="ordered" size="sm" spacing="xs">
          <List.Item>
            Tap <b>Share</b> in the browser’s toolbar.
          </List.Item>
          <List.Item>
            Choose <b>Add to Home Screen</b>, then <b>Add</b>.
          </List.Item>
          <List.Item>
            Open <b>GA Hunts</b> from your Home Screen, sign in there, come back to this page, and tap <b>Turn on</b>.
          </List.Item>
        </List>
        <Text size="sm">Not worth it? You’ll still get an email when someone on the trip is overdue.</Text>
      </Stack>
    </TripSheet>
  );
}
