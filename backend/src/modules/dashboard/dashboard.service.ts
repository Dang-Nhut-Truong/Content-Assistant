import { prisma } from '../../lib/prisma.js';
import { WORKFLOW_ORDER } from '../workflow/workflow.status.js';

const startOfDay = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export async function dashboardStats(days = 14) {
  const today = startOfDay();
  const since = new Date(today);
  since.setDate(since.getDate() - (days - 1));

  const [
    totalPosts,
    activeSources,
    pendingCaption,
    pendingArticleTranslation,
    pendingVideos,
    pendingArticles,
    readyPackages,
    completedPackages,
    failed,
    collectedToday,
    completedToday,
    statusGroups,
    recentPosts,
    recentCompleted,
    recentActivity,
  ] = await Promise.all([
    prisma.contentPost.count(),
    prisma.source.count({ where: { isActive: true } }),
    prisma.contentPost.count({ where: { captionStatus: { in: ['NONE', 'PENDING', 'TRANSLATED', 'FAILED'] } } }),
    prisma.article.count({ where: { status: { in: ['DRAFT', 'TRANSLATING', 'TRANSLATED', 'REJECTED', 'FAILED'] } } }),
    prisma.contentPost.count({ where: { videos: { none: { status: 'READY' } } } }),
    prisma.article.count({ where: { status: { not: 'APPROVED' } } }),
    prisma.contentPackage.count({ where: { status: 'READY' } }),
    prisma.contentPackage.count({ where: { status: 'COMPLETED' } }),
    prisma.contentPost.count({ where: { status: 'FAILED' } }),
    prisma.contentPost.count({ where: { collectedAt: { gte: today } } }),
    prisma.contentPackage.count({ where: { completedAt: { gte: today } } }),
    prisma.contentPost.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.contentPost.findMany({ where: { collectedAt: { gte: since } }, select: { collectedAt: true } }),
    prisma.contentPackage.findMany({ where: { completedAt: { gte: since } }, select: { completedAt: true } }),
    prisma.workflowHistory.findMany({
      orderBy: { createdAt: 'desc' },
      take: 12,
      include: { user: { select: { name: true } } },
    }),
  ]);

  const counts = new Map(statusGroups.map((g) => [g.status, g._count._all]));
  const statusBreakdown = WORKFLOW_ORDER.map((status) => ({ status, count: counts.get(status) ?? 0 }));

  const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const daily = new Map<string, { date: string; collected: number; completed: number }>();
  for (let i = 0; i < days; i++) {
    const d = new Date(since);
    d.setDate(since.getDate() + i);
    daily.set(key(d), { date: key(d), collected: 0, completed: 0 });
  }
  for (const p of recentPosts) {
    const entry = daily.get(key(p.collectedAt));
    if (entry) entry.collected++;
  }
  for (const p of recentCompleted) {
    const entry = p.completedAt && daily.get(key(p.completedAt));
    if (entry) entry.completed++;
  }

  return {
    totals: {
      totalPosts,
      activeSources,
      pendingTranslations: pendingCaption + pendingArticleTranslation,
      pendingCaptionTranslations: pendingCaption,
      pendingVideos,
      pendingArticles,
      readyPackages,
      completedPackages,
      failed,
      collectedToday,
      completedToday,
    },
    statusBreakdown,
    daily: [...daily.values()],
    recentActivity,
  };
}
