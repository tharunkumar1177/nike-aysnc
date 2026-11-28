/**
 * Registry commands: open the registry file, add a repo, and add a workflow. Each add command
 * prompts with folder pickers and quick picks, or accepts a complete entry as its argument.
 */
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { COMMANDS } from '../constants';
import { registerSafeCommand } from '../ui/command';
import { suggestId, unassignedRepos, withRepo, withWorkflow } from './mutate';
import type { RegistryService } from './registryService';
import type { RepoEntry, WorkflowEntry } from './types';
import { validateNewId, validatePattern } from './validate';

/** Default include patterns offered when adding a workflow. */
const DEFAULT_INCLUDE = '.cursor/**, AGENTS.md';
/** Default exclude patterns offered when adding a workflow. */
const DEFAULT_EXCLUDE = '.cursor/plans/**';

/** Programmatic argument for the add-repo command. */
export interface AddRepoInput {
  readonly path: string;
  readonly id?: string;
  readonly label?: string;
}

/** Programmatic argument for the add-workflow command. */
export interface AddWorkflowInput {
  readonly id: string;
  readonly label: string;
  readonly include: readonly string[];
  readonly exclude?: readonly string[];
  readonly repos: readonly string[];
  readonly master: string;
}

/**
 * Registers the registry commands.
 * @param service Registry state.
 * @param log Output channel.
 */
export function registerRegistryCommands(service: RegistryService, log: vscode.LogOutputChannel): vscode.Disposable[] {
  return [
    registerSafeCommand(COMMANDS.openRegistry, log, () => openRegistry(service)),
    registerSafeCommand(COMMANDS.addRepo, log, (input?: unknown) => addRepo(service, input)),
    registerSafeCommand(COMMANDS.addWorkflow, log, (input?: unknown) => addWorkflow(service, input))
  ];
}

/**
 * Opens the registry file in an editor, creating it first when needed.
 * @param service Registry state.
 */
async function openRegistry(service: RegistryService): Promise<void> {
  await service.ensureFile();
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(service.filePath));
  await vscode.window.showTextDocument(document);
}

/**
 * Adds a repo from a programmatic argument or from prompts.
 * @param service Registry state.
 * @param input Optional programmatic argument.
 * @returns The added repo, or undefined when the user cancelled.
 */
async function addRepo(service: RegistryService, input: unknown): Promise<RepoEntry | undefined> {
  await service.reload();
  const registry = service.requireRegistry();
  const taken = new Set(registry.repos.map((repo) => repo.id));

  let repo: RepoEntry | undefined;
  if (isAddRepoInput(input)) {
    const label = input.label ?? path.basename(input.path);
    repo = { id: input.id ?? suggestId(label, taken), label, path: input.path };
  } else {
    repo = await promptForRepo(taken);
  }
  if (!repo) {
    return undefined;
  }

  const stat = await fs.stat(repo.path).catch(() => undefined);
  if (!stat?.isDirectory()) {
    throw new Error(`The folder does not exist: ${repo.path}`);
  }
  const added = repo;
  await service.update((current) => withRepo(current, added));
  void vscode.window.showInformationMessage(`Async: added repo "${added.label}".`);
  return added;
}

/**
 * Asks for a folder, a label, and an id.
 * @param taken Repo ids already in use.
 */
async function promptForRepo(taken: ReadonlySet<string>): Promise<RepoEntry | undefined> {
  const picked = await vscode.window.showOpenDialog({
    canSelectFolders: true,
    canSelectFiles: false,
    canSelectMany: false,
    openLabel: 'Add Repo',
    title: 'Async: choose a repo folder'
  });
  const folder = picked?.[0]?.fsPath;
  if (!folder) {
    return undefined;
  }
  const label = await vscode.window.showInputBox({
    title: 'Async: repo label',
    prompt: 'Display label for the repo',
    value: path.basename(folder),
    validateInput: (value) => (value.trim() ? undefined : 'Enter a label.')
  });
  if (label === undefined) {
    return undefined;
  }
  const id = await vscode.window.showInputBox({
    title: 'Async: repo id',
    prompt: 'Unique id that workflows use to refer to this repo',
    value: suggestId(label, taken),
    validateInput: (value) => validateNewId(value, taken)
  });
  if (id === undefined) {
    return undefined;
  }
  return { id, label: label.trim(), path: folder };
}

/**
 * Adds a workflow from a programmatic argument or from prompts.
 * @param service Registry state.
 * @param input Optional programmatic argument.
 * @returns The added workflow, or undefined when the user cancelled.
 */
