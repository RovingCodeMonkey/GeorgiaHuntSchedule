import '@mantine/core/styles/Code.layer.css';
import { ASSISTANT_GUIDE_PATH, assistantGuideTitle } from '@ga-hunts/api/addresses';
import {
  Button,
  Checkbox,
  Container,
  Group,
  Loader,
  Paper,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  Title,
  VisuallyHidden,
} from '@mantine/core';
import { IconCheck, IconCopy, IconExternalLink } from '@tabler/icons-react';
import { useId, useMemo, useRef, useState, type JSX } from 'react';
import { useAllFilterOptions } from '../api/queries';
import { isPausedWithoutData } from '../api/queryState';
import { SEARCH_LINK } from '../app/addresses';
import { ConnectSection } from '../assistant/connect';
import {
  CLAUDE_NEW_CHAT_URL,
  DEFAULT_PLAN_ANSWERS,
  followUpPrompts,
  formatFreeDatesForPrompt,
  PLAN_PRESETS,
  planPrompt,
  visiblePriorities,
  type PlanAnimal,
  type PlanDays,
  type PlanMiles,
  type PlanPresetId,
  type PlanPriority,
  type PlanPromptAnswers,
} from '../assistant/prompts';
import { bookedDays, openFreeDays } from '../calendar/free';
import { AnchorLink } from '../components/AnchorLink';
import { ButtonLink } from '../components/ButtonLink';
import { PageShell } from '../components/layout/PageShell';
import { OfflineUnavailableState } from '../components/OfflineUnavailableState';
import { QueryErrorAlert } from '../components/QueryErrorAlert';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useToday } from '../hooks/useToday';
import { useFreeDays } from '../marks/useFreeDays';
import { useMyMarks } from '../marks/useMarks';
import { countUse } from '../stats/count';
import { useCountPage } from '../stats/useCountPage';
import classes from './AssistantGuidePage.module.css';

function SegmentedGroup<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  readonly label: string;
  readonly value: T;
  readonly options: { value: T; label: string }[];
  readonly onChange: (value: T) => void;
}): JSX.Element {
  const labelId = useId();
  return (
    <Stack gap={6}>
      <Text id={labelId} size="sm" fw={600}>
        {label}
      </Text>
      <div role="group" aria-labelledby={labelId}>
        <SegmentedControl
          fullWidth
          value={value}
          onChange={(next) => {
            onChange(next);
          }}
          data={options}
        />
      </div>
    </Stack>
  );
}

