import { env } from './config/env.js';
import { backfillFingerprints } from './modules/collector/duplicates.js';
import { prisma } from './lib/prisma.js';
import { ensureStorageDirs } from './lib/storage.js';
import { initRealtime } from './lib/realtime.js';
import { createApp } from './app.js';

async function main() {
  await ensureStorageDirs();
  try {
    await prisma.$connect();
    // Background caption translations do not survive a restart: release captions left 'in progress'
    const stale = await prisma.contentPost.updateMany({ where: { captionStatus: 'PENDING' }, data: { captionStatus: 'NONE' } });
    await prisma.contentPost.updateMany({ where: { wpStatus: { in: ['PENDING', 'QUEUED'] } }, data: { wpStatus: 'FAILED', wpError: 'Interrupted by a server restart. Click Retry to publish it.' } });
    if (stale.count) console.log(`↺ ${stale.count} caption(s) were waiting for translation: open the post to translate them`);
  } catch (err) {
    console.error('❌ Cannot connect to PostgreSQL. Start it with `npm run db:local` (or docker compose up -d).');
    console.error((err as Error).message);
    process.exit(1);
  }

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    console.log(`✅ API listening on http://localhost:${env.PORT}`);
    console.log('   Translator: Chrome built-in translator (runs in the browser)');
    // Fingerprints for duplicate detection, for posts stored before it existed (runs in the background)
    backfillFingerprints()
      .then((r) => r.posts + r.images && console.log(`   Duplicate check: fingerprinted ${r.posts} caption(s), ${r.images} image(s)`))
      .catch((err) => console.warn('Fingerprint backfill failed:', (err as Error).message));
  });
  // Real-time notices to the open app pages (socket.io on /socket.io)
  initRealtime(server);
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
