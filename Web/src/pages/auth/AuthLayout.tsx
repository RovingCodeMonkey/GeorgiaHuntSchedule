import { Center, Group, Paper, Stack, Text, Title } from '@mantine/core';
import { IconArrowLeft } from '@tabler/icons-react';
import type { JSX, ReactNode } from 'react';
import { SEARCH_LINK } from '../../app/addresses';
import { AnchorLink } from '../../components/AnchorLink';
import { MAIN_CONTENT_ID } from '../../components/layout/SkipLink';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';

/** Centred card for the sign-in, password and registration screens. */
export function AuthLayout({
  title,
  description,
  children,
}: {
  readonly title: string;
  readonly description?: ReactNode;
  readonly children: ReactNode;
}): JSX.Element {
  useDocumentTitle(title);
  return (
    <Center component="main" id={MAIN_CONTENT_ID} mih="100dvh" p="md">
      <Stack w="100%" maw={420} gap="md">
        <Text fw={700} c="dimmed" ta="center">
          Georgia Hunting Seasons
        </Text>
        <Paper withBorder shadow="sm" radius="md" p={{ base: 'md', sm: 'xl' }}>
          <Stack gap="md">
            <Stack gap={4}>
              <Title order={1} size="h3">
                {title}
              </Title>
              {description && (
                <Text size="sm" c="dimmed">
                  {description}
                </Text>
              )}
            </Stack>
            {children}
          </Stack>
        </Paper>
        <Group justify="center">
          <AnchorLink {...SEARCH_LINK} size="sm">
            <Group gap={4} component="span">
              <IconArrowLeft size={14} /> Back to hunt search
            </Group>
          </AnchorLink>
        </Group>
      </Stack>
    </Center>
  );
}