/** Public `/ai-assistant` guide: connect once, build a season-planning prompt, follow up, and save. */
export function AssistantGuidePage(): JSX.Element {
  useDocumentTitle(assistantGuideTitle('Georgia'));
  useCountPage(ASSISTANT_GUIDE_PATH);

  const filters = useAllFilterOptions();
  const assistantUrl = filters.data?.assistantUrl ?? null;
  const season = useMemo(() => {
    const seasons = filters.data?.seasons ?? [];
    return seasons.length > 0 ? Math.max(...seasons) : null;
  }, [filters.data?.seasons]);
  const today = useToday();
  const freeDays = useFreeDays();
  const marks = useMyMarks();

  const [preset, setPreset] = useState<PlanPresetId | null>('rut');
  const [rawAnswers, setAnswers] = useState<PlanPromptAnswers>(DEFAULT_PLAN_ANSWERS);
  const [touchedDates, setTouchedDates] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const promptRef = useRef<HTMLParagraphElement>(null);

  const presetsLabelId = useId();
  const wantsLabelId = useId();
  const builderHeadingId = useId();
  const followupsHeadingId = useId();
  const saveHeadingId = useId();
  const faqHeadingId = useId();

  // Pre-fill Set dates from the signed-in account's unbooked free days (never placed in the URL).
  const openSets = useMemo(() => {
    if (season === null || freeDays.days.length === 0) return [];
    return openFreeDays(freeDays.days, bookedDays(marks.marks, season), season, today);
  }, [freeDays.days, marks.marks, season, today]);
  const formattedFreeDates = useMemo(() => formatFreeDatesForPrompt(openSets), [openSets]);
  const prefillActive = !touchedDates && formattedFreeDates !== '' && !freeDays.isFetching && !marks.isFetching;
  const activePreset = prefillActive ? null : preset;
  const answers: PlanPromptAnswers = useMemo(
    () => (prefillActive ? { ...rawAnswers, days: 'dates', dates: formattedFreeDates } : rawAnswers),
    [formattedFreeDates, prefillActive, rawAnswers],
  );

  const prompt = useMemo(() => planPrompt(answers, season), [answers, season]);
  const followUps = useMemo(() => followUpPrompts(season ?? Number(today.slice(0, 4))), [season, today]);
  const priorityOptions = visiblePriorities(answers.animal);
  const activePriorities = answers.priorities.filter(
    (id) => answers.animal === 'deer' || (id !== 'rut' && id !== 'success'),
  );

  const clearCopy = (): void => {
    setCopiedId(null);
    setCopyFailed(false);
  };

  const updateAnswers = (patch: Partial<PlanPromptAnswers>, touchesDates = false): void => {
    if (touchesDates) setTouchedDates(true);
    setPreset(null);
    clearCopy();
    setAnswers((prev) => ({
      ...(prefillActive ? { ...prev, days: 'dates', dates: formattedFreeDates } : prev),
      ...patch,
    }));
  };

  const togglePriority = (id: PlanPriority): void => {
    setPreset(null);
    clearCopy();
    setAnswers((prev) => ({
      ...(prefillActive ? { ...prev, days: 'dates', dates: formattedFreeDates } : prev),
      priorities: prev.priorities.includes(id)
        ? prev.priorities.filter((item) => item !== id)
        : [...prev.priorities, id],
    }));
  };

  const copyText = async (id: string, text: string, countGuideCopy = false): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setCopyFailed(false);
      if (countGuideCopy) countUse((names) => names.ACTIONS.guidePromptCopied);
      return true;
    } catch {
      if (id === 'prompt' && promptRef.current) {
        window.getSelection()?.selectAllChildren(promptRef.current);
      }
      setCopiedId(null);
      setCopyFailed(id === 'prompt');
      return false;
    }
  };

  const retry = (): void => {
    void filters.refetch();
  };

  return (
    <PageShell share="page">
      <Container size="lg" py="md">
        <Stack gap="lg">
          <Stack gap="xs">
            <Title order={1}>Plan your season with an AI assistant</Title>
            <Text size="md" maw={640}>
              {filters.data === undefined
                ? 'Claude, ChatGPT and others can help you choose hunts that fit the days you have.'
                : assistantUrl !== null
                  ? 'Claude, ChatGPT and others can search the hunts on this site and build a plan around the days you have. You check the plan here before it goes on your calendar.'
                  : 'You can download any search from this site as a spreadsheet and attach it to Claude, ChatGPT or any other assistant that reads files.'}
            </Text>
          </Stack>

          {/* Which guide holds here is the site's to say: without its answer, neither shows. */}
          {filters.data === undefined &&
            (isPausedWithoutData(filters) ? (
              <OfflineUnavailableState onRetry={retry} />
            ) : filters.error ? (
              <QueryErrorAlert title="Could not load this guide" error={filters.error} onRetry={retry} />
            ) : (
              <Group justify="center" py="xl">
                <Loader role="status" aria-label="Loading guide" />
              </Group>
            ))}

          {filters.data !== undefined && assistantUrl === null && (
            <Paper withBorder radius="md" p="md" maw={640}>
              <Stack gap="sm">
                <Title order={2} size="h3">
                  Use a spreadsheet with any assistant
                </Title>
                <Text size="sm">
                  Search for the hunts you want, choose <strong>Export or ask AI</strong>, then{' '}
                  <strong>Ask an AI about these hunts</strong>. Download the CSV file, attach it to a new chat, and
                  paste the prompt it makes for you.
                </Text>
                <Text size="sm" c="dimmed">
                  This way the assistant can't send a plan back here. Mark the hunts you like as Going or Interested
                  yourself.
                </Text>
                <ButtonLink {...SEARCH_LINK} size="md" w="fit-content">
                  Search hunts
                </ButtonLink>
              </Stack>
            </Paper>
          )}

          {assistantUrl !== null && (
            <div className={classes.layout}>
              <div className={classes.connect}>
                <ConnectSection assistantUrl={assistantUrl} />
              </div>

              <div className={classes.builder}>
                <Paper withBorder radius="md" p="md" component="section" aria-labelledby={builderHeadingId}>
                  <Stack gap="md">
                    <div>
                      <Title id={builderHeadingId} order={2} size="h3">
                        2. Ask for a plan
                      </Title>
                      <Text size="sm" mt={4}>
                        Pick your answers and copy the prompt they make.
                      </Text>
                    </div>

                    <Stack gap={6}>
                      <Text id={presetsLabelId} size="sm" fw={600}>
                        Start from
                      </Text>
                      <Group gap="xs" role="group" aria-labelledby={presetsLabelId}>
                        {PLAN_PRESETS.map((item) => {
                          const active = activePreset === item.id;
                          return (
                            <Button
                              key={item.id}
                              className={classes.chip}
                              radius="xl"
                              variant={active ? 'light' : 'default'}
                              aria-pressed={active}
                              onClick={() => {
                                setTouchedDates(true);
                                setPreset(item.id);
                                clearCopy();
                                setAnswers((prev) => ({ ...prev, ...item.set }));
                              }}
                            >
                              {item.label}
                            </Button>
                          );
                        })}
                      </Group>
                    </Stack>

                    <SegmentedGroup<PlanAnimal>
                      label="Animal"
                      value={answers.animal}
                      options={[
                        { value: 'deer', label: 'Deer' },
                        { value: 'turkey', label: 'Turkey' },
                      ]}
                      onChange={(animal) => {
                        updateAnswers({ animal });
                      }}
                    />

                    <Stack gap="xs">
                      <SegmentedGroup<PlanDays>
                        label="Days you can hunt"
                        value={answers.days}
                        options={[
                          { value: 'we', label: 'Weekends' },
                          { value: 'any', label: 'Any day' },
                          { value: 'dates', label: 'Set dates' },
                        ]}
                        onChange={(days) => {
                          updateAnswers({ days }, true);
                        }}
                      />
                      {answers.days === 'dates' && (
                        <TextInput
                          aria-label="Your dates"
                          value={answers.dates}
                          onChange={(event) => {
                            updateAnswers({ dates: event.currentTarget.value }, true);
                          }}
                          styles={{ input: { minHeight: 44 } }}
                        />
                      )}
                    </Stack>

                    <Stack gap="xs">
                      <SegmentedGroup<PlanMiles>
                        label="How far you will drive"
                        value={answers.miles}
                        options={[
                          { value: 'any', label: 'Anywhere' },
                          { value: '60', label: '60 miles' },
                          { value: '120', label: '120 miles' },
                        ]}
                        onChange={(miles) => {
                          updateAnswers({ miles });
                        }}
                      />
                      {answers.miles !== 'any' && (
                        <Stack gap={4}>
                          <TextInput
                            aria-label="Town you leave from"
                            placeholder="Athens"
                            value={answers.town}
                            onChange={(event) => {
                              updateAnswers({ town: event.currentTarget.value });
                            }}
                            styles={{ input: { minHeight: 44 } }}
                          />
                          <Text size="xs" c="dimmed">
                            Your town goes only into the text below. This site doesn't save it.
                          </Text>
                        </Stack>
                      )}
                    </Stack>

                    <Stack gap={6}>
                      <Text id={wantsLabelId} size="sm" fw={600}>
                        What matters most, in the order you tap
                      </Text>
                      <Group gap="xs" role="group" aria-labelledby={wantsLabelId}>
                        {priorityOptions.map((option) => {
                          const index = activePriorities.indexOf(option.id);
                          const active = index >= 0;
                          return (
                            <Button
                              key={option.id}
                              className={classes.chip}
                              radius="xl"
                              variant={active ? 'light' : 'default'}
                              aria-pressed={active}
                              onClick={() => {
                                togglePriority(option.id);
                              }}
                            >
                              {active ? `${String(index + 1)}. ${option.label}` : option.label}
                            </Button>
                          );
                        })}
                      </Group>
                    </Stack>

                    <Stack gap="xs">
                      <Checkbox
                        label="List quota hunts worth applying for"
                        checked={answers.quota}
                        onChange={(event) => {
                          updateAnswers({ quota: event.currentTarget.checked });
                        }}
                        styles={{ label: { minHeight: 44, display: 'flex', alignItems: 'center' } }}
                      />
                      <Checkbox
                        label="Explain the rules at each area"
                        checked={answers.rules}
                        onChange={(event) => {
                          updateAnswers({ rules: event.currentTarget.checked });
                        }}
                        styles={{ label: { minHeight: 44, display: 'flex', alignItems: 'center' } }}
                      />
                    </Stack>

                    <Stack gap="xs">
                      <Text size="sm" fw={600}>
                        Your prompt
                      </Text>
                      <Paper bg="var(--mantine-color-default-hover)" p="sm">
                        <Text ref={promptRef} size="sm" aria-live="polite" style={{ overflowWrap: 'anywhere' }}>
                          {prompt}
                        </Text>
                      </Paper>
                      <Button
                        size="md"
                        mih={48}
                        leftSection={copiedId === 'prompt' ? <IconCheck size={18} /> : <IconCopy size={18} />}
                        onClick={() => {
                          void copyText('prompt', prompt, true);
                        }}
                      >
                        {copiedId === 'prompt' ? 'Copied. Paste it in your chat' : 'Copy prompt'}
                      </Button>
                      {/* A real link: Safari blocks a window opened once the copy is done. */}
                      <Button
                        component="a"
                        href={CLAUDE_NEW_CHAT_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        variant="default"
                        mih={44}
                        rightSection={<IconExternalLink size={16} />}
                        onClick={() => {
                          void copyText('prompt', prompt, true);
                        }}
                      >
                        Copy and open Claude
                      </Button>
                      {copyFailed && (
                        <Text size="sm" c="red" role="alert">
                          The prompt couldn't be copied. It is selected above, so you can copy it yourself.
                        </Text>
                      )}
                    </Stack>
                  </Stack>
                </Paper>
              </div>

              <div className={classes.followups}>
                <Paper withBorder radius="md" p="md" component="section" aria-labelledby={followupsHeadingId}>
                  <Stack gap="sm">
                    <Title id={followupsHeadingId} order={2} size="h3">
                      3. Then make it yours
                    </Title>
                    <Text size="sm">Keep talking until the plan fits. These come next, in this order.</Text>
                    {followUps.map((step, index) => {
                      const id = `step-${String(index)}`;
                      const copied = copiedId === id;
                      return (
                        <Group
                          key={step.title}
                          justify="space-between"
                          align="center"
                          wrap="nowrap"
                          gap="sm"
                          pt="sm"
                          style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <Text size="sm" fw={600}>
                              {step.title}
                            </Text>
                            <Text size="sm">{step.text}</Text>
                          </div>
                          <Button
                            variant="default"
                            mih={44}
                            aria-label={`Copy: ${step.text}`}
                            style={{ flexShrink: 0 }}
                            onClick={() => {
                              void copyText(id, step.text);
                            }}
                          >
                            {copied ? 'Copied' : 'Copy'}
                          </Button>
                        </Group>
                      );
                    })}
                  </Stack>
                </Paper>
              </div>

              <div className={classes.save}>
                <Paper withBorder radius="md" p="md" component="section" aria-labelledby={saveHeadingId}>
                  <Stack gap="sm">
                    <Title id={saveHeadingId} order={2} size="h3">
                      4. Check it and save
                    </Title>
                    <Text size="sm">
                      The assistant gives you a link back to this site. Every date there comes from us, not from the AI.
                      Change what you like, then save it to My hunts.
                    </Text>
                    <Text size="sm">
                      Nothing is saved until you press Save. If you link your account, you can press Approve in the chat
                      instead.
                    </Text>
                  </Stack>
                </Paper>
              </div>

              <div className={classes.faq}>
                <Paper withBorder radius="md" p="md" component="section" aria-labelledby={faqHeadingId}>
                  <Title id={faqHeadingId} order={2} size="h3" mb="sm">
                    If something goes wrong
                  </Title>
                  <details className={classes.faqItem}>
                    <summary className={classes.faqSummary}>It isn't using this site</summary>
                    <p className={classes.faqBody}>
                      Turn the connection on. In Claude, press + in the chat, then Connectors. In ChatGPT, type @ and
                      pick it. Then name Georgia Hunting Seasons in your message.
                    </p>
                  </details>
                  <details className={classes.faqItem}>
                    <summary className={classes.faqSummary}>A hunt or date looks wrong</summary>
                    <p className={classes.faqBody}>
                      Open the plan's link and go by the dates there. An assistant can make mistakes when it writes from
                      memory, so ask it to look the hunt up again.
                    </p>
                  </details>
                  <details className={classes.faqItem}>
                    <summary className={classes.faqSummary}>What does the assistant see?</summary>
                    <p className={classes.faqBody}>
                      The public hunts on this site, and what you type to it. It sees My hunts only if you link your
                      account. What you type is kept under your assistant's own privacy rules. See our{' '}
                      <AnchorLink to="/privacy">privacy page</AnchorLink> for what this site keeps.
                    </p>
                  </details>
                </Paper>
              </div>

              <Text className={classes.footer} size="xs" c="dimmed">
                Confirm dates in the official regulations before you hunt. Peak rut is an estimate from the state's
                county rut map.
              </Text>
            </div>
          )}

          <VisuallyHidden role="status">
            {copiedId === 'prompt' ? 'Prompt copied' : copiedId !== null ? 'Follow-up copied' : ''}
          </VisuallyHidden>
        </Stack>
      </Container>
    </PageShell>
  );
}
