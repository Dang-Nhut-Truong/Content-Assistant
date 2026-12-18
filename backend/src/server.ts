import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { ensureStorageDirs } from './lib/storage.js';
import { createApp } from './app.js';
import { aiStatus } from './modules/ai/ai.service.js';

async function main() {
  await ensureStorageDirs();
  try {
    await prisma.$connect();
  } catch (err) {
    console.error('❌ Cannot connect to PostgreSQL. Start it with `npm run db:local` (or docker compose up -d).');
    console.error((err as Error).message);
    process.exit(1);
  }

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    const ai = aiStatus();
    console.log(`✅ API listening on http://localhost:${env.PORT}`);
    console.log(`   AI provider: ${ai.providerLabel} (${ai.model}) - ${ai.configured ? 'configured' : `NOT configured: set ${ai.credentialEnv}`}`);
  });
  // Long uploads (large videos) need generous timeouts
  server.requestTimeout = 30 * 60_000;

  const shutdown = async () => {
    server.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main();
