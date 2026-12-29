import { otherSitePages, sitePage, type SitePagePath, type SiteText } from '@ga-hunts/api/site-pages';
import { ABOUT_PATH, PRIVACY_PATH, TERMS_PATH } from '@ga-hunts/api/addresses';
import { Anchor, Container, Group, List, Skeleton, Stack, Text, Title } from '@mantine/core';
import { Fragment, useId, type JSX, type ReactNode } from 'react';
import { useAllFilterOptions } from '../api/queries';
import { isPausedWithoutData } from '../api/queryState';
import { SEARCH_LINK, STATE_NAME } from '../app/addresses';
import { AnchorLink } from '../components/AnchorLink';
import { BackShell } from '../components/layout/BackShell';
import layout from '../components/layout/layout.module.css';
import { OfflineUnavailableState } from '../components/OfflineUnavailableState';
import { QueryErrorAlert } from '../components/QueryErrorAlert';
import { useWholeTitle } from '../hooks/useDocumentTitle';
import { useCountPage } from '../stats/useCountPage';

/** `/about`: who runs the site, that it isn't DNR's, and where each kind of data comes from. */
export const AboutPage = (): JSX.Element => <SitePageView path={ABOUT_PATH} />;
/** `/privacy`: what is kept about people, who sees it and for how long. */
export const PrivacyPage = (): JSX.Element => <SitePageView path={PRIVACY_PATH} />;
/** `/terms`: the rules for using the site. */
export const TermsPage = (): JSX.Element => <SitePageView path={TERMS_PATH} />;

/** One of the three, in the words the server also sends (`@ga-hunts/api/site-pages`). */
function SitePageView({ path }: { readonly path: SitePagePath }): JSX.Element {
  const options = useAllFilterOptions();
  const { data } = options;
  const page = sitePage(path, {
    stateName: STATE_NAME,
    contactEmail: data?.contactEmail ?? null,
    regulationsUrl: data?.regulations.url ?? '',
    seasons: data?.seasons ?? [],
    counts: data?.statsUrl != null,
    assistants: data?.assistantUrl != null,
  });
  useWholeTitle(page.title);
  useCountPage(path);
  const retry = (): void => {
    void options.refetch();
  };

  return (
    <BackShell
      title={page.heading}
      body={
        <Container size="sm" py="md" px={{ base: 'sm', sm: 'md' }} className={layout.safeBottom}>
          {/* The words depend on the site's settings (is there a counter?), so none show before those are known. */}
          {data ? (
            <Stack gap="lg">
              <Stack gap="sm">
                <Paragraphs text={page.intro} />
              </Stack>
              {page.sections.map(({ heading, text, list }) => (
                <Section key={heading} heading={heading}>
                  <Paragraphs text={text} />
                  {list && (
                    <List spacing={6} withPadding>
                      {list.map((item, i) => (
                        <List.Item key={i}>
                          <Words text={item} />
                        </List.Item>
                      ))}
                    </List>
                  )}
                </Section>
              ))}
              <Group gap="md" component="nav" aria-label="More about this site">
                {otherSitePages(path).map((other) => (
                  <AnchorLink key={other.path} to={other.path} underline="always">
                    {other.label}
                  </AnchorLink>
                ))}
                <AnchorLink {...SEARCH_LINK} underline="always">
                  {STATE_NAME} hunting seasons
                </AnchorLink>
              </Group>
            </Stack>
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

function Section({ heading, children }: { readonly heading: string; readonly children: ReactNode }): JSX.Element {
  const id = useId();
  return (
    <Stack gap="sm" component="section" aria-labelledby={id}>
      <Title order={2} size="h4" id={id}>
        {heading}
      </Title>
      {children}
    </Stack>
  );
}

const Paragraphs = ({ text }: { readonly text: readonly SiteText[] }): JSX.Element => (
  <>
    {text.map((paragraph, i) => (
      <Text key={i}>
        <Words text={paragraph} />
      </Text>
    ))}
  </>
);

function Words({ text }: { readonly text: SiteText }): JSX.Element {
  if (typeof text === 'string') return <>{text}</>;
  return (
    <>
      {text.map((part, i) =>
        typeof part === 'string' ? (
          <Fragment key={i}>{part}</Fragment>
        ) : 'page' in part ? (
          <AnchorLink key={i} to={part.page} inherit underline="always">
            {part.text}
          </AnchorLink>
        ) : (
          <Anchor key={i} href={part.href} inherit underline="always" {...newTab(part.href)}>
            {part.text}
          </Anchor>
        ),
      )}
    </>
  );
}

/** Another site opens beside this one; a mail address opens the mail program. */
const newTab = (href: string): { target?: string; rel?: string } =>
  href.startsWith('https:') ? { target: '_blank', rel: 'noreferrer' } : {};
