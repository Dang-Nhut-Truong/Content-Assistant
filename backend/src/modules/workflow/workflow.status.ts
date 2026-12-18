import type { ArticleStatus, CaptionStatus, PackageStatus, VideoStatus, WorkflowStatus } from '@prisma/client';

export interface TrackState {
  captionStatus: CaptionStatus;
  videoStatuses: VideoStatus[];
  /** null when the post has no related article (article track is then skipped) */
  articleStatus: ArticleStatus | null;
  packageStatus: PackageStatus | null;
}

/**
 * Derives the headline workflow status from the independent tracks.
 * Order of the pipeline: caption → video → article → package → completed.
 * The first unfinished track decides the status; a failure on that track yields FAILED
 * (the work on the other tracks is untouched, and the failed step can be retried).
 */
export function deriveStatus(s: TrackState): WorkflowStatus {
  if (s.packageStatus === 'COMPLETED') return 'COMPLETED';

  switch (s.captionStatus) {
    case 'NONE':
      return 'COLLECTED';
    case 'PENDING':
      return 'CAPTION_TRANSLATION_PENDING';
    case 'FAILED':
      return 'FAILED';
    case 'TRANSLATED':
      return 'CAPTION_TRANSLATED';
    case 'APPROVED':
      break;
  }

  if (!s.videoStatuses.includes('READY')) {
    const latest = s.videoStatuses[0];
    return latest === 'FAILED' ? 'FAILED' : 'VIDEO_PENDING';
  }

  if (s.articleStatus !== null) {
    switch (s.articleStatus) {
      case 'DRAFT':
      case 'TRANSLATING':
      case 'REJECTED':
        return 'ARTICLE_PENDING';
      case 'FAILED':
        return 'FAILED';
      case 'TRANSLATED':
        return 'ARTICLE_TRANSLATED';
      case 'APPROVED':
        break;
    }
  }

  if (s.packageStatus === 'READY') return 'PACKAGE_READY';
  return s.articleStatus === 'APPROVED' ? 'ARTICLE_APPROVED' : 'VIDEO_READY';
}

export const WORKFLOW_ORDER: WorkflowStatus[] = [
  'NEW',
  'COLLECTED',
  'CAPTION_TRANSLATION_PENDING',
  'CAPTION_TRANSLATED',
  'VIDEO_PENDING',
  'VIDEO_READY',
  'ARTICLE_PENDING',
  'ARTICLE_TRANSLATED',
  'ARTICLE_APPROVED',
  'PACKAGE_READY',
  'COMPLETED',
  'FAILED',
];
