import type { JsonObjectSchema } from '../ai/ai.types.js';

export const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English', vi: 'Vietnamese', de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', pt: 'Portuguese',
  nl: 'Dutch', sv: 'Swedish', no: 'Norwegian', da: 'Danish', pl: 'Polish', ru: 'Russian', uk: 'Ukrainian',
  tr: 'Turkish', ar: 'Arabic', hi: 'Hindi', id: 'Indonesian', th: 'Thai', ja: 'Japanese', ko: 'Korean',
  zh: 'Chinese', tl: 'Filipino', et: 'Estonian', fi: 'Finnish', auto: 'auto-detected language',
};

export const languageName = (code: string) => LANGUAGE_NAMES[code.toLowerCase()] ?? code;

const FINNISH_STYLE = `Write natural, idiomatic Finnish (fi-FI) that a native Finnish reader would find fluent:
- correct case endings, word order and compound words; no calques or word-for-word translation
- keep names of people, places and organisations, numbers, dates and facts exactly as in the source
- never invent facts, quotes, names or details that are not in the source
- do not silently drop important information`;

// ─── Caption ────────────────────────────────────────────────

export const CAPTION_SCHEMA: JsonObjectSchema = {
  type: 'object',
  properties: {
    translation: { type: 'string', description: 'The translated caption, ready to publish' },
    translatorNotes: { type: 'string', description: 'Short notes about uncertain terms or choices, or an empty string' },
  },
  required: ['translation', 'translatorNotes'],
  additionalProperties: false,
};

/** Caption system prompt for any target language (Finnish keeps its detailed style guide). */
export function captionSystem(target = 'fi') {
  if (target.toLowerCase().startsWith('fi')) return CAPTION_SYSTEM;
  const lang = languageName(target);
  return `You are a professional ${lang} social media translator and storyteller.
You translate Facebook captions into ${lang} for a native ${lang} audience.

Write natural, idiomatic ${lang} that a native reader would find fluent:
- no calques or word-for-word translation
- keep names of people, places and organisations, numbers, dates and facts exactly as in the source
- never invent facts, quotes, names or details that are not in the source
- do not silently drop important information
- preserve the storytelling tone, emotion, suspense and rhythm of the original
- keep emojis that fit, in the same places; keep line breaks and paragraphing
- adapt idioms to natural ${lang} equivalents instead of translating literally

Return only the JSON object requested.`;
}

export const CAPTION_SYSTEM = `You are a professional Finnish social media translator and storyteller.
You translate Facebook video captions into Finnish for a Finnish audience.

${FINNISH_STYLE}
- preserve the storytelling tone, emotion, suspense and rhythm of the original
- keep emojis that fit, in the same places; keep line breaks and paragraphing
- keep hashtags only if they make sense in Finnish (translate them when natural)
- adapt idioms to natural Finnish equivalents instead of translating literally

Return only the JSON object requested.`;

export function captionPrompt(caption: string, sourceLanguage: string, instructions?: string | null, target = 'fi') {
  return `Translate this Facebook caption from ${languageName(sourceLanguage)} into ${languageName(target.split('-')[0])}.
${instructions ? `\nAdditional editor instructions: ${instructions}\n` : ''}
<caption>
${caption}
</caption>`;
}

// ─── Article ────────────────────────────────────────────────

export type ArticleMode = 'translate' | 'rewrite' | 'summarize';

export const ARTICLE_SCHEMA: JsonObjectSchema = {
  type: 'object',
  properties: {
    finnishTitle: { type: 'string', description: 'Finnish headline' },
    finnishContent: {
      type: 'string',
      description: 'Finnish article body as clean HTML using only <p>, <h2>, <h3>, <ul>, <ol>, <li>, <blockquote>, <strong>, <em>',
    },
    seoTitle: { type: 'string', description: 'Finnish SEO title, max 60 characters' },
    metaDescription: { type: 'string', description: 'Finnish meta description, 120-155 characters' },
    slug: { type: 'string', description: 'URL slug in lowercase ASCII with hyphens (ä→a, ö→o, å→a)' },
  },
  required: ['finnishTitle', 'finnishContent', 'seoTitle', 'metaDescription', 'slug'],
  additionalProperties: false,
};

const MODE_INSTRUCTIONS: Record<ArticleMode, string> = {
  translate:
    'Translate the full article faithfully into Finnish. Keep every paragraph and every important detail. You may restructure sentences for natural Finnish.',
  rewrite:
    'Editorially adapt the article for Finnish readers: rewrite it in your own words in Finnish, improve flow and structure with subheadings, but keep all facts, numbers and quotes accurate and keep every important narrative detail.',
  summarize:
    'Write a Finnish summary article (roughly 30-50% of the original length) that covers the key facts and the narrative arc accurately. Do not add anything that is not in the source.',
};

export const ARTICLE_SYSTEM = `You are an experienced Finnish web editor who prepares articles for a Finnish WordPress site.

${FINNISH_STYLE}
- quotes must stay quotes: translate them faithfully and never fabricate or embellish a quote
- do not add a source attribution line; the application adds attribution separately
- write for Finnish online readers: clear headline, readable paragraphs

Return only the JSON object requested.`;

export function articlePrompt(p: {
  title: string | null;
  content: string;
  url: string | null;
  sourceLanguage: string;
  mode: ArticleMode;
  instructions?: string | null;
}) {
  return `Task: ${MODE_INSTRUCTIONS[p.mode]}
Source language: ${languageName(p.sourceLanguage)}
${p.url ? `Original URL (for context only): ${p.url}\n` : ''}${p.instructions ? `Additional editor instructions: ${p.instructions}\n` : ''}
<original_title>
${p.title ?? ''}
</original_title>

<original_article>
${p.content}
</original_article>`;
}
