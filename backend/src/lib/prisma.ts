import { PrismaClient } from '@prisma/client';
import { isProd } from '../config/env.js';
import { currentWorkspace, SCOPED_MODELS } from './workspace.js';

const base = new PrismaClient({
  log: isProd ? ['error'] : ['warn', 'error'],
});

type Data = Record<string, unknown>;
const isObj = (v: unknown): v is Data => !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);

/** Puts the workspace on a row to create, and on the rows it creates inside (e.g. a post's images). */
function stamp(data: unknown, ws: string, top = true): unknown {
  if (Array.isArray(data)) return data.map((d) => stamp(d, ws, top));
  if (!isObj(data)) return data;
  // An update keeps its own row as it is (only the rows it creates inside get the workspace)
  const out: Data = top ? { workspaceId: ws, ...data } : { ...data };
  for (const [k, v] of Object.entries(data)) {
    if (!isObj(v)) continue;
    if ('create' in v) out[k] = { ...v, create: stamp(v.create, ws) };
    if ('createMany' in v && isObj(v.createMany)) out[k] = { ...v, createMany: { ...v.createMany, data: stamp(v.createMany.data, ws) } };
  }
  return out;
}

const READS_AND_WRITES = new Set([
  'findUnique', 'findUniqueOrThrow', 'findFirst', 'findFirstOrThrow', 'findMany',
  'count', 'aggregate', 'groupBy', 'update', 'updateMany', 'updateManyAndReturn', 'delete', 'deleteMany',
]);

/**
 * The database client. In a workspace (see lib/workspace.ts) every query of a workspace model only
 * sees that workspace's rows, and every row created gets the workspace.
 */
export const prisma = base.$extends({
  name: 'workspace',
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        const ws = currentWorkspace();
        if (!ws || !SCOPED_MODELS.has(model)) return query(args);
        const a = { ...(args as Data) };
        if (operation === 'create') a.data = stamp(a.data, ws);
        else if (operation === 'createMany' || operation === 'createManyAndReturn') a.data = stamp(a.data, ws);
        else if (operation === 'upsert') {
          a.where = { ...(a.where as Data), workspaceId: ws };
          a.create = stamp(a.create, ws);
          a.update = stamp(a.update, ws, false);
        } else if (READS_AND_WRITES.has(operation)) {
          a.where = { ...((a.where as Data) ?? {}), workspaceId: ws };
          // Rows created inside an update (e.g. new images of a post) get the workspace too
          if (operation.startsWith('update') && a.data) a.data = stamp(a.data, ws, false);
        }
        return query(a as typeof args);
      },
    },
  },
});

export type Db = typeof prisma;
