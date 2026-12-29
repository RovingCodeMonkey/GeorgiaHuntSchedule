import { ActionIcon, Button, Group, Modal, Select, Stack, Text, Tooltip } from '@mantine/core';
import { useDisclosure, useMediaQuery } from '@mantine/hooks';
import { IconArrowDown, IconArrowUp, IconChevronDown, IconChevronUp, IconPlus, IconTrash } from '@tabler/icons-react';
import { useState, type JSX } from 'react';
import { SORT_KEYS } from '../../search/schema';
import { matchingPreset, SORT_LABELS, SORT_PRESETS, TROPHY_KEYS, type SortRule } from '../../search/sort';

export interface SortControlProps {
  /** The sort in effect (from the URL or the default). */
  readonly rules: readonly SortRule[];
  readonly hasLocation: boolean;
  /** What the Recommended sort weighs (`recommendHelp`) when it applies; null hides it. */
  readonly recommend: string | null;
  /** Whether the antler sorts apply (`trophyAvailable`). */
  readonly trophy: boolean;
  readonly onChange: (rules: SortRule[]) => void;
}

const CUSTOM = 'custom';
const RECOMMENDED = 'recommended';

/** One-tap presets, plus "Custom…" for a multi-key sort (any field, in any order). */
export function SortControl({ rules, hasLocation, recommend, trophy, onChange }: SortControlProps): JSX.Element {
  const [opened, { open, close }] = useDisclosure(false);
  const preset = matchingPreset(rules);
  const data = [
    ...SORT_PRESETS.filter(
      (p) =>
        (!p.needsLocation || hasLocation) && (!p.needsRecommend || recommend !== null) && (!p.needsTrophy || trophy),
    ).map((p) => ({ value: p.id, label: p.label })),
    { value: CUSTOM, label: preset ? 'Custom…' : `Custom: ${rules.map((r) => SORT_LABELS[r.key]).join(', ')}` },
  ];
  /** What a weighted sort weighs, under its name; null for the plain ones. */
  const helpFor = (id: string): string | null => {
    const text = id === RECOMMENDED ? recommend : SORT_PRESETS.find((p) => p.id === id)?.help;
    if (!text) return null;
    return hasLocation ? text : `${text}. Add your location to include distance.`;
  };

  return (
    <>
      <Select
        aria-label="Sort by"
        size="sm"
        w={{ base: '100%', xs: 220 }}
        // Narrower where the list is: beside the filters and the map it has less than this and its neighbour need.
        miw={0}
        data={data}
        value={preset?.id ?? CUSTOM}
        allowDeselect={false}
        renderOption={({ option }) => {
          const help = helpFor(option.value);
          return help ? (
            <Stack gap={0}>
              <Text size="sm">{option.label}</Text>
              <Text size="xs" c="dimmed">
                {help}
              </Text>
            </Stack>
          ) : (
            <Text size="sm">{option.label}</Text>
          );
        }}
        onChange={(value) => {
          if (value === CUSTOM) {
            open();
            return;
          }
          const chosen = SORT_PRESETS.find((p) => p.id === value);
          if (chosen) onChange([...chosen.rules]);
        }}
        onOptionSubmit={(value) => {
          // Re-selecting "Custom…" while already custom reopens the builder.
          if (value === CUSTOM) open();
        }}
      />
      {opened && (
        <SortBuilder
          initial={rules}
          hasLocation={hasLocation}
          recommend={recommend !== null}
          trophy={trophy}
          onApply={onChange}
          onClose={close}
        />
      )}
    </>
  );
}

interface SortBuilderProps {
  readonly initial: readonly SortRule[];
  readonly hasLocation: boolean;
  readonly recommend: boolean;
  readonly trophy: boolean;
  readonly onApply: (rules: SortRule[]) => void;
  readonly onClose: () => void;
}

/** Ordered sort keys: add, remove, reorder, flip direction. Full screen on phones. */
function SortBuilder({ initial, hasLocation, recommend, trophy, onApply, onClose }: SortBuilderProps): JSX.Element {
  const isPhone = useMediaQuery('(max-width: 36em)');
  const [rules, setRules] = useState<SortRule[]>([...initial]);
  const usable = SORT_KEYS.filter(
    (k) => (hasLocation || k !== 'distance') && (recommend || k !== 'recommended') && (trophy || !TROPHY_KEYS.has(k)),
  );
  const unused = usable.filter((k) => !rules.some((r) => r.key === k));

  const move = (index: number, delta: number): void => {
    const next = [...rules];
    const [item] = next.splice(index, 1);
    if (item) next.splice(index + delta, 0, item);
    setRules(next);
  };

  return (
    <Modal opened onClose={onClose} title="Custom sort" fullScreen={isPhone} centered>
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          Results are sorted by the first field, then the next, and so on.
        </Text>
        {rules.map((rule, index) => (
          <Group key={rule.key} gap={6} wrap="nowrap">
            <Text size="sm" w={18} c="dimmed">
              {index + 1}.
            </Text>
            <Select
              aria-label={`Sort field ${String(index + 1)}`}
              size="sm"
              style={{ flex: 1 }}
              data={[rule.key, ...unused].map((k) => ({ value: k, label: SORT_LABELS[k] }))}
              value={rule.key}
              allowDeselect={false}
              onChange={(value) => {
                if (value) setRules(rules.map((r, i) => (i === index ? { ...r, key: value } : r)));
              }}
            />
            <Tooltip label={rule.descending ? 'Descending' : 'Ascending'}>
              <ActionIcon
                variant="default"
                aria-label={rule.descending ? 'Descending, switch to ascending' : 'Ascending, switch to descending'}
                onClick={() => {
                  setRules(rules.map((r, i) => (i === index ? { ...r, descending: !r.descending } : r)));
                }}
              >
                {rule.descending ? <IconArrowDown size={16} /> : <IconArrowUp size={16} />}
              </ActionIcon>
            </Tooltip>
            <ActionIcon
              variant="subtle"
              aria-label="Move up"
              disabled={index === 0}
              onClick={() => {
                move(index, -1);
              }}
            >
              <IconChevronUp size={16} />
            </ActionIcon>
            <ActionIcon
              variant="subtle"
              aria-label="Move down"
              disabled={index === rules.length - 1}
              onClick={() => {
                move(index, 1);
              }}
            >
              <IconChevronDown size={16} />
            </ActionIcon>
            <ActionIcon
              variant="subtle"
              color="red"
              aria-label="Remove"
              onClick={() => {
                setRules(rules.filter((_, i) => i !== index));
              }}
            >
              <IconTrash size={16} />
            </ActionIcon>
          </Group>
        ))}
        {unused.length > 0 && (
          <Select
            aria-label="Add a sort field"
            placeholder="Add a field…"
            leftSection={<IconPlus size={14} />}
            data={unused.map((k) => ({ value: k, label: SORT_LABELS[k] }))}
            value={null}
            onChange={(value) => {
              if (value) setRules([...rules, { key: value, descending: false }]);
            }}
          />
        )}
        <Group justify="flex-end" mt="sm">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={rules.length === 0}
            onClick={() => {
              onApply(rules);
              onClose();
            }}
          >
            Apply
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
