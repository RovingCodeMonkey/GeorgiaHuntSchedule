import '@mantine/core/styles/Code.layer.css';
import {
  Button,
  Code,
  Group,
  List,
  Paper,
  SegmentedControl,
  Stack,
  Text,
  Title,
  VisuallyHidden,
} from '@mantine/core';
import { IconCheck, IconCopy } from '@tabler/icons-react';
import { useId, useRef, useState, type JSX } from 'react';
import { SEARCH_LINK } from '../app/addresses';
import { AnchorLink } from '../components/AnchorLink';
import { countUse } from '../stats/count';
import { claudeInstallUrl } from './prompts';

/** Update this date after verifying assistant connection steps during the yearly booklet import. */
export const CONNECT_STEPS_CHECKED = '2026-12-24';

type AssistantTab = 'claude' | 'gpt' | 'other';

const TABS: { value: AssistantTab; label: string }[] = [
  { value: 'claude', label: 'Claude' },
  { value: 'gpt', label: 'ChatGPT' },
  { value: 'other', label: 'Other' },
];

function AddressCopyRow({ assistantUrl }: { readonly assistantUrl: string }): JSX.Element {
  const codeRef = useRef<HTMLElement>(null);
  const [copy, setCopy] = useState<'copied' | 'failed' | null>(null);

  const copyAddress = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(assistantUrl);
      setCopy('copied');
    } catch {
      if (codeRef.current) window.getSelection()?.selectAllChildren(codeRef.current);
      setCopy('failed');
    }
  };

  return (
    <Stack gap="xs">
      <Group gap="xs" wrap="nowrap" align="center">
        <Code ref={codeRef} p="xs" style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
          {assistantUrl}
        </Code>
        <Button
          variant="default"
          mih={44}
          leftSection={copy === 'copied' ? <IconCheck size={16} /> : <IconCopy size={16} />}
          onClick={() => {
            void copyAddress();
          }}
        >
          {copy === 'copied' ? 'Copied' : 'Copy'}
        </Button>
      </Group>
      <VisuallyHidden role="status">{copy === 'copied' ? 'Address copied' : ''}</VisuallyHidden>
      {copy === 'failed' && (
        <Text size="sm" c="red" role="alert">
          The address couldn't be copied. It is selected above, so you can copy it yourself.
        </Text>
      )}
    </Stack>
  );
}

/** Section 1 of `/ai-assistant`: connection instructions and install link for supported assistants. */
export function ConnectSection({ assistantUrl }: { readonly assistantUrl: string }): JSX.Element {
  const [tab, setTab] = useState<AssistantTab>('claude');
  const headingId = useId();

  return (
    <Paper withBorder radius="md" p="md" component="section" aria-labelledby={headingId}>
      <Stack gap="sm">
        <Title id={headingId} order={2} size="h3">
          1. Connect it once
        </Title>
        <div role="group" aria-label="Your assistant">
          <SegmentedControl
            fullWidth
            value={tab}
            onChange={(value) => {
              setTab(value);
            }}
            data={TABS}
          />
        </div>
        {tab === 'claude' && (
          <Stack gap="sm">
            <List type="ordered" spacing={6} size="sm">
              <List.Item>
                On a computer, press the button. Claude opens with this site's address filled in.
              </List.Item>
              <List.Item>
                Check that the address is ours, then choose <strong>Continue</strong> and <strong>Add</strong>.
              </List.Item>
              <List.Item>Start a new chat.</List.Item>
            </List>
            <Button
              component="a"
              href={claudeInstallUrl(assistantUrl)}
              target="_blank"
              rel="noopener noreferrer"
              size="md"
              mih={48}
              onClick={() => {
                countUse((names) => names.ACTIONS.addToClaude);
              }}
            >
              Add to Claude
            </Button>
            <Text size="xs" c="dimmed">
              Works on every Claude plan. A free account can add one connection. Once added, it works in Claude's
              phone app too.
            </Text>
          </Stack>
        )}
        {tab === 'gpt' && (
          <Stack gap="sm">
            <Text size="sm">ChatGPT limits this by plan.</Text>
            <List spacing={6} size="sm">
              <List.Item>
                <strong>Business and Enterprise:</strong> an admin adds the address below, under Plugins, Add custom
                MCP server. In a chat, type @ and pick it.
              </List.Item>
              <List.Item>
                <strong>Pro:</strong> you can add it on the web to search and plan.
              </List.Item>
              <List.Item>
                <strong>Other plans:</strong> use a spreadsheet instead.
              </List.Item>
            </List>
            <AddressCopyRow assistantUrl={assistantUrl} />
            <AnchorLink {...SEARCH_LINK} fw={600} size="sm">
              Use a spreadsheet instead
            </AnchorLink>
          </Stack>
        )}
        {tab === 'other' && (
          <Stack gap="sm">
            <Text size="sm">
              If your assistant accepts a remote MCP server, give it this address. No sign-in is needed to search and
              plan.
            </Text>
            <AddressCopyRow assistantUrl={assistantUrl} />
            <Text size="sm">If it doesn't, download your search as a spreadsheet and attach it to the chat.</Text>
            <AnchorLink {...SEARCH_LINK} fw={600} size="sm">
              Use a spreadsheet instead
            </AnchorLink>
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}
