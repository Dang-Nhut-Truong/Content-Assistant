/**
 * Seeds the initial admin user and starter Google Flow prompt templates.
 * Safe to run multiple times: existing records are never overwritten.
 * No fake content posts are created.
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { env } from '../src/config/env.js';

const prisma = new PrismaClient();

const TEMPLATES = [
  {
    name: 'Cinematic slow push-in',
    category: 'cinematic',
    isDefault: true,
    description: 'Gentle camera move that brings a still image to life without changing the subject.',
    prompt:
      'Animate this image as a cinematic shot. Slow, smooth camera push-in toward the main subject. Keep the people, faces, clothing and setting exactly as in the image. Subtle natural motion: hair and fabric moving slightly in the breeze, soft ambient light flicker. Photorealistic, 24fps film look, shallow depth of field. No text, no subtitles, no logos.',
  },
  {
    name: 'Emotional close-up',
    category: 'emotional',
    isDefault: false,
    description: 'For touching human stories - subtle facial expression and breathing.',
    prompt:
      'Bring this photo to life with subtle, emotional movement. The person breathes naturally, blinks slowly and their expression softens. Very slow handheld camera drift. Warm, soft lighting. Keep identity, age and appearance identical to the image. Realistic, intimate documentary style. No text overlays.',
  },
  {
    name: 'Animal / nature scene',
    category: 'nature',
    isDefault: false,
    description: 'Natural animal behaviour and environment motion.',
    prompt:
      'Animate this scene realistically. The animal moves naturally (small head turns, ear and tail movement, breathing). Leaves, grass and water move gently in the wind. Static or very slow panning camera. Natural daylight, high detail, true-to-life colours. Do not add extra animals or objects. No text.',
  },
  {
    name: 'Vertical social reel (9:16)',
    category: 'social',
    isDefault: false,
    description: 'Dynamic but faithful motion for vertical Facebook reels.',
    prompt:
      'Create a vertical 9:16 video from this image for a social media reel. Smooth parallax effect separating foreground and background, slow zoom, light natural motion in the scene. Keep every subject exactly as shown. Bright, crisp, realistic. 8 seconds. No captions, no watermark.',
  },
];

async function main() {
  // The first workspace (account space): the admin and its data
  const workspace = (await prisma.workspace.findFirst({ orderBy: { createdAt: 'asc' } })) ?? (await prisma.workspace.create({ data: { id: 'ws_main', name: 'Main workspace' } }));
  const email = env.ADMIN_EMAIL.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`• Admin user ${email} already exists (password unchanged)`);
  } else {
    await prisma.user.create({
      data: { email, name: env.ADMIN_NAME, role: 'ADMIN', workspaceId: workspace.id, passwordHash: await bcrypt.hash(env.ADMIN_PASSWORD, 12) },
    });
    console.log(`✓ Created admin user ${email}`);
  }

  const templateCount = await prisma.promptTemplate.count({ where: { workspaceId: workspace.id } });
  if (templateCount === 0) {
    await prisma.promptTemplate.createMany({ data: TEMPLATES.map((t) => ({ ...t, workspaceId: workspace.id })) });
    console.log(`✓ Created ${TEMPLATES.length} starter prompt templates`);
  } else {
    console.log(`• ${templateCount} prompt template(s) already exist - skipped`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
