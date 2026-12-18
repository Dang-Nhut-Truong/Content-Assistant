/**
 * A collector integration describes one *authorised* way of getting post data.
 * New integrations (e.g. Meta Graph API for Pages you manage) can be added here
 * without touching the rest of the collector.
 */
export interface CollectorIntegration {
  id: string;
  name: string;
  description: string;
  /** Whether the integration is usable with the current configuration. */
  isAvailable(): boolean;
  /** Optional: enrich a preview for a Facebook URL. Must only use supported, authorised APIs. */
  preview?(url: string): Promise<Partial<UrlPreview>>;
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
