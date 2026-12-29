import '@mantine/core/styles/Accordion.layer.css';
import { HELP_PATH } from '@ga-hunts/api/addresses';
import {
  HELP_HEADING,
  HELP_INTRO,
  helpSections,
  helpTitle,
  type HelpPicture,
  type HelpSection,
  type HelpText,
} from '@ga-hunts/api/help-page';
import { Accordion, Container, List, Skeleton, Stack, Text, Title } from '@mantine/core';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState, type JSX } from 'react';
import { useAllFilterOptions } from '../api/queries';
import { isPausedWithoutData } from '../api/queryState';
import { STATE_NAME } from '../app/addresses';
import { AnchorLink } from '../components/AnchorLink';
import { BackShell } from '../components/layout/BackShell';
import layout from '../components/layout/layout.module.css';
import { OfflineUnavailableState } from '../components/OfflineUnavailableState';
import { QueryErrorAlert } from '../components/QueryErrorAlert';
import classes from '../help/help.module.css';
import { HelpWords } from '../help/HelpWords';
import { HELP_PICTURES } from '../help/pictures';
import { useWholeTitle } from '../hooks/useDocumentTitle';
import { useCountPage } from '../stats/useCountPage';

/** `/help`: what each part of the site does, and common questions, in the words the server also sends. */
export function HelpPage(): JSX.Element {
  const options = useAllFilterOptions();
  const { data } = options;
  useWholeTitle(helpTitle(STATE_NAME));
  useCountPage(HELP_PATH);
  const retry = (): void => {
    void options.refetch();
  };

  return (
    <BackShell
      title={HELP_HEADING}
      body={
        <Container size="sm" py="md" px={{ base: 'sm', sm: 'md' }} className={layout.safeBottom}>
          {/* The words depend on the site's settings (does it take assistants?), so none show before those are known. */}
          {data ? (
            <Topics
              sections={helpSections({
                stateName: STATE_NAME,
                regulationsUrl: data.regulations.url,
                contact: data.contactEmail !== null,
                assistants: data.assistantUrl !== null,
              })}
            />
          ) : isPausedWithoutData(options) ? (
            <OfflineUnavailableState onRetry={retry} />
          ) : options.error ? (
            <QueryErrorAlert title="Could not load this page" error={options.error} onRetry={retry} />
          ) : (
            <Skeleton height={400} radius="md" aria-busy />
          )}
        </Container>
      }
    />
  );
}

/**
 * The contents list and every section. The address's hash names a section or a question: a question opens, and either is
 * scrolled to and gets the focus. Opening a question puts it in the address, so "Share this page" leads to it.
 */
function Topics({ sections }: { readonly sections: readonly HelpSection[] }): JSX.Element {
  const navigate = useNavigate();
  // The key differs on each visit, so a second tap on the same link opens and scrolls there again.
  const { hash, visit } = useLocation({
    select: ({ hash: part, state }) => ({ hash: part, visit: `${state.__TSR_key ?? ''}#${part}` }),
    structuralSharing: true,
  });
  const isQuestion = sections.some((s) => s.questions.some((q) => q.id === hash));
  const [open, setOpen] = useState<readonly string[]>([]);
  const [shown, setShown] = useState<string | null>(null);
  if (shown !== visit) {
    setShown(visit);
    if (isQuestion && !open.includes(hash)) setOpen([...open, hash]);
  }

  /** The question the reader just opened by hand: it is on screen, so its address must not scroll the page. */
  const opened = useRef<string | null>(null);
  useEffect(() => {
    const byHand = opened.current === hash;
    opened.current = null;
    const target = byHand || hash === '' ? null : document.getElementById(hash);
    if (!target) return;
    target.scrollIntoView();
    (target.querySelector('button') ?? target).focus({ preventScroll: true });
  }, [hash, visit]);

  const change = (section: HelpSection, now: readonly string[]): void => {
    const elsewhere = open.filter((id) => !section.questions.some((q) => q.id === id));
    const added = now.find((id) => !open.includes(id));
    setOpen([...elsewhere, ...now]);
    if (added === undefined || added === hash) return;
    opened.current = added;
    void navigate({ to: '/help', hash: added, replace: true, resetScroll: false, hashScrollIntoView: false });
  };

  return (
    <Stack gap="xl">
      <Stack gap="sm">
        <Text>{HELP_INTRO}</Text>
        <nav aria-label="Topics">
          <ul className={classes.contents}>
            {sections.map(({ id, title }) => (
              <li key={id}>
                <AnchorLink to="/help" hash={id}>
                  {title}
                </AnchorLink>
              </li>
            ))}
          </ul>
        </nav>
      </Stack>
      {sections.map((section) => (
        <Stack key={section.id} gap="sm" component="section" aria-labelledby={section.id}>
          <Title
            order={2}
            size="h3"
            id={section.id}
            tabIndex={-1}
            className={[classes.target, classes.heading].join(' ')}
          >
            {section.title}
          </Title>
          <Paragraphs text={section.text} />
          {section.list && (
            <List spacing={6} withPadding>
              {section.list.map((item, i) => (
                <List.Item key={i}>
                  <HelpWords text={item} />
                </List.Item>
              ))}
            </List>
          )}
          {section.picture && <Picture name={section.picture} />}
          <Accordion
            multiple
            variant="contained"
            order={3}
            value={open.filter((id) => section.questions.some((q) => q.id === id))}
            onChange={(now) => {
              change(section, now);
            }}
          >
            {section.questions.map(({ id, question, answer }) => (
              <Accordion.Item key={id} value={id} id={id} className={classes.target}>
                <Accordion.Control>{question}</Accordion.Control>
                <Accordion.Panel>
                  <Stack gap="sm">
                    <Paragraphs text={answer} />
                  </Stack>
                </Accordion.Panel>
              </Accordion.Item>
            ))}
          </Accordion>
        </Stack>
      ))}
    </Stack>
  );
}

const Paragraphs = ({ text }: { readonly text: readonly HelpText[] }): JSX.Element => (
  <>
    {text.map((paragraph, i) => (
      <Text key={i}>
        <HelpWords text={paragraph} />
      </Text>
    ))}
  </>
);

/** Not in the offline copy: without a signal the words about it stand in its place. */
function Picture({ name }: { readonly name: HelpPicture }): JSX.Element {
  const { alt, width, height } = HELP_PICTURES[name];
  return (
    <img src={`/help/${name}.png`} alt={alt} width={width} height={height} loading="lazy" className={classes.picture} />
  );
}
