/**
 * Reads and writes the registry file. Loading never throws: it returns either a valid registry or
 * a list of problems. Saving validates first and replaces the file atomically.
 */
import { promises as fs } from 'node:fs';
import { errorCode, errorMessage, writeFileAtomic } from '../fsutil/atomicWrite';
import { emptyRegistry, type Registry } from './types';
import { validateRegistry } from './validate';

/** Outcome of loading the registry file. */
export interface RegistryLoadResult {
  /** The registry, present only when there are no errors. */
  readonly registry?: Registry;
  /** Problems that make the registry unusable. */
  readonly errors: readonly string[];
  /** Whether the file exists on disk. */
  readonly exists: boolean;
}

/** Error thrown when saving a registry that breaks a registry rule. */
export class RegistryValidationError extends Error {
  /**
   * @param problems Validation problems.
   */
  constructor(readonly problems: readonly string[]) {
    super(`The registry is not valid: ${problems.join(' ')}`);
    this.name = 'RegistryValidationError';
  }
}

/** File-backed registry storage at a fixed path. */
export class RegistryStore {
  /**
   * @param filePath Absolute path of the registry file.
   */
  constructor(readonly filePath: string) {}

  /**
   * Loads, parses, and validates the registry, then checks that every repo folder exists.
   * A missing file loads as an empty registry.
   */
  async load(): Promise<RegistryLoadResult> {
    let text: string;
    try {
      text = await fs.readFile(this.filePath, 'utf8');
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        return { registry: emptyRegistry(), errors: [], exists: false };
      }
      return { errors: [`Cannot read ${this.filePath}: ${errorMessage(error)}`], exists: true };
    }

    let raw: unknown;
    try {
      raw = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch (error) {
      return { errors: [`${this.filePath} is not valid JSON: ${errorMessage(error)}`], exists: true };
    }

    const result = validateRegistry(raw);
    if (!result.registry) {
      return { errors: result.errors, exists: true };
    }
    const folderErrors = await findMissingFolders(result.registry);
    if (folderErrors.length > 0) {
      return { errors: folderErrors, exists: true };
    }
    return { registry: result.registry, errors: [], exists: true };
  }

  /**
   * Validates and atomically writes the registry.
   * @param registry Registry to save.
   * @throws RegistryValidationError when the registry breaks a rule.
   */
  async save(registry: Registry): Promise<void> {
    const result = validateRegistry(registry);
    if (!result.registry) {
      throw new RegistryValidationError(result.errors);
    }
    await writeFileAtomic(this.filePath, serializeRegistry(result.registry));
  }

  /**
   * Creates the file with an empty registry when it does not exist yet.
   */
  async ensureExists(): Promise<void> {
    try {
      await fs.access(this.filePath);
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') {
        throw error;
      }
      await writeFileAtomic(this.filePath, serializeRegistry(emptyRegistry()));
    }
  }
}

/**
 * Serializes a registry the way Async writes it: two-space indentation and a trailing newline.
 * @param registry Registry to serialize.
 */
export function serializeRegistry(registry: Registry): string {
  return `${JSON.stringify(registry, null, 2)}\n`;
}

/**
 * Returns one problem per repo whose path is not an existing folder.
 * @param registry Validated registry.
 */
async function findMissingFolders(registry: Registry): Promise<string[]> {
  const problems = await Promise.all(
    registry.repos.map(async (repo) => {
      try {
        const stat = await fs.stat(repo.path);
        return stat.isDirectory() ? undefined : `Repo "${repo.id}" path is not a folder: ${repo.path}`;
      } catch {
        return `Repo "${repo.id}" folder does not exist: ${repo.path}`;
      }
    })
  );
  return problems.filter((problem): problem is string => problem !== undefined);
}
