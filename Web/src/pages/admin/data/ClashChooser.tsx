import '@mantine/core/styles/RadioCard.layer.css';
import '@mantine/core/styles/RadioIndicator.layer.css';
import '@mantine/core/styles/Radio.layer.css';
import { Alert, Button, Group, Paper, Radio, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import type { JSX } from 'react';
import {
  answerAll,
  answerOf,
  baseLabel,
  clashHeading,
  valueLabel,
  type AntlerClash,
  type ClashChoices,
} from '../../../admin/antlers';
import type { ClashAnswerInput } from '@ga-hunts/api/antlers';
import { whenLabel } from '../../../admin/format';

/**
 * A trophy list's clashes with scores staff set: staff's score and the new list's side by side. Each
 * answer is saved as it is made, so another admin can finish; the load can't be applied before all are.
 */
export function ClashChooser({
  clashes,
  choices,
  sending,
  open,
  staged,
  editable,
  onChoose,
}: {
  readonly clashes: readonly AntlerClash[];
  readonly choices: ClashChoices;
  /** Answers not saved yet, by land id; they show at once. */
  readonly sending: Readonly<Record<string, ClashAnswerInput>>;
  /** How many still need an answer. */
  readonly open: number;
  /** False once the load is applied or discarded: the answers are a record. */
  readonly staged: boolean;
  readonly editable: boolean;
  readonly onChoose: (answers: Readonly<Record<string, ClashAnswerInput>>) => void;
}): JSX.Element {
  return (
    <Stack gap="sm">
      {staged && open > 0 && (
        <Alert color="orange" icon={<IconAlertTriangle size={18} />} title={clashHeading(open)}>
          The new list disagrees with what staff corrected. Choose which score to use for each area; nothing is applied
          until all are chosen.
        </Alert>
      )}
      <Group justify="space-between" wrap="wrap" gap="xs">
        <Title order={2} size="h4">
          {staged ? 'Choose a score' : 'Scores chosen'} ({clashes.length})
        </Title>
        {editable && (
          <Group gap="xs">
            <Button
              size="xs"
              variant="default"
              onClick={() => {
                onChoose(answerAll(clashes, 'staff'));
              }}
            >
              Keep all staff scores
            </Button>
            <Button
              size="xs"
              variant="default"
              onClick={() => {
                onChoose(answerAll(clashes, 'list'));
              }}
            >
              Use all new scores
            </Button>
          </Group>
        )}
      </Group>
      {clashes.map((clash) => {
        const key = String(clash.landId);
        return (
          <Paper key={key} withBorder radius="md" p="md">
            <Radio.Group
              label={clash.landName}
              description={baseLabel(clash)}
              value={sending[key]?.choice ?? answerOf(clash, choices)}
              onChange={(value) => {
                onChoose(answerAll([clash], value === 'staff' ? 'staff' : 'list'));
              }}
            >
              <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm" mt="xs">
                <Radio
                  value="staff"
                  disabled={!editable}
                  label={
                    <>
                      Keep staff’s:{' '}
                      <Text span inherit fw={600}>
                        {valueLabel(clash.staff)}
                      </Text>
                    </>
                  }
                  description={`${clash.staff.reason} (${[clash.staff.updatedBy, whenLabel(clash.staff.updatedAt)]
                    .filter((v) => v !== null)
                    .join(', ')})`}
                />
                <Radio
                  value="list"
                  disabled={!editable}
                  label={
                    <>
                      Use the new list’s:{' '}
                      <Text span inherit fw={600}>
                        {clash.listed ? valueLabel(clash.listed) : 'no score'}
                      </Text>
                    </>
                  }
                  description={
                    clash.listed
                      ? 'Staff’s score is dropped; it stays in Change history'
                      : 'The new list leaves this area out, so the site uses its parent area’s score or an estimate. Staff’s score stays in Change history'
                  }
                />
              </SimpleGrid>
            </Radio.Group>
          </Paper>
        );
      })}
    </Stack>
  );
}
