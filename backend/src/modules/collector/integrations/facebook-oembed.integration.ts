import axios from 'axios';
import { env } from '../../../config/env.js';
import type { CollectorIntegration } from './types.js';

/**
 * Meta oEmbed (official, requires an app access token with the "oEmbed Read" feature).
 * It only returns embeddable HTML + author name for public posts - not captions or images.
 * See https://developers.facebook.com/docs/plugins/oembed
 */
export const facebookOembedIntegration: CollectorIntegration = {
  id: 'facebook-oembed',
  name: 'Meta oEmbed preview',
  description: 'Shows an official embedded preview of public posts. Requires FACEBOOK_OEMBED_ACCESS_TOKEN.',
  isAvailable: () => Boolean(env.FACEBOOK_OEMBED_ACCESS_TOKEN),
  async preview(url) {
    const endpoint = /\/videos?\/|\/reel\/|fb\.watch/.test(url) ? 'oembed_video' : 'oembed_post';
    const { data } = await axios.get(`https://graph.facebook.com/v21.0/${endpoint}`, {
      params: { url, access_token: env.FACEBOOK_OEMBED_ACCESS_TOKEN, omitscript: true, maxwidth: 500 },
      timeout: 10_000,
    });
    return { embedHtml: typeof data?.html === 'string' ? data.html : null, authorName: data?.author_name ?? null };
  },
};
