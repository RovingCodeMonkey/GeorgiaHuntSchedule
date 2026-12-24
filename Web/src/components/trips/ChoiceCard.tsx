import '@mantine/core/styles/Radio.layer.css';
import '@mantine/core/styles/RadioCard.layer.css';
import '@mantine/core/styles/RadioIndicator.layer.css';
import { Group, Radio, Stack, Text } from '@mantine/core';
import { IconCheck } from '@tabler/icons-react';
import type { JSX, ReactNode } from 'react';
import classes from './ChoiceCard.module.css';

/** One choice of a `Radio.Group` as a card: a picture, its name, and a word about it. The one picked is ticked. */
export function ChoiceCard({
  value,
  icon,
  name,
  about,
}: {
  readonly value: string;
  readonly icon: ReactNode;
  readonly name: string;
  readonly about?: string | null;
}): JSX.Element {
  return (
    <Radio.Card value={value} radius="md" className={classes.card} aria-label={about ? `${name}. ${about}` : name}>
      <Group wrap="nowrap" gap="sm" px="sm" py={6} mih={48}>
        <span className={classes.icon} aria-hidden>
          {icon}
        </span>
        <Stack gap={0} style={{ minWidth: 0, flex: 1 }}>
          <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>
            {name}
          </Text>
          {about && (
            <Text size="xs" c="dimmed">
              {about}
            </Text>
          )}
        </Stack>
        <IconCheck size={18} className={classes.check} aria-hidden />
      </Group>
    </Radio.Card>
  );
}
