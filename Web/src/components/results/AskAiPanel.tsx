import { Alert, Button, List, Modal, Paper, Stack, Text, VisuallyHidden } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconCheck, IconCopy, IconDownload } from '@tabler/icons-react';
import { useRef, useState, type JSX } from 'react';
import { searchPrompt, type SearchPromptFacts } from '../../assistant/prompts';
import { countLabel } from '../../search/format';
import type { ApiSearchBody } from '../../search/request';
import type { SearchState } from '../../search/schema';
import { QueryErrorAlert } from '../QueryErrorAlert';
import { useExportDownload } from './useExportDownload';

/** Above this many hunts, assistants skip rows of the file. */
const MANY_HUNTS = 500;

export interface AskAiPanelProps {
  readonly search: SearchState;
  /** The request behind the results: the file holds its hunts. */
  readonly body: ApiSearchBody;
  readonly facts: Omit<SearchPromptFacts, 'hasDistance'>;
  readonly onClose: () => void;
}

/**
 * "Ask an AI about these hunts": download the hunts, attach the file to a chat, paste the prompt. Works with any
 * assistant that reads files. Its own module, loaded when first opened.
 */
export default function AskAiPanel({ search, body, facts, onClose }: AskAiPanelProps): JSX.Element {
  const phone = useMediaQuery('(max-width: 36em)');
  const download = useExportDownload();
  const promptRef = useRef<HTMLParagraphElement>(null);
  const [copy, setCopy] = useState<'copied' | 'failed' | null>(null);
  const hasDistance = body.lat !== undefined;
  const prompt = searchPrompt(search, { ...facts, hasDistance });
  const hunts = countLabel(facts.hunts, 'hunt');

  const copyPrompt = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopy('copied');
    } catch {
      // Refused, or no clipboard (a page without HTTPS): select it, ready to copy by hand.
      if (promptRef.current) window.getSelection()?.selectAllChildren(promptRef.current);
      setCopy('failed');
    }
  };

  return (
    <Modal
      opened
      onClose={onClose}
      title="Ask an AI about these hunts"
      fullScreen={phone}
      centered
      closeButtonProps={{ 'aria-label': 'Close' }}
    >
      <Stack gap="md">
        {facts.hunts > MANY_HUNTS && (
          <Alert color="yellow" p="xs">
            {hunts} is a lot for an assistant to read, and it may miss some. Narrow the search first, by animal, dates
            or distance.
          </Alert>
        )}
        <List
          type="ordered"
          spacing="md"
          styles={{ itemWrapper: { display: 'block' }, itemLabel: { display: 'block' } }}
        >
          <List.Item>
            Download the {hunts}.
            <Button
              variant="default"
              fullWidth
              mt="xs"
              leftSection={download.isSuccess ? <IconCheck size={16} /> : <IconDownload size={16} />}
              loading={download.isPending}
              onClick={() => {
                // CSV: every assistant reads it, and spreadsheets open it.
                download.mutate({ request: body, format: 'csv' });
              }}
            >
              {download.isSuccess ? 'Downloaded' : 'Download spreadsheet'}
            </Button>
          </List.Item>
          <List.Item>Attach the file to a new chat with any assistant.</List.Item>
          <List.Item>
            Paste this prompt.
            <Paper bg="var(--mantine-color-default-hover)" p="sm" mt="xs">
              <Text ref={promptRef} size="sm" style={{ overflowWrap: 'anywhere' }}>
                {prompt}
              </Text>
            </Paper>
          </List.Item>
        </List>
        {download.error && (
          <QueryErrorAlert
            title="Download failed"
            error={download.error}
            onRetry={() => {
              download.mutate(download.variables);
            }}
          />
        )}
        <Button
          size="md"
          leftSection={copy === 'copied' ? <IconCheck size={18} /> : <IconCopy size={18} />}
          onClick={() => {
            void copyPrompt();
          }}
        >
          {copy === 'copied' ? 'Copied. Paste it in your chat' : 'Copy prompt'}
        </Button>
        <VisuallyHidden role="status">
          {copy === 'copied' ? 'Prompt copied' : download.isSuccess ? 'Hunts downloaded' : ''}
        </VisuallyHidden>
        {copy === 'failed' && (
          <Text size="sm" c="red" role="alert">
            The prompt couldn't be copied. It is selected above, so you can copy it yourself.
          </Text>
        )}
        <Text size="sm" c="dimmed">
          This way the assistant can't send a plan back here. Mark the hunts you like as Going or Interested yourself.
          {hasDistance &&
            " Your location isn't in the prompt or the file, but the file has each hunt's distance from about where you are."}
        </Text>
      </Stack>
    </Modal>
  );
}
