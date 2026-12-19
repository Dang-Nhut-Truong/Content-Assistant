import { get, post } from '@/services/api';
import type { PostDetail } from '@/types';
import { translateInBrowser } from './browserTranslator';

/**
 * Reads a post's news article, translates it with Chrome's built-in translator in this page,
 * then hands the result to the backend to publish on WordPress.
 * Languages default to the ones of the run that collected the post.
 */
export async function translateAndPublish(
  postId: string,
  opts: { source?: string | null; target?: string | null; onStatus?: (status: string) => void } = {},
) {
  const { onStatus } = opts;
  let { source, target } = opts;
  if (!target) {
    const detail = await get<PostDetail>(`/posts/${postId}`);
    source = source ?? detail.collectSettings?.language ?? detail.originalLanguage;
    target = detail.collectSettings?.targetLanguage ?? 'fi';
  }
  onStatus?.('Reading the article…');
  const article = await get<{ title: string; content: string; sourceUrl: string }>(`/wordpress/posts/${postId}/article`);
  onStatus?.('Translating in Chrome…');
  const [title, content] = await translateInBrowser([article.title, article.content], {
    source: source ?? undefined,
    target,
    sample: article.content,
    onStatus,
  });
  onStatus?.('Publishing…');
  return post(`/wordpress/posts/${postId}/publish`, {
    translated: { title: title || content.split('\n')[0].slice(0, 200), content, sourceUrl: article.sourceUrl },
  });
}
