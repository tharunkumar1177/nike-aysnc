/**
 * Pure operations that derive a new registry from an existing one. Callers save the result
 * through the store, which validates it before writing.
 */
import type { Registry, RepoEntry, WorkflowEntry } from './types';

/**
 * Returns a copy of the registry with one more repo.
 * @param registry Current registry.
 * @param repo Repo to add.
 */
export function withRepo(registry: Registry, repo: RepoEntry): Registry {
  return { ...registry, repos: [...registry.repos, repo] };
}

/**
 * Returns a copy of the registry with one more workflow.
 * @param registry Current registry.
 * @param workflow Workflow to add.
 */
export function withWorkflow(registry: Registry, workflow: WorkflowEntry): Registry {
  return { ...registry, workflows: [...registry.workflows, workflow] };
}

/**
 * Returns the repos that do not belong to any workflow yet.
 * @param registry Current registry.
 */
export function unassignedRepos(registry: Registry): RepoEntry[] {
  const assigned = new Set(registry.workflows.flatMap((workflow) => workflow.repos));
  return registry.repos.filter((repo) => !assigned.has(repo.id));
}

/**
 * Derives a valid, unused id from free text such as a label or folder name.
 * @param text Source text.
 * @param taken Ids already in use.
 */
export function suggestId(text: string, taken: ReadonlySet<string>): string {
  const base = text
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .replace(/-+$/, '') || 'item';
  if (!taken.has(base)) {
    return base;
  }
  for (let suffix = 2; ; suffix++) {
    const candidate = `${base}-${suffix}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }
}
