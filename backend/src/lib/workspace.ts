import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * The workspace (account space) the current work belongs to. Every account sees only the data of its
 * own workspace: the database client adds the workspace to each query of the models listed in
 * SCOPED_MODELS (see lib/prisma.ts).
 *
 * It is set by requireAuth for app requests, by the extension routes from their job / run, and kept
 * across awaits, queues and background work started from there (AsyncLocalStorage).
 * Without one (server start-up tasks) queries are not limited to a workspace.
 */
const store = new AsyncLocalStorage<{ workspaceId: string }>();

export const currentWorkspace = (): string | undefined => store.getStore()?.workspaceId;

export function runInWorkspace<T>(workspaceId: string, fn: () => T): T {
  return store.run({ workspaceId }, fn);
}

/** The current workspace, for the few queries that must name it (compound keys). */
export function requireWorkspace(): string {
  const id = currentWorkspace();
  if (!id) throw new Error('No workspace for this action');
  return id;
}

/** Models that belong to a workspace (they have a workspaceId column). */
export const SCOPED_MODELS = new Set([
  'Source',
  'ContentPost',
  'ContentImage',
  'Translation',
  'PromptTemplate',
  'GeneratedVideo',
  'Article',
  'ContentPackage',
  'WorkflowHistory',
  'CollectJob',
  'WordPressSite',
  'WordPressPublication',
  'VideoRun',
  'FacebookPage',
  'FacebookSchedule',
  'AppSetting',
]);
