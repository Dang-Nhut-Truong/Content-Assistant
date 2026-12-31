import { createBrowserRouter, Navigate } from 'react-router';
import { AppLayout } from '@/layouts/AppLayout';
import { LoginPage } from '@/pages/auth/LoginPage';
import { Spinner } from '@/components/ui';

// Pages are code-split: each route loads its own chunk on first visit.
const page = <T, K extends keyof T>(loader: () => Promise<T>, name: K) => async () => ({
  Component: (await loader())[name] as React.ComponentType,
});

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <AppLayout />,
    HydrateFallback: () => <Spinner />,
    children: [
      { index: true, element: <Navigate to="/posts" replace /> },
      { path: 'dashboard', lazy: page(() => import('@/pages/dashboard/DashboardPage'), 'DashboardPage') },
      { path: 'sources', lazy: page(() => import('@/pages/sources/SourcesPage'), 'SourcesPage') },
      { path: 'posts', lazy: page(() => import('@/pages/posts/PostsPage'), 'PostsPage') },
      { path: 'posts/new', lazy: page(() => import('@/pages/posts/CollectPostPage'), 'CollectPostPage') },
      { path: 'posts/:id', lazy: page(() => import('@/pages/posts/PostDetailPage'), 'PostDetailPage') },
      { path: 'translations', lazy: page(() => import('@/pages/translations/TranslationsPage'), 'TranslationsPage') },
      { path: 'translations/:postId', lazy: page(() => import('@/pages/translations/TranslationReviewPage'), 'TranslationReviewPage') },
      { path: 'videos', lazy: page(() => import('@/pages/videos/VideosPage'), 'VideosPage') },
      { path: 'videos/:postId', lazy: page(() => import('@/pages/videos/VideoWorkspacePage'), 'VideoWorkspacePage') },
      { path: 'articles', lazy: page(() => import('@/pages/articles/ArticlesPage'), 'ArticlesPage') },
      { path: 'articles/:id', lazy: page(() => import('@/pages/articles/ArticleEditorPage'), 'ArticleEditorPage') },
      { path: 'packages', lazy: page(() => import('@/pages/packages/PackagesPage'), 'PackagesPage') },
      { path: 'packages/:id', lazy: page(() => import('@/pages/packages/PackageDetailPage'), 'PackageDetailPage') },
      { path: 'facebook', lazy: page(() => import('@/pages/facebook/FacebookSchedulePage'), 'FacebookSchedulePage') },
      { path: 'gemini', lazy: page(() => import('@/pages/gemini/GeminiQueuePage'), 'GeminiQueuePage') },
      { path: 'wordpress', lazy: page(() => import('@/pages/wordpress/WordPressPublishPage'), 'WordPressPublishPage') },
      { path: 'history', lazy: page(() => import('@/pages/history/HistoryPage'), 'HistoryPage') },
      { path: 'assistant', lazy: page(() => import('@/pages/assistant/AssistantPage'), 'AssistantPage') },
      { path: 'settings', lazy: page(() => import('@/pages/settings/SettingsPage'), 'SettingsPage') },
      { path: '*', lazy: page(() => import('@/pages/NotFoundPage'), 'NotFoundPage') },
    ],
  },
]);
