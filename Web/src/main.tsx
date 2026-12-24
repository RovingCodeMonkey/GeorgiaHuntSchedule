import './app/mantineStyles';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { dropCanonicalOnUse } from './app/canonical';
import { createQueryClient } from './app/providers';
import { createAppRouter, loadFirstPage } from './app/router';
import { keepArrival } from './stats/count';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

dropCanonicalOnUse();
keepArrival();
const router = createAppRouter();
const queryClient = createQueryClient({ keepPublic: true });
const savedAnswers = import('./app/savedCopy').then(
  (saved) => saved.savedAnswersProvider(queryClient),
  () => undefined,
);
/** Without its file (a release just replaced it, or it hangs on a weak signal) the page works, and saves nothing. */
const SAVED_COPY_WAIT_MS = 2000;
const goOnWithout = (): Promise<undefined> =>
  new Promise((resolve) => {
    setTimeout(() => {
      resolve(undefined);
    }, SAVED_COPY_WAIT_MS);
  });
// Until then index.html's own first paint stays: React would replace it with an empty page while a lazy page loads.
// Not a top-level `await`: the lazy pages import from this file's chunk, so they would wait for each other for ever.
void loadFirstPage(router)
  .then(() => Promise.race([savedAnswers, goOnWithout()]))
  .then((SavedAnswers) => {
    createRoot(root).render(
      <StrictMode>
        <App router={router} queryClient={queryClient} SavedAnswers={SavedAnswers} />
      </StrictMode>,
    );
  });
