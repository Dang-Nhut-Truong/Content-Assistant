// Types mirroring the backend API responses.

export type WorkflowStatus =
  | 'NEW'
  | 'COLLECTED'
  | 'CAPTION_TRANSLATION_PENDING'
  | 'CAPTION_TRANSLATED'
  | 'VIDEO_PENDING'
  | 'VIDEO_READY'
  | 'ARTICLE_PENDING'
  | 'ARTICLE_TRANSLATED'
  | 'ARTICLE_APPROVED'
  | 'PACKAGE_READY'
  | 'COMPLETED'
  | 'FAILED';

export type CaptionStatus = 'NONE' | 'PENDING' | 'TRANSLATED' | 'APPROVED' | 'FAILED';
export type TranslationStatus = 'DRAFT' | 'APPROVED' | 'REJECTED' | 'FAILED';
export type VideoStatus = 'PENDING' | 'GENERATING' | 'READY' | 'FAILED';
export type ArticleStatus = 'DRAFT' | 'TRANSLATING' | 'TRANSLATED' | 'APPROVED' | 'REJECTED' | 'FAILED';
export type PackageStatus = 'DRAFT' | 'READY' | 'COMPLETED';
export type UsagePermission = 'UNKNOWN' | 'PERMITTED' | 'SUMMARY_ONLY' | 'OWN_CONTENT' | 'NOT_PERMITTED';

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'EDITOR';
  workspaceId: string;
  /** The account space: each one has its own data */
  workspaceName?: string;
}

