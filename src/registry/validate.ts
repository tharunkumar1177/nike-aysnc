/**
 * Structural and ownership validation for the registry. The validator is the authority for every
 * rule, including the cross-references that the JSON Schema cannot express.
 */
import * as path from 'node:path';
import { REGISTRY_VERSION, type Registry, type RepoEntry, type WorkflowEntry } from './types';

/** Allowed shape of repo and workflow ids. */
export const ID_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;

/** Result of validating a parsed registry document. */
export interface ValidationResult {
  /** The typed registry, present only when there are no errors. */
  readonly registry?: Registry;
  /** Human-readable problems, empty when the registry is valid. */
  readonly errors: readonly string[];
}

/** Options that make platform-dependent checks testable. */
export interface ValidationOptions {
  /** Platform whose path rules apply. Defaults to the current platform. */
  readonly platform?: NodeJS.Platform;
}

const REGISTRY_KEYS = ['$schema', 'version', 'repos', 'workflows'];
const REPO_KEYS = ['id', 'label', 'path'];
const WORKFLOW_KEYS = ['id', 'label', 'include', 'exclude', 'repos', 'master'];

/**
 * Validates a parsed registry document against every registry rule.
 * @param raw Parsed JSON value.
 * @param options Platform override for path rules.
 */
export function validateRegistry(raw: unknown, options: ValidationOptions = {}): ValidationResult {
  const platform = options.platform ?? process.platform;
  const errors: string[] = [];
  if (!isRecord(raw)) {
    return { errors: ['The registry must be a JSON object.'] };
  }
  checkKeys(raw, REGISTRY_KEYS, 'The registry', errors);
  if (raw.version !== REGISTRY_VERSION) {
    errors.push(`"version" must be ${REGISTRY_VERSION}.`);
  }

  const repos = parseList(raw.repos, 'repos', errors, (item, where) => parseRepo(item, where, platform, errors));
  const workflows = parseList(raw.workflows, 'workflows', errors, (item, where) => parseWorkflow(item, where, errors));

  checkUniqueIds(repos, 'Repo', errors);
  checkUniqueIds(workflows, 'Workflow', errors);
  checkRepoPaths(repos, platform, errors);
  checkWorkflowMembership(workflows, new Set(repos.map((r) => r.id)), errors);

  if (errors.length > 0) {
    return { errors };
  }
  return { registry: { version: REGISTRY_VERSION, repos, workflows }, errors: [] };
}

/**
 * Checks one include or exclude pattern.
 * @param pattern Pattern text.
 * @returns An error message, or undefined when the pattern is acceptable.
 */
export function validatePattern(pattern: string): string | undefined {
  if (pattern.trim() === '' || pattern !== pattern.trim()) {
    return 'Patterns must be non-empty and have no leading or trailing spaces.';
  }
  if (pattern.includes('\\')) {
    return `Pattern "${pattern}" must use forward slashes.`;
  }
  if (pattern.startsWith('/') || /^[a-zA-Z]:/.test(pattern)) {
    return `Pattern "${pattern}" must be relative to the repo folder.`;
  }
  if (pattern.startsWith('!')) {
    return `Pattern "${pattern}" must not start with "!"; put it in "exclude" instead.`;
  }
  if (pattern.split('/').some((segment) => segment === '..')) {
    return `Pattern "${pattern}" must not contain "..".`;
  }
  return undefined;
}

/**
 * Checks a proposed id against the id pattern and a set of ids already in use.
 * @param id Proposed id.
 * @param taken Ids already in use.
 * @returns An error message, or undefined when the id is acceptable.
 */
export function validateNewId(id: string, taken: ReadonlySet<string>): string | undefined {
  if (!ID_PATTERN.test(id)) {
    return 'Use lowercase letters, digits, ".", "_", or "-", starting with a letter or digit.';
  }
  if (taken.has(id)) {
    return `The id "${id}" is already in use.`;
  }
  return undefined;
}

/**
 * Returns a comparable form of a folder path: resolved, without a trailing separator, and
 * lowercased on Windows where paths are case-insensitive.
 * @param folder Absolute folder path.
 * @param platform Platform whose path rules apply.
 */
