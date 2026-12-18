import { createHash } from 'node:crypto';
import sharp from 'sharp';

/**
 * Fingerprints used to recognise a post that was collected before, even when it comes back under
 * another URL: the caption text and the images (perceptual hash, so a re-compressed or resized
 * copy of the same picture still matches).
 */

/** Captions shorter than this (after normalising) are too generic to compare. */
const MIN_CAPTION_CHARS = 30;
/** Images whose hashes differ in at most this many of 64 bits are treated as the same picture. */
export const IMAGE_MATCH_BITS = 4;

/** Lowercase letters and digits only: ignores emoji, punctuation, spacing, links and "See more". */
export function normalizeCaption(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function captionHash(text: string | null | undefined): string | null {
  const norm = normalizeCaption(text ?? '');
  if (norm.length < MIN_CAPTION_CHARS) return null;
  return createHash('sha256').update(norm).digest('hex');
}

/** 64-bit difference hash (dHash) as 16 hex characters, or null when the file is not a readable image. */
export async function imageHash(input: string | Buffer): Promise<string | null> {
  try {
    const pixels = await sharp(input).rotate().grayscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer();
    let bits = 0n;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        bits = (bits << 1n) | (pixels[y * 9 + x] > pixels[y * 9 + x + 1] ? 1n : 0n);
      }
    }
    return bits.toString(16).padStart(16, '0');
  } catch {
    return null;
  }
}

/** A plain or almost plain picture (blank, one colour) has no detail to compare: never a match. */
export function isInformativeHash(hash: string): boolean {
  const ones = hammingDistance(hash, '0000000000000000');
  return ones >= 6 && ones <= 58;
}

export function hammingDistance(a: string, b: string): number {
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let n = 0;
  while (x) {
    n += Number(x & 1n);
    x >>= 1n;
  }
  return n;
}
