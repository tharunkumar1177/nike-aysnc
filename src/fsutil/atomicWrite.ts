/**
 * Atomic file replacement shared by the registry store, the compare commands, and migration.
 * Data goes to a sibling temporary file first, which is then renamed over the destination,
 * so a reader never sees a partially written file.
 */
import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';

/** Suffix of in-flight temporary files. File sets never list files with this suffix. */
export const TEMP_FILE_SUFFIX = '.async-tmp';

/** Delays between rename retries. Windows briefly locks files that scanners or editors hold open. */
const RENAME_RETRY_DELAYS_MS = [50, 100, 200, 400, 800];

/** Error codes that a short wait can clear on Windows. */
const TRANSIENT_RENAME_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);

/**
 * Writes `data` to `filePath` atomically and creates missing parent folders.
 * @param filePath Absolute destination path.
 * @param data File contents, written byte for byte.
 */
export async function writeFileAtomic(filePath: string, data: string | Uint8Array): Promise<void> {
  const directory = path.dirname(filePath);
  await fs.mkdir(directory, { recursive: true });
  const tempPath = path.join(
    directory,
    `.${path.basename(filePath)}.${randomBytes(6).toString('hex')}${TEMP_FILE_SUFFIX}`
  );
  try {
    await fs.writeFile(tempPath, data);
    await renameWithRetry(tempPath, filePath);
  } catch (error) {
    await fs.rm(tempPath, { force: true });
    throw error;
  }
}

/**
 * Renames `from` to `to`, replacing `to`, and retries while the error looks like a transient lock.
 * @param from Source path.
 * @param to Destination path.
 */
async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? '';
      const delay = RENAME_RETRY_DELAYS_MS[attempt];
      if (!TRANSIENT_RENAME_CODES.has(code) || delay === undefined) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

/**
 * Returns the error code of a Node file system error, or undefined for other values.
 * @param error Any thrown value.
 */
export function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : undefined;
}

/**
 * Returns a readable message for any thrown value.
 * @param error Any thrown value.
 */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