export function pathKey(folder: string, platform: NodeJS.Platform = process.platform): string {
  const resolved = platform === 'win32' ? path.win32.resolve(folder) : path.posix.resolve(folder);
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Parses an array property item by item, reporting a non-array as an error.
 * @param value Property value.
 * @param name Property name for messages.
 * @param errors Error sink.
 * @param parseItem Parser for one item; returns undefined when the item is invalid.
 */
function parseList<T>(
  value: unknown,
  name: string,
  errors: string[],
  parseItem: (item: unknown, where: string) => T | undefined
): T[] {
  if (!Array.isArray(value)) {
    errors.push(`"${name}" must be an array.`);
    return [];
  }
  const result: T[] = [];
  value.forEach((item, index) => {
    const parsed = parseItem(item, `${name}[${index}]`);
    if (parsed) {
      result.push(parsed);
    }
  });
  return result;
}

/**
 * Parses one repo entry.
 * @param item Raw value.
 * @param where Location for messages.
 * @param platform Platform whose path rules apply.
 * @param errors Error sink.
 */
function parseRepo(item: unknown, where: string, platform: NodeJS.Platform, errors: string[]): RepoEntry | undefined {
  if (!isRecord(item)) {
    errors.push(`${where} must be an object.`);
    return undefined;
  }
  const before = errors.length;
  checkKeys(item, REPO_KEYS, where, errors);
  const id = requireId(item.id, `${where}.id`, errors);
  const label = requireText(item.label, `${where}.label`, errors);
  const folder = requireText(item.path, `${where}.path`, errors);
  const api = platform === 'win32' ? path.win32 : path.posix;
  if (folder !== undefined && !api.isAbsolute(folder)) {
    errors.push(`${where}.path must be an absolute folder path.`);
  }
  if (errors.length > before || id === undefined || label === undefined || folder === undefined) {
    return undefined;
  }
  return { id, label, path: folder };
}

/**
 * Parses one workflow entry.
 * @param item Raw value.
 * @param where Location for messages.
 * @param errors Error sink.
 */
function parseWorkflow(item: unknown, where: string, errors: string[]): WorkflowEntry | undefined {
  if (!isRecord(item)) {
    errors.push(`${where} must be an object.`);
    return undefined;
  }
  const before = errors.length;
  checkKeys(item, WORKFLOW_KEYS, where, errors);
  const id = requireId(item.id, `${where}.id`, errors);
  const label = requireText(item.label, `${where}.label`, errors);
  const include = requirePatterns(item.include, `${where}.include`, true, errors);
  const exclude = item.exclude === undefined ? [] : requirePatterns(item.exclude, `${where}.exclude`, false, errors);
  const repos = requireStringArray(item.repos, `${where}.repos`, errors);
  const master = requireText(item.master, `${where}.master`, errors);
  if (repos && repos.length === 0) {
    errors.push(`${where}.repos must list at least one repo id.`);
  }
  if (
    errors.length > before ||
    id === undefined ||
    label === undefined ||
    include === undefined ||
    exclude === undefined ||
    repos === undefined ||
    master === undefined
  ) {
    return undefined;
  }
  return { id, label, include, exclude, repos, master };
}

/**
 * Reports keys that the format does not define.
 * @param record Object to check.
 * @param allowed Allowed keys.
 * @param where Location for messages.
 * @param errors Error sink.
 */
function checkKeys(record: Record<string, unknown>, allowed: readonly string[], where: string, errors: string[]): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) {
      errors.push(`${where} has an unknown property "${key}".`);
    }
  }
}

/**
 * Requires a non-empty string.
 * @param value Raw value.
 * @param where Location for messages.
 * @param errors Error sink.
 */
function requireText(value: unknown, where: string, errors: string[]): string | undefined {
  if (typeof value !== 'string' || value.trim() === '') {
    errors.push(`${where} must be a non-empty string.`);
    return undefined;
  }
  return value;
}

/**
 * Requires a string that matches the id pattern.
 * @param value Raw value.
 * @param where Location for messages.
 * @param errors Error sink.
 */
function requireId(value: unknown, where: string, errors: string[]): string | undefined {
  const text = requireText(value, where, errors);
  if (text !== undefined && !ID_PATTERN.test(text)) {
    errors.push(`${where} "${text}" must use lowercase letters, digits, ".", "_", or "-", starting with a letter or digit.`);
    return undefined;
  }
  return text;
}

