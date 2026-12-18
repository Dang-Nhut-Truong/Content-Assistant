import { facebookOembedIntegration } from './facebook-oembed.integration.js';
import { manualIntegration } from './manual.integration.js';
import type { CollectorIntegration } from './types.js';

export const integrations: CollectorIntegration[] = [manualIntegration, facebookOembedIntegration];

export function availableIntegrations() {
  return integrations.map((i) => ({ id: i.id, name: i.name, description: i.description, available: i.isAvailable() }));
}

export type { CollectorIntegration, UrlPreview } from './types.js';
