import { Skeleton, Text } from '@mantine/core';
import { lazy, Suspense, type ComponentProps, type JSX } from 'react';
import type HuntSourceType from './HuntSource';

type Props = ComponentProps<typeof HuntSourceType>;

const HuntSource = lazy(() => import('./HuntSource').catch(() => ({ default: NotLoaded })));

/** Its file didn't come: no signal, or a new version of the site since this page was opened. */
function NotLoaded({ children, size = 'xs' }: Props): JSX.Element {
  return <>{children ?? <Text size={size}>The booklet’s text didn’t load. Reload the page and try again.</Text>}</>;
}

/** The end of a hunt's details (`HuntSource`), whose code comes when it is first shown. */
export function LazyHuntSource(props: Props): JSX.Element {
  return (
    <Suspense fallback={<Skeleton h={80} radius="sm" />}>
      <HuntSource {...props} />
    </Suspense>
  );
}