async function addWorkflow(service: RegistryService, input: unknown): Promise<WorkflowEntry | undefined> {
  await service.reload();
  const registry = service.requireRegistry();

  let workflow: WorkflowEntry | undefined;
  if (isAddWorkflowInput(input)) {
    workflow = {
      id: input.id,
      label: input.label,
      include: [...input.include],
      exclude: [...(input.exclude ?? [])],
      repos: [...input.repos],
      master: input.master
    };
  } else {
    const free = unassignedRepos(registry);
    if (free.length === 0) {
      const choice = await vscode.window.showWarningMessage(
        'Async: every registered repo already belongs to a workflow. Add a repo first.',
        'Add Repo'
      );
      if (choice === 'Add Repo') {
        await vscode.commands.executeCommand(COMMANDS.addRepo);
      }
      return undefined;
    }
    workflow = await promptForWorkflow(new Set(registry.workflows.map((w) => w.id)), free);
  }
  if (!workflow) {
    return undefined;
  }
  const added = workflow;
  await service.update((current) => withWorkflow(current, added));
  void vscode.window.showInformationMessage(`Async: added workflow "${added.label}".`);
  return added;
}

/**
 * Asks for a workflow's label, id, patterns, members, and master.
 * @param taken Workflow ids already in use.
 * @param free Repos that do not belong to a workflow yet.
 */
async function promptForWorkflow(taken: ReadonlySet<string>, free: readonly RepoEntry[]): Promise<WorkflowEntry | undefined> {
  const label = await vscode.window.showInputBox({
    title: 'Async: workflow label',
    prompt: 'Display label for the workflow',
    validateInput: (value) => (value.trim() ? undefined : 'Enter a label.')
  });
  if (label === undefined) {
    return undefined;
  }
  const id = await vscode.window.showInputBox({
    title: 'Async: workflow id',
    prompt: 'Unique workflow id',
    value: suggestId(label, taken),
    validateInput: (value) => validateNewId(value, taken)
  });
  if (id === undefined) {
    return undefined;
  }
  const includeText = await vscode.window.showInputBox({
    title: 'Async: include patterns',
    prompt: 'Comma-separated globs relative to each repo folder',
    value: DEFAULT_INCLUDE,
    validateInput: (value) => validatePatternList(value, true)
  });
  if (includeText === undefined) {
    return undefined;
  }
  const excludeText = await vscode.window.showInputBox({
    title: 'Async: exclude patterns',
    prompt: 'Comma-separated globs that are never listed, compared, or written (may be empty)',
    value: DEFAULT_EXCLUDE,
    validateInput: (value) => validatePatternList(value, false)
  });
  if (excludeText === undefined) {
    return undefined;
  }
  const members = await vscode.window.showQuickPick(
    free.map((repo) => ({ label: repo.label, description: repo.id, detail: repo.path, repo })),
    { title: 'Async: workflow repos', placeHolder: 'Choose the repos in this workflow', canPickMany: true }
  );
  if (!members || members.length === 0) {
    return undefined;
  }
  const master = members.length === 1
    ? members[0]
    : await vscode.window.showQuickPick(members, {
        title: 'Async: master repo',
        placeHolder: 'Choose the master repo, whose files are migrated to the others'
      });
  if (!master) {
    return undefined;
  }
  return {
    id,
    label: label.trim(),
    include: splitPatterns(includeText),
    exclude: splitPatterns(excludeText),
    repos: members.map((item) => item.repo.id),
    master: master.repo.id
  };
}

/**
 * Validates a comma-separated pattern list typed in an input box.
 * @param value Input text.
 * @param required Whether at least one pattern is required.
 */
function validatePatternList(value: string, required: boolean): string | undefined {
  const patterns = splitPatterns(value);
  if (required && patterns.length === 0) {
    return 'Enter at least one pattern.';
  }
  for (const pattern of patterns) {
    const problem = validatePattern(pattern);
    if (problem) {
      return problem;
    }
  }
  return undefined;
}

/**
 * Splits comma-separated patterns and drops empty items.
 * @param value Input text.
 */
function splitPatterns(value: string): string[] {
  return value.split(',').map((item) => item.trim()).filter((item) => item.length > 0);
}

/**
 * Returns whether a command argument is a programmatic add-repo request.
 * @param value Command argument.
 */
function isAddRepoInput(value: unknown): value is AddRepoInput {
  return typeof value === 'object' && value !== null && typeof (value as AddRepoInput).path === 'string';
}

/**
 * Returns whether a command argument is a programmatic add-workflow request.
 * @param value Command argument.
 */
function isAddWorkflowInput(value: unknown): value is AddWorkflowInput {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const input = value as AddWorkflowInput;
  return typeof input.id === 'string' && typeof input.label === 'string' && Array.isArray(input.include) &&
    Array.isArray(input.repos) && typeof input.master === 'string';
}
