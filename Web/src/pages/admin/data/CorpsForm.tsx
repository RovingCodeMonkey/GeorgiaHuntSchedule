import '@mantine/core/styles/Accordion.layer.css';
import {
  Accordion,
  ActionIcon,
  Autocomplete,
  Button,
  Group,
  Paper,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { IconTrash } from '@tabler/icons-react';
import { useState, type JSX, type SubmitEvent } from 'react';
import { useLookups, usePublicLands, type DataSourceSummary } from '../../../admin/api';
import {
  blankHunt,
  blankProject,
  CORPS_FORMAT,
  corpsBody,
  isPermitNeed,
  linesOf,
  orNull,
  PERMIT_CHOICES,
  withHunt,
  withoutHunt,
  withoutProject,
  withProject,
  type CorpsLandsSeed,
  type CorpsProject,
} from '../../../admin/corps';
import { ErrorAlert } from '../../../admin/ui';
import { todayIso } from '../../../search/when';
import { useStage } from './useStage';

/**
 * The Corps of Engineers lakes: per project its land, permit, rules in brief, contact, and the hunts
 * its published rules allow (each an animal, the one weapon allowed or Georgia's, and the animal whose
 * seasons it follows). The site makes those hunts from Georgia's seasons once applied.
 */
export function CorpsForm({
  source,
  start,
}: {
  readonly source: DataSourceSummary;
  readonly start: CorpsLandsSeed | null;
}): JSX.Element {
  const { busy, error, stage } = useStage(source);
  const lands = usePublicLands();
  const animals = useLookups('animal');
  const weapons = useLookups('weapon');
  const [list, setList] = useState<CorpsLandsSeed>(() => start ?? { format: CORPS_FORMAT, projects: [] });
  const [opened, setOpened] = useState<string | null>(null);
  const landNames = [...new Set((lands.data ?? []).map((l) => l.name))].sort((a, b) => a.localeCompare(b));
  const animalNames = (animals.data ?? []).map((a) => a.name);
  const weaponNames = (weapons.data ?? []).map((w) => w.name);

  const update = (index: number, patch: Partial<CorpsProject>): void => {
    setList((l) => withProject(l, index, patch));
  };

  const submit = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    await stage(null, corpsBody(list));
  };

  return (
    <form onSubmit={(e) => void submit(e)}>
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          Type only what a project’s published rules say. A project whose rules don’t name animals and weapons gets no
          hunts: hunters see its contact and “check the project’s rules”.
        </Text>
        <Accordion variant="separated" value={opened} onChange={setOpened}>
          {list.projects.map((p, index) => (
            <Accordion.Item key={index} value={String(index)}>
              <Accordion.Control>
                {p.name || 'New project'}
                <Text span size="sm" c="dimmed">
                  {' '}
                  · {p.hunts.length === 0 ? 'no hunts' : `${String(p.hunts.length)} hunts`}
                </Text>
              </Accordion.Control>
              <Accordion.Panel>
                <ProjectFields
                  project={p}
                  landNames={landNames}
                  animalNames={animalNames}
                  weaponNames={weaponNames}
                  onChange={(patch) => {
                    update(index, patch);
                  }}
                  onRemove={() => {
                    setList((l) => withoutProject(l, index));
                    setOpened(null);
                  }}
                />
              </Accordion.Panel>
            </Accordion.Item>
          ))}
        </Accordion>
        <Group>
          <Button
            variant="default"
            onClick={() => {
              setList((l) => ({ ...l, projects: [...l.projects, blankProject(todayIso())] }));
              setOpened(String(list.projects.length));
            }}
          >
            Add a project
          </Button>
        </Group>
        <ErrorAlert error={error} />
        <Group>
          <Button type="submit" loading={busy} disabled={list.projects.length === 0}>
            Preview changes
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function ProjectFields({
  project: p,
  landNames,
  animalNames,
  weaponNames,
  onChange,
  onRemove,
}: {
  readonly project: CorpsProject;
  readonly landNames: readonly string[];
  readonly animalNames: readonly string[];
  readonly weaponNames: readonly string[];
  readonly onChange: (patch: Partial<CorpsProject>) => void;
  readonly onRemove: () => void;
}): JSX.Element {
  // Rules and links are edited as text, one per line, and kept as typed until saved.
  const [rules, setRules] = useState(p.rules.join('\n'));
  const [sources, setSources] = useState(p.sources.join('\n'));
  return (
    <Stack gap="sm">
      <Group align="flex-start" gap="sm" wrap="wrap">
        <TextInput
          label="Project name"
          required
          value={p.name}
          onChange={(e) => {
            onChange({ name: e.currentTarget.value });
          }}
          w={{ base: '100%', sm: 260 }}
        />
        <Autocomplete
          label="Public land"
          description="Our land's name, exactly"
          required
          data={landNames}
          limit={20}
          value={p.land}
          onChange={(land) => {
            onChange({ land });
          }}
          w={{ base: '100%', sm: 300 }}
        />
        <TextInput
          label="Rules as of"
          type="date"
          required
          value={p.as_of}
          onChange={(e) => {
            onChange({ as_of: e.currentTarget.value });
          }}
          w={170}
        />
      </Group>
      <Group align="flex-start" gap="sm" wrap="wrap">
        <TextInput
          label="Phone"
          value={p.phone ?? ''}
          onChange={(e) => {
            onChange({ phone: orNull(e.currentTarget.value) });
          }}
          w={170}
        />
        <TextInput
          label="Hunting page"
          type="url"
          value={p.url ?? ''}
          onChange={(e) => {
            onChange({ url: orNull(e.currentTarget.value) });
          }}
          w={{ base: '100%', sm: 360 }}
        />
      </Group>
      <Paper withBorder p="sm" radius="md">
        <Stack gap="xs">
          <Title order={3} size="h5">
            Permit
          </Title>
          <Group align="flex-start" gap="sm" wrap="wrap">
            <Select
              label="Needed"
              data={PERMIT_CHOICES.map((c) => ({ value: c.value, label: c.label }))}
              value={p.permit.needed}
              allowDeselect={false}
              onChange={(v) => {
                if (isPermitNeed(v)) onChange({ permit: { ...p.permit, needed: v } });
              }}
              w={220}
            />
            <TextInput
              label="In brief"
              placeholder="$25 a season, first come first served"
              value={p.permit.text ?? ''}
              onChange={(e) => {
                onChange({ permit: { ...p.permit, text: orNull(e.currentTarget.value) } });
              }}
              w={{ base: '100%', sm: 320 }}
            />
            <TextInput
              label="Where to get it"
              type="url"
              value={p.permit.url ?? ''}
              onChange={(e) => {
                onChange({ permit: { ...p.permit, url: orNull(e.currentTarget.value) } });
              }}
              w={{ base: '100%', sm: 320 }}
            />
          </Group>
        </Stack>
      </Paper>
      <Textarea
        label="Rules in brief"
        description="One rule per line"
        autosize
        minRows={2}
        value={rules}
        onChange={(e) => {
          const value = e.currentTarget.value;
          setRules(value);
          onChange({ rules: linesOf(value) });
        }}
      />
      <Paper withBorder p="sm" radius="md">
        <Stack gap="xs">
          <Title order={3} size="h5">
            Hunts the rules allow ({p.hunts.length})
          </Title>
          {p.hunts.length > 0 && (
            <Table.ScrollContainer type="native" tabIndex={0} minWidth={640}>
              <Table verticalSpacing={4}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Animal</Table.Th>
                    <Table.Th>Only weapon (blank: Georgia’s)</Table.Th>
                    <Table.Th>During (another animal’s seasons)</Table.Th>
                    <Table.Th>Note</Table.Th>
                    <Table.Th />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {p.hunts.map((h, i) => (
                    <Table.Tr key={i}>
                      <Table.Td>
                        <Autocomplete
                          aria-label={`Hunt ${String(i + 1)}: animal`}
                          size="xs"
                          data={animalNames}
                          value={h.animal}
                          onChange={(animal) => {
                            onChange(withHunt(p, i, { animal }));
                          }}
                        />
                      </Table.Td>
                      <Table.Td>
                        <Autocomplete
                          aria-label={`Hunt ${String(i + 1)}: only weapon`}
                          size="xs"
                          data={weaponNames}
                          value={h.weapon ?? ''}
                          onChange={(weapon) => {
                            onChange(withHunt(p, i, { weapon: orNull(weapon) }));
                          }}
                        />
                      </Table.Td>
                      <Table.Td>
                        <Autocomplete
                          aria-label={`Hunt ${String(i + 1)}: during`}
                          size="xs"
                          data={animalNames}
                          value={h.during ?? ''}
                          onChange={(during) => {
                            onChange(withHunt(p, i, { during: orNull(during) }));
                          }}
                        />
                      </Table.Td>
                      <Table.Td>
                        <TextInput
                          aria-label={`Hunt ${String(i + 1)}: note`}
                          size="xs"
                          value={h.note ?? ''}
                          onChange={(e) => {
                            onChange(withHunt(p, i, { note: orNull(e.currentTarget.value) }));
                          }}
                        />
                      </Table.Td>
                      <Table.Td>
                        <ActionIcon
                          variant="subtle"
                          color="red"
                          aria-label={`Remove hunt ${String(i + 1)}`}
                          onClick={() => {
                            onChange(withoutHunt(p, i));
                          }}
                        >
                          <IconTrash size={16} />
                        </ActionIcon>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          )}
          <Group>
            <Button
              variant="default"
              size="xs"
              onClick={() => {
                onChange({ hunts: [...p.hunts, blankHunt()] });
              }}
            >
              Add a hunt
            </Button>
          </Group>
        </Stack>
      </Paper>
      <Textarea
        label="Where the rules were read"
        description="One link per line"
        autosize
        minRows={1}
        value={sources}
        onChange={(e) => {
          const value = e.currentTarget.value;
          setSources(value);
          onChange({ sources: linesOf(value) });
        }}
      />
      <Group>
        <Button variant="subtle" color="red" onClick={onRemove}>
          Remove this project
        </Button>
      </Group>
    </Stack>
  );
}
