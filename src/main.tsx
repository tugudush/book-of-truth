import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { AppLayout } from './app/layout/AppLayout.tsx';
import { BookmarksPage } from './app/routes/BookmarksPage.tsx';
import { HomePage } from './app/routes/HomePage.tsx';
import { NotesPage } from './app/routes/NotesPage.tsx';
import { MessagePage } from './app/routes/MessagePage.tsx';
import { NotFoundPage } from './app/routes/NotFoundPage.tsx';
import { ResourcePage } from './app/routes/ResourcePage.tsx';
import { ResourcesPage } from './app/routes/ResourcesPage.tsx';
import { SearchPage } from './app/routes/SearchPage.tsx';
import { SectionPage } from './app/routes/SectionPage.tsx';
import { ArchiveProvider } from './providers/ArchiveProvider.tsx';
import { BookmarksProvider } from './providers/BookmarksProvider.tsx';
import { SpeechProvider } from './providers/SpeechProvider.tsx';
import { ThemeProvider } from './providers/ThemeProvider.tsx';
import './styles/global.css';

function AppShell() {
  return (
    <ThemeProvider>
      <BookmarksProvider>
        <ArchiveProvider>
          <SpeechProvider>
            <AppLayout />
          </SpeechProvider>
        </ArchiveProvider>
      </BookmarksProvider>
    </ThemeProvider>
  );
}

const base = import.meta.env.BASE_URL;
const basename = base === '/' ? '/' : base.replace(/\/$/, '');

const router = createBrowserRouter(
  [
    {
      element: <AppShell />,
      children: [
        { index: true, element: <HomePage /> },
        { path: 'search', element: <SearchPage /> },
        { path: 'bookmarks', element: <BookmarksPage /> },
        { path: 'notes', element: <NotesPage /> },
        { path: 'resources', element: <ResourcesPage /> },
        { path: 'resources/:slug', element: <ResourcePage /> },
        { path: 'pages/:slug', element: <MessagePage /> },
        { path: ':section', element: <SectionPage /> },
        { path: '*', element: <NotFoundPage /> },
      ],
    },
  ],
  { basename }
);

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>
  );
}