export interface Source {
  id: string;
  name: string;
  url: string;
  description: string | null;
  isActive: boolean;
  postCount: number;
  /** Photo walk marks: the next run goes on from here (see the Collect page). */
  walkHead: string | null;
  walkTail: string | null;
  walkDone: boolean;
  walkAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ContentImage {
  id: string;
  postId: string;
  originalName: string;
  storagePath: string;
  mimeType: string;
  size: number;
  position: number;
  url: string;
  createdAt: string;
}

export interface Translation {
  id: string;
  postId: string;
  articleId: string | null;
  kind: 'CAPTION' | 'ARTICLE';
  version: number;
  status: TranslationStatus;
  sourceLanguage: string;
  targetLanguage: string;
  mode: string;
  instructions: string | null;
  originalTitle: string | null;
  originalText: string;
  translatedTitle: string | null;
  translatedText: string | null;
  editedText: string | null;
  editedTitle: string | null;
  seoTitle: string | null;
  metaDescription: string | null;
  slug: string | null;
  provider: string;
  model: string;
  error: string | null;
  /** Set when the result looks incomplete. */
  warning: string | null;
  durationMs: number | null;
  reviewedAt: string | null;
  createdAt: string;
  translatorNotes?: string;
}

export interface PromptTemplate {
  id: string;
  name: string;
  description: string | null;
  category: string;
  prompt: string;
  isDefault: boolean;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface GeneratedVideo {
  id: string;
  postId: string;
  imageId: string | null;
  templateId: string | null;
  template?: { id: string; name: string } | null;
  image?: ContentImage | null;
  prompt: string;
  status: VideoStatus;
  tool: string;
  /** Made automatically on Google Flow by the Chrome extension. */
  auto?: boolean;
  runId?: string | null;
  originalName: string | null;
  storagePath: string | null;
  url: string | null;
  mimeType: string | null;
  size: number | null;
  durationSec: number | null;
  width: number | null;
  height: number | null;
  notes: string | null;
  error: string | null;
  isSelected: boolean;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface Article {
  id: string;
  postId: string;
  originalUrl: string | null;
  originalTitle: string | null;
  originalContent: string | null;
  sourceName: string | null;
  usagePermission: UsagePermission;
  finnishTitle: string | null;
  finnishContent: string | null;
  seoTitle: string | null;
  metaDescription: string | null;
  slug: string | null;
  categories: string[];
  tags: string[];
  attribution: string | null;
  featuredImageId: string | null;
  featuredImage: ContentImage | null;
  status: ArticleStatus;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ArticleDetail extends Article {
  post: {
    id: string;
    originalCaption: string;
    originalLanguage: string;
    articleUrl: string | null;
    postUrl: string | null;
    status: WorkflowStatus;
    source: { name: string } | null;
    images: ContentImage[];
  };
  translations: Translation[];
}

export interface ContentPackage {
  id: string;
  postId: string;
  videoId: string | null;
  captionFi: string | null;
  articleTitleFi: string | null;
  articleContentFi: string | null;
  facebookPostUrl: string | null;
  articleUrl: string | null;
  translationStatus: string;
  videoStatus: string;
  articleStatus: string;
  status: PackageStatus;
  completedAt: string | null;
  lastExportedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HistoryEntry {
  id: string;
  postId: string | null;
  entityType: string;
  entityId: string | null;
  action: string;
  fromStatus: WorkflowStatus | null;
  toStatus: WorkflowStatus | null;
  message: string | null;
  metadata: unknown;
  success: boolean;
  createdAt: string;
  user?: { id?: string; name: string } | null;
  post?: { id: string; originalCaption: string } | null;
}

export interface PostListItem {
  id: string;
  sourceId: string | null;
  source: { id: string; name: string } | null;
  postUrl: string | null;
  originalCaption: string;
  originalLanguage: string;
  finalCaption: string | null;
  /** Newest usable caption translation (any language). */
  translatedCaption: string | null;
  translatedLanguage: string | null;
  articleUrl: string | null;
  collectedAt: string;
  /** Last change; while the caption is PENDING this is when its translation was queued. */
  updatedAt: string;
  status: WorkflowStatus;
  captionStatus: CaptionStatus;
  lastError: string | null;
  thumbnail: string | null;
  imageCount: number;
  /** Automatic WordPress publishing of the article: QUEUED | PENDING | PUBLISHED | FAILED. */
  wpStatus: WpStatus | null;
  wpLink: string | null;
  wpError: string | null;
  videoCount: number;
  article: { id: string; status: ArticleStatus; finnishTitle: string | null } | null;
  package: { id: string; status: PackageStatus } | null;
}

export interface PostDetail {
  id: string;
  sourceId: string | null;
  source: Source | null;
  postUrl: string | null;
  originalCaption: string;
  originalLanguage: string;
  articleUrl: string | null;
  collectedAt: string;
  notes: string | null;
  collectionMethod: string;
  status: WorkflowStatus;
  lastError: string | null;
  captionStatus: CaptionStatus;
  finalCaption: string | null;
  captionApprovedAt: string | null;
  /** Automatic WordPress publishing of the article: QUEUED | PENDING | PUBLISHED | FAILED. */
  wpStatus: WpStatus | null;
  wpLink: string | null;
  wpError: string | null;
  /** Title of the saved translation (Republish publishes it again without translating). */
  wpTitle: string | null;
  wpSaved: boolean;
  createdAt: string;
  updatedAt: string;
  images: ContentImage[];
  videos: GeneratedVideo[];
  translations: Translation[];
  article: Article | null;
  package: ContentPackage | null;
  history: HistoryEntry[];
  /** Translation settings of the automatic run that collected the post. */
  collectSettings: { targetLanguage: string; translator: string; language: string } | null;
}

export interface UrlPreview {
  url: string;
  normalizedUrl: string;
  kind: 'post' | 'video' | 'reel' | 'photo' | 'page' | 'unknown';
  isFacebook: boolean;
  duplicateOf: { id: string; caption: string } | null;
  matchedSource: { id: string; name: string } | null;
  embedHtml: string | null;
  authorName: string | null;
  integrationsUsed: string[];
}

export interface Settings {
  translator: { id: 'browser'; label: string };
  database: string;
  storage: { maxImageSizeMb: number; maxVideoSizeMb: number };
  googleFlowUrl: string;
  collectorIntegrations: { id: string; name: string; description: string; available: boolean }[];
  environment: string;
}

export type CollectJobStatus = 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED' | 'CANCELLED';

export interface CollectJob {
  id: string;
  sourceId: string | null;
  source: { id: string; name: string } | null;
  pageUrl: string;
  requested: number;
  collected: number;
  skipped: number;
  autoTranslate: boolean;
  language: string;
  /** Language the captions and articles are translated into. */
  targetLanguage: string;
  status: CollectJobStatus;
  message: string | null;
  /** Background caption translation problem, e.g. the engine ran out of quota. */
  translationIssue: string | null;
  requireArticle: boolean;
  /** WordPress site the articles are published on, null = not published. */
  wpSiteId: string | null;
  published: { id: string; wpStatus: WpStatus | null; wpLink: string | null; wpError: string | null; articleUrl: string | null }[];
  postIds: string[];
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

// ─── WordPress publishing ─────────────────────────────────────

export type WpStatus = 'QUEUED' | 'PENDING' | 'PUBLISHED' | 'FAILED';

export interface WordPressSite {
  id: string;
  name: string;
  url: string;
  username: string;
  authMode: 'basic' | 'cookie' | null;
  wpUserName: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export interface WordPressCategory {
  id: number;
  name: string;
  parent: number;
}

export interface WordPressPublication {
  id: string;
  siteId: string;
  siteName: string;
  postId: string | null;
  sourceUrl: string | null;
  wpPostId: number;
  title: string;
  link: string;
  status: string;
  editUrl: string;
  createdAt: string;
}

export interface ExtractedArticle {
  url: string;
  title: string | null;
  description: string | null;
  siteName: string | null;
  imageUrl: string | null;
  content: string | null;
  wordCount: number;
}

// ─── Automatic videos on Google Flow ──────────────────────────
export interface VideoRun {
  id: string;
  status: 'RUNNING' | 'DONE' | 'FAILED' | 'STOPPED';
  message: string | null;
  made: number;
  failed: number;
  lastSeenAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface FlowVideoStatus {
  run: VideoRun | null;
  /** Videos waiting in the queue / being made right now. */
  pending: number;
  /** A collection that makes videos is still going (a run can be started again for it). */
  collecting?: boolean;
  generating: number;
}
