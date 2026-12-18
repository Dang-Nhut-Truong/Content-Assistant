import type { CollectorIntegration } from './types.js';

/** Always available: the user opens Facebook, copies the caption and uploads images. */
export const manualIntegration: CollectorIntegration = {
  id: 'manual',
  name: 'Browser-assisted manual collection',
  description:
    'Open the Facebook Page or post in your browser, copy the caption (or use the bookmarklet), and upload or paste the images.',
  isAvailable: () => true,
};
