import '@mantine/core/styles/Tabs.layer.css';
import { Button, Group, Menu, Modal, Select, Stack, Table, Tabs, Text, TextInput, ActionIcon } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconDots, IconGitMerge, IconPencil, IconPlus, IconTrash } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { useState, type JSX, type SubmitEvent } from 'react';
import { adminWrites, refreshAfterWrite, useLookups, type LookupEntry, type LookupKind } from '../../admin/api';
import { saved } from '../../admin/format';
import { AdminPageHeader, ErrorAlert, QueryView } from '../../admin/ui';
import { samePageUser } from '../../api/pageUser';
import { can, useMe } from '../../auth/session';

const route = getRouteApi('/signed-in/admin/lookups');

const KINDS: readonly { kind: LookupKind; label: string; singular: string }[] = [
  { kind: 'animal', label: 'Animals', singular: 'animal' },
  { kind: 'weapon', label: 'Weapons', singular: 'weapon' },
  { kind: 'county', label: 'Counties', singular: 'county' },
  { kind: 'zone', label: 'Zones', singular: 'zone' },
];

/** The pick lists hunts and public lands use. Merging fixes two spellings of one thing. */
export function LookupsPage(): JSX.Element {
  const { kind = 'animal' } = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <Stack gap="md">
      <AdminPageHeader
        title="Lookup lists"
        description="Renaming changes every hunt and public land that uses the entry. Specification tags are fixed and not listed here."
      />
      <Tabs value={kind} onChange={(v) => void navigate({ search: { kind: (v ?? 'animal') as LookupKind } })}>
        <Tabs.List>
          {KINDS.map((k) => (
            <Tabs.Tab key={k.kind} value={k.kind}>
              {k.label}
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs>
      <LookupList key={kind} kind={kind} singular={KINDS.find((k) => k.kind === kind)?.singular ?? kind} />
    </Stack>
  );
}

type Dialog = { readonly type: 'rename' | 'merge'; readonly entry: LookupEntry } | null;

function LookupList({ kind, singular }: { readonly kind: LookupKind; readonly singular: string }): JSX.Element {
  const user = useMe().data?.user;
  const queryClient = useQueryClient();
  const entries = useLookups(kind);
  const [filter, setFilter] = useState('');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [error, setError] = useState<unknown>(null);

  const run = async (work: () => Promise<unknown>, message: string): Promise<void> => {
    setError(null);
    const stillTheirs = samePageUser();
    try {
      await work();
      await refreshAfterWrite(queryClient);
      if (stillTheirs()) saved(message);
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Stack gap="sm">
      <Group gap="sm" align="flex-end" wrap="wrap">
        <TextInput
          label="Filter"
          placeholder={`Find a ${singular}`}
          value={filter}
          onChange={(e) => {
            setFilter(e.currentTarget.value);
          }}
          w={{ base: '100%', sm: 260 }}
        />
        {can(user, { lookup: ['create'] }) && (
          <AddEntry
            singular={singular}
            onAdd={(name) => run(() => adminWrites.createLookup(kind, name), `Added "${name}"`)}
          />
        )}
      </Group>
      <ErrorAlert error={error} />
      <QueryView query={entries}>
        {(list) => {
          const shown = list.filter((e) => e.name.toLowerCase().includes(filter.trim().toLowerCase()));
          return (
            <Table.ScrollContainer type="native" tabIndex={0} minWidth={480}>
              <Table striped verticalSpacing="xs">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Name</Table.Th>
                    <Table.Th ta="right">Hunts</Table.Th>
                    <Table.Th ta="right">Public lands</Table.Th>
                    <Table.Th w={48} aria-label="Actions" />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {shown.map((entry) => (
                    <Table.Tr key={entry.id}>
                      <Table.Td>{entry.name}</Table.Td>
                      <Table.Td ta="right">{entry.hunts.toLocaleString()}</Table.Td>
                      <Table.Td ta="right">{entry.publicLands.toLocaleString()}</Table.Td>
                      <Table.Td>
                        <Menu position="bottom-end" withinPortal>
                          <Menu.Target>
                            <ActionIcon variant="subtle" aria-label={`Actions for ${entry.name}`}>
                              <IconDots size={16} />
                            </ActionIcon>
                          </Menu.Target>
                          <Menu.Dropdown>
                            {can(user, { lookup: ['update'] }) && (
                              <Menu.Item
                                leftSection={<IconPencil size={14} />}
                                onClick={() => {
                                  setDialog({ type: 'rename', entry });
                                }}
                              >
                                Rename
                              </Menu.Item>
                            )}
                            {can(user, { lookup: ['merge'] }) && (
                              <Menu.Item
                                leftSection={<IconGitMerge size={14} />}
                                onClick={() => {
                                  setDialog({ type: 'merge', entry });
                                }}
                              >
                                Merge into…
                              </Menu.Item>
                            )}
                            {can(user, { lookup: ['delete'] }) && (
                              <Menu.Item
                                color="red"
                                leftSection={<IconTrash size={14} />}
                                disabled={entry.hunts + entry.publicLands > 0}
                                onClick={() =>
                                  void run(() => adminWrites.deleteLookup(kind, entry.id), `Deleted "${entry.name}"`)
                                }
                              >
                                {entry.hunts + entry.publicLands > 0 ? 'Delete (in use: merge instead)' : 'Delete'}
                              </Menu.Item>
                            )}
                          </Menu.Dropdown>
                        </Menu>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
              {shown.length === 0 && (
                <Text size="sm" c="dimmed" p="sm">
                  Nothing matches.
                </Text>
              )}
              <EntryDialog
                dialog={dialog}
                entries={list}
                singular={singular}
                onClose={() => {
                  setDialog(null);
                }}
                onRename={(entry, name) => adminWrites.renameLookup(kind, entry.id, name)}
                onMerge={(entry, into) => adminWrites.mergeLookup(kind, entry.id, into)}
                onDone={() => refreshAfterWrite(queryClient)}
              />
            </Table.ScrollContainer>
          );
        }}
      </QueryView>
    </Stack>
  );
}

function AddEntry({
  singular,
  onAdd,
}: {
  readonly singular: string;
  readonly onAdd: (name: string) => Promise<void>;
}): JSX.Element {
  const [name, setName] = useState('');
  const submit = async (e: SubmitEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (name.trim() === '') return;
    await onAdd(name.trim());
    setName('');
  };
  return (
    <form onSubmit={(e) => void submit(e)}>
      <Group gap="xs" align="flex-end">
        <TextInput
          label={`New ${singular}`}
          value={name}
          onChange={(e) => {
            setName(e.currentTarget.value);
          }}
        />
        <Button type="submit" variant="light" leftSection={<IconPlus size={16} />}>
          Add
        </Button>
      </Group>
    </form>
  );
}

function EntryDialog({
  dialog,
  entries,
  singular,
  onClose,
  onRename,
  onMerge,
  onDone,
}: {
  readonly dialog: Dialog;
  readonly entries: readonly LookupEntry[];
  readonly singular: string;
  readonly onClose: () => void;
  readonly onRename: (entry: LookupEntry, name: string) => Promise<unknown>;
  readonly onMerge: (entry: LookupEntry, into: number) => Promise<unknown>;
  readonly onDone: () => Promise<void>;
}): JSX.Element {
  const [value, setValue] = useState<string | null>(null);
  const [busy, { open: start, close: stop }] = useDisclosure(false);
  const [error, setError] = useState<unknown>(null);
  const entry = dialog?.entry;

  const close = (): void => {
    setValue(null);
    setError(null);
    onClose();
  };
  const submit = async (e: SubmitEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (!dialog || !entry || !value) return;
    start();
    setError(null);
    const stillTheirs = samePageUser();
    try {
      let message = `Renamed to "${value}"`;
      if (dialog.type === 'rename') await onRename(entry, value);
      else {
        const target = entries.find((x) => String(x.id) === value);
        message = `Merged "${entry.name}" into "${target?.name ?? ''}"`;
        await onMerge(entry, Number(value));
      }
      await onDone();
      if (stillTheirs()) saved(message);
      close();
    } catch (err) {
      setError(err);
    } finally {
      stop();
    }
  };

  return (
    <Modal
      opened={dialog !== null}
      onClose={close}
      centered
      title={dialog?.type === 'merge' ? `Merge "${entry?.name ?? ''}"` : `Rename "${entry?.name ?? ''}"`}
    >
      <form onSubmit={(e) => void submit(e)}>
        <Stack gap="md">
          {dialog?.type === 'rename' ? (
            <TextInput
              label="New name"
              data-autofocus
              value={value ?? entry?.name ?? ''}
              onChange={(e) => {
                setValue(e.currentTarget.value);
              }}
            />
          ) : (
            <>
              <Text size="sm">
                Every hunt and public land using “{entry?.name}” will use the {singular} you choose, and “{entry?.name}”
                is deleted.
              </Text>
              <Select
                label="Merge into"
                searchable
                data-autofocus
                data={entries.filter((x) => x.id !== entry?.id).map((x) => ({ value: String(x.id), label: x.name }))}
                value={value}
                onChange={setValue}
              />
            </>
          )}
          <ErrorAlert error={error} />
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" loading={busy} disabled={!value}>
              {dialog?.type === 'merge' ? 'Merge' : 'Rename'}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
