import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { createQueryClient } from './app/providers';
import { createIdbPersister, PERSIST_MAX_AGE } from './app/queryPersist';
import { createAppRouter } from './app/router';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <App
      router={createAppRouter()}
      queryClient={createQueryClient({ publicGcTime: PERSIST_MAX_AGE })}
      persister={createIdbPersister()}
    />
  </StrictMode>,
);
