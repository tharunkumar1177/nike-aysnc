/**
 * SHA-256 content identity over raw bytes, with no line-ending or encoding normalization.
 */
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { errorCode } from '../fsutil/atomicWrite';

/**
 * Returns the lowercase hex SHA-256 digest of a byte sequence.
 * @param data Bytes to hash.
 */
export function hashBytes(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/**
 * Returns the SHA-256 digest of a file's contents.
 * @param absPath Absolute file path.
 */
export async function hashFile(absPath: string): Promise<string> {
  return hashBytes(await fs.readFile(absPath));
}

/**
 * Returns the SHA-256 digest of a file, or undefined when it does not exist.
 * @param absPath Absolute file path.
 */
export async function hashFileIfExists(absPath: string): Promise<string | undefined> {
  try {
    return await hashFile(absPath);
  } catch (error) {
    const code = errorCode(error);
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return undefined;
    }
    throw error;
  }
}
