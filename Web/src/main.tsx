import './app/mantineStyles';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { dropCanonicalOnUse } from './app/canonical';
import { createQueryClient } from './app/providers';
import { createAppRouter, loadFirstPage } from './app/router';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

dropCanonicalOnUse();
const router = createAppRouter();
const queryClient = createQueryClient({ keepPublic: true });
// Without its file (a release just replaced it) the page works, and saves nothing.
const savedAnswers = import('./app/savedCopy').then(
  (saved) => saved.savedAnswersProvider(queryClient),
  () => undefined,
);
// Until then index.html's own first paint stays: React would replace it with an empty page while a lazy page loads.
// Not a top-level `await`: the lazy pages import from this file's chunk, so they would wait for each other for ever.
void Promise.all([savedAnswers, loadFirstPage(router)]).then(([SavedAnswers]) => {
  createRoot(root).render(
    <StrictMode>
      <App router={router} queryClient={queryClient} SavedAnswers={SavedAnswers} />
    </StrictMode>,
  );
});
