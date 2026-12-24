import './app/mantineStyles';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { dropCanonicalOnUse } from './app/canonical';
import { createQueryClient } from './app/providers';
import { createIdbPersister, PERSIST_MAX_AGE } from './app/queryPersist';
import { createAppRouter, loadFirstPage } from './app/router';
import { keepArrival } from './stats/count';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

dropCanonicalOnUse();
keepArrival();
const router = createAppRouter();
// Until then index.html's own first paint stays: React would replace it with an empty page while a lazy page loads.
// Not a top-level `await`: the lazy pages import from this file's chunk, so they would wait for each other for ever.
void loadFirstPage(router).then(() => {
  createRoot(root).render(
    <StrictMode>
      <App
        router={router}
        queryClient={createQueryClient({ publicGcTime: PERSIST_MAX_AGE })}
        persister={createIdbPersister()}
      />
    </StrictMode>,
  );
});
