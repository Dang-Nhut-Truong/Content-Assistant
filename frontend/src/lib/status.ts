import type { WorkflowStatus } from '@/types';

export type Tone = 'slate' | 'blue' | 'amber' | 'green' | 'red' | 'violet' | 'cyan' | 'emerald';

export const WORKFLOW_META: Record<WorkflowStatus, { label: string; tone: Tone }> = {
  NEW: { label: 'New', tone: 'slate' },
  COLLECTED: { label: 'Collected', tone: 'slate' },
  CAPTION_TRANSLATION_PENDING: { label: 'Translating caption', tone: 'amber' },
  CAPTION_TRANSLATED: { label: 'Caption to review', tone: 'blue' },
  VIDEO_PENDING: { label: 'Video pending', tone: 'violet' },
  VIDEO_READY: { label: 'Video ready', tone: 'cyan' },
  ARTICLE_PENDING: { label: 'Article pending', tone: 'amber' },
  ARTICLE_TRANSLATED: { label: 'Article to review', tone: 'blue' },
  ARTICLE_APPROVED: { label: 'Article approved', tone: 'cyan' },
  PACKAGE_READY: { label: 'Package ready', tone: 'emerald' },
  COMPLETED: { label: 'Completed', tone: 'green' },
  FAILED: { label: 'Failed', tone: 'red' },
};

export const WORKFLOW_STATUSES = Object.keys(WORKFLOW_META) as WorkflowStatus[];

/** Generic status → tone mapping for track statuses (caption, video, article, package, translation). */
export function toneFor(status: string): Tone {
  switch (status) {
    case 'APPROVED':
    case 'READY':
    case 'COMPLETED':
      return 'green';
    case 'TRANSLATED':
    case 'DRAFT':
      return 'blue';
    case 'PENDING':
    case 'GENERATING':
    case 'TRANSLATING':
      return 'amber';
    case 'FAILED':
    case 'REJECTED':
    case 'NOT_PERMITTED':
      return 'red';
    case 'PERMITTED':
    case 'OWN_CONTENT':
      return 'emerald';
    case 'SUMMARY_ONLY':
      return 'violet';
    default:
      return 'slate';
  }
}

export const humanize = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
