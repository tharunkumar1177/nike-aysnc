/**
 * Types for the per-user Async registry, which lists repos and the workflows that own their
 * harness files. The registry is the only state Async keeps.
 */

/** The only registry format version this build reads and writes. */
export const REGISTRY_VERSION = 1;

/** A registered repo folder. */
export interface RepoEntry {
  /** Unique id referenced by workflows. */
  readonly id: string;
  /** Display label. */
  readonly label: string;
  /** Absolute folder path. */
  readonly path: string;
}

/** A workflow: a set of repos that share one harness file set and one master. */
export interface WorkflowEntry {
  /** Unique id. */
  readonly id: string;
  /** Display label. */
  readonly label: string;
  /** Repo-relative POSIX glob patterns that select harness files. */
  readonly include: readonly string[];
  /** Repo-relative POSIX glob patterns removed from the include set. */
  readonly exclude: readonly string[];
  /** Member repo ids. */
  readonly repos: readonly string[];
  /** Id of the member repo whose files are migrated to the others. */
  readonly master: string;
}

/** The full registry document. */
export interface Registry {
  readonly version: typeof REGISTRY_VERSION;
  readonly repos: readonly RepoEntry[];
  readonly workflows: readonly WorkflowEntry[];
}

/**
 * Returns a registry with no repos and no workflows.
 */
export function emptyRegistry(): Registry {
  return { version: REGISTRY_VERSION, repos: [], workflows: [] };
}