/**
 * Requires an array of strings.
 * @param value Raw value.
 * @param where Location for messages.
 * @param errors Error sink.
 */
function requireStringArray(value: unknown, where: string, errors: string[]): string[] | undefined {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    errors.push(`${where} must be an array of strings.`);
    return undefined;
  }
  return [...(value as string[])];
}

/**
 * Requires an array of valid patterns.
 * @param value Raw value.
 * @param where Location for messages.
 * @param nonEmpty Whether at least one pattern is required.
 * @param errors Error sink.
 */
function requirePatterns(value: unknown, where: string, nonEmpty: boolean, errors: string[]): string[] | undefined {
  const patterns = requireStringArray(value, where, errors);
  if (patterns === undefined) {
    return undefined;
  }
  if (nonEmpty && patterns.length === 0) {
    errors.push(`${where} must list at least one pattern.`);
    return undefined;
  }
  let valid = true;
  for (const pattern of patterns) {
    const problem = validatePattern(pattern);
    if (problem) {
      errors.push(`${where}: ${problem}`);
      valid = false;
    }
  }
  return valid ? patterns : undefined;
}

/**
 * Reports ids used more than once.
 * @param entries Entries with ids.
 * @param kind Entry kind for messages.
 * @param errors Error sink.
 */
function checkUniqueIds(entries: readonly { id: string }[], kind: string, errors: string[]): void {
  const seen = new Set<string>();
  for (const { id } of entries) {
    if (seen.has(id)) {
      errors.push(`${kind} id "${id}" is used more than once.`);
    }
    seen.add(id);
  }
}

/**
 * Reports repo folders that are duplicated or nested inside one another.
 * @param repos Parsed repos.
 * @param platform Platform whose path rules apply.
 * @param errors Error sink.
 */
function checkRepoPaths(repos: readonly RepoEntry[], platform: NodeJS.Platform, errors: string[]): void {
  const sep = platform === 'win32' ? '\\' : '/';
  const keys = repos.map((repo) => ({ repo, key: pathKey(repo.path, platform) }));
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      const a = keys[i];
      const b = keys[j];
      if (a.key === b.key) {
        errors.push(`Repos "${a.repo.id}" and "${b.repo.id}" point to the same folder.`);
      } else if (isNested(a.key, b.key, sep) || isNested(b.key, a.key, sep)) {
        errors.push(`Repos "${a.repo.id}" and "${b.repo.id}" are nested; repo folders must not contain each other.`);
      }
    }
  }
}

/**
 * Returns whether `inner` lies strictly inside `outer`.
 * @param inner Path key.
 * @param outer Path key.
 * @param sep Path separator.
 */
function isNested(inner: string, outer: string, sep: string): boolean {
  const prefix = outer.endsWith(sep) ? outer : outer + sep;
  return inner.startsWith(prefix);
}

/**
 * Reports unknown repo references, a master outside its workflow, and repos in several workflows.
 * @param workflows Parsed workflows.
 * @param repoIds Ids of all parsed repos.
 * @param errors Error sink.
 */
function checkWorkflowMembership(workflows: readonly WorkflowEntry[], repoIds: ReadonlySet<string>, errors: string[]): void {
  const owner = new Map<string, string>();
  for (const workflow of workflows) {
    const members = new Set<string>();
    for (const repoId of workflow.repos) {
      if (!repoIds.has(repoId)) {
        errors.push(`Workflow "${workflow.id}" lists unknown repo "${repoId}".`);
      }
      if (members.has(repoId)) {
        errors.push(`Workflow "${workflow.id}" lists repo "${repoId}" more than once.`);
      }
      members.add(repoId);
      const previous = owner.get(repoId);
      if (previous !== undefined && previous !== workflow.id) {
        errors.push(`Repo "${repoId}" belongs to workflows "${previous}" and "${workflow.id}"; a repo can belong to only one workflow.`);
      } else {
        owner.set(repoId, workflow.id);
      }
    }
    if (!members.has(workflow.master)) {
      errors.push(`Workflow "${workflow.id}" has master "${workflow.master}", which is not one of its repos.`);
    }
  }
}

/**
 * Returns whether a value is a plain JSON object.
 * @param value Any value.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
