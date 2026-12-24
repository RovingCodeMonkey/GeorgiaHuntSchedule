import { nameList, type DueAnswer } from '@ga-hunts/api/trip-events';
import { Alert, Button, Center, Loader, Stack, Text } from '@mantine/core';
import { IconAlertCircle, IconCircleCheck } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useLocation } from '@tanstack/react-router';
import { useRef, useState, type JSX } from 'react';
import { api, ApiError, unwrap } from '../../api/client';
import { AnchorLink } from '../../components/AnchorLink';
import { AnswerButtons, CallForHelp } from '../../components/trips/LatePanels';
import { answeredWords, backWords, saidWords } from '../../trips/core/late';
import { newClientId } from '../../trips/useCheckIn';
import { AuthLayout } from '../auth/AuthLayout';

/** What the server says about a key that is wrong, old, or of a question that is over. */
const isStopped = (error: unknown): boolean => error instanceof ApiError && error.status === 404;

/**
 * "Are you back?" from its email (`/t/answer#<key>`), without signing in. The key is after the #, so it reaches no server log,
 * and goes to the API in a body. Opening the page answers nothing: mail programs open links.
 */
export function AnswerPage(): JSX.Element {
  const key = useLocation({ select: (l) => l.hash });
  return <Answer key={key} linkKey={key} />;
}

function Answer({ linkKey }: { readonly linkKey: string }): JSX.Element {
  const [now] = useState(() => new Date());
  const [busy, setBusy] = useState<DueAnswer | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [done, setDone] = useState<{ readonly answer: DueAnswer; readonly backBy: string | null } | null>(null);
  /** Trying again after a failure sends the same answer: "1 more hour" is an hour from the first tap. */
  const tried = useRef<{ answer: DueAnswer; client_id: string; at: string } | null>(null);
  const asked = useQuery({
    queryKey: ['trip-answer', linkKey],
    queryFn: () => unwrap(api.answers.look.$post({ json: { key: linkKey } })),
    enabled: linkKey !== '' && done === null,
    retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
    staleTime: Infinity,
    gcTime: 0,
  });

  const send = async (answer: DueAnswer): Promise<void> => {
    if (tried.current?.answer !== answer) {
      tried.current = { answer, client_id: newClientId(), at: new Date().toISOString() };
    }
    setBusy(answer);
    setFailed(null);
    try {
      const saved = await unwrap(
        api.answers.$post({ json: { key: linkKey, ...tried.current, sent_at: new Date().toISOString() } }),
      );
      setDone({ answer: saved.answered, backBy: saved.back_by });
    } catch (error) {
      setFailed(error);
    }
    setBusy(null);
  };

  if (linkKey === '' || isStopped(asked.error) || isStopped(failed)) {
    return (
      <AuthLayout title="This link has stopped working">
        <Text size="sm">
          It works once, and only until the question is over. Sign in and open your trip to check in.
        </Text>
        <CallForHelp />
        <AnchorLink to="/trips">Your trips</AnchorLink>
      </AuthLayout>
    );
  }
  if (asked.data === undefined) {
    return (
      <AuthLayout title="Are you OK?">
        {asked.error ? (
          <Alert color="red" icon={<IconAlertCircle size={18} />} role="alert">
            <Stack gap="xs" align="flex-start">
              Could not load the question. Check your signal, then try again.
              <Button variant="default" onClick={() => void asked.refetch()}>
                Try again
              </Button>
            </Stack>
          </Alert>
        ) : (
          <Center>
            <Loader role="status" aria-label="Loading the question" />
          </Center>
        )}
        <CallForHelp />
      </AuthLayout>
    );
  }

  const { question, others } = asked.data;
  const who = nameList(others);
  if (done) {
    return (
      <AuthLayout title="Thanks for answering">
        <Alert color="green" icon={<IconCircleCheck size={18} />} role="status">
          {answeredWords(done.answer, question, done.backBy, new Date())}
          {others.length > 0 && ` ${who} can see it.`}
        </Alert>
        <CallForHelp />
        <AnchorLink to="/trips">Your trips</AnchorLink>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout
      title={
        question.step > 1 ? 'You’re overdue. Are you OK?' : question.what === 'home' ? 'Are you home?' : 'Are you back?'
      }
      description={saidWords(question, now)}
    >
      {failed !== null && (
        <Alert color="red" icon={<IconAlertCircle size={18} />} role="alert">
          {failed instanceof ApiError && failed.status < 500
            ? failed.message
            : 'That didn’t go out. Check your signal, then tap again.'}
        </Alert>
      )}
      <AnswerButtons
        back={backWords(question)}
        later="1 more hour"
        notGoing={question.can_say_not_going}
        busy={busy}
        onAnswer={(answer) => void send(answer)}
      />
      {others.length > 0 && <Text size="sm">{who} can see your answer.</Text>}
      <CallForHelp />
    </AuthLayout>
  );
}
