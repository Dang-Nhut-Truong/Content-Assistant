/** First-time setup: creates backend/.env from .env.example with a random JWT secret. */
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const example = resolve(root, 'backend/.env.example');
const target = resolve(root, 'backend/.env');

if (existsSync(target)) {
  console.log('backend/.env already exists - leaving it untouched.');
} else {
  copyFileSync(example, target);
  const secret = randomBytes(48).toString('hex');
  writeFileSync(target, readFileSync(target, 'utf8').replace('change-me-to-a-long-random-string', secret));
  console.log('Created backend/.env with a random JWT_SECRET.');
  console.log('Edit ADMIN_EMAIL / ADMIN_PASSWORD and add an AI provider key before first use.');
}
