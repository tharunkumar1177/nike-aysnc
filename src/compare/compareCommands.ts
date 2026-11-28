/**
 * Compare view commands: choose a pair, swap sides, refresh, open a diff, and copy or delete a
 * whole file on one side.
 */
import { promises as fs } from 'node:fs';
import * as vscode from 'vscode';
import { COMMANDS } from '../constants';
import { writeFileAtomic } from '../fsutil/atomicWrite';
import { toAbsolutePath } from '../fileset/paths';
import type { RegistryService } from '../registry/registryService';
import type { RepoEntry, WorkflowEntry } from '../registry/types';
import { registerSafeCommand, shouldConfirm } from '../ui/command';
import { resolveWorkflow } from '../ui/pickers';
import type { CompareModel, ResolvedPair } from './compareModel';
import { FileNode } from './compareTree';
import { openFileDiff } from './diff';

/** Which side of a pair a file operation targets. */
type Side = 'left' | 'right';

/**
 * Registers the Compare view commands.
 * @param registry Registry state.
 * @param model Compare session state.
 * @param log Output channel.
 */
export function registerCompareCommands(
  registry: RegistryService,
  model: CompareModel,
  log: vscode.LogOutputChannel
): vscode.Disposable[] {
  return [
    registerSafeCommand(COMMANDS.compareSelectPair, log, (arg?: unknown, leftId?: unknown, rightId?: unknown) =>
      selectPair(registry, model, arg, leftId, rightId)
    ),
    registerSafeCommand(COMMANDS.compareSwapSides, log, async (arg?: unknown) => {
      const workflow = await resolveWorkflow(registry, arg, 'Async: swap sides');
      return workflow ? model.swap(workflow.id) : undefined;
    }),
    registerSafeCommand(COMMANDS.compareRefresh, log, async () => {
      await registry.reload();
      model.invalidate();
    }),
    registerSafeCommand(COMMANDS.compareOpenDiff, log, (node?: unknown) => openDiff(node)),
    registerSafeCommand(COMMANDS.compareCopyToRight, log, (node?: unknown, options?: unknown) =>
      copyFile(model, node, 'left', options)
    ),
    registerSafeCommand(COMMANDS.compareCopyToLeft, log, (node?: unknown, options?: unknown) =>
      copyFile(model, node, 'right', options)
    ),
    registerSafeCommand(COMMANDS.compareDeleteLeft, log, (node?: unknown, options?: unknown) =>
      deleteFile(model, node, 'left', options)
    ),
    registerSafeCommand(COMMANDS.compareDeleteRight, log, (node?: unknown, options?: unknown) =>
      deleteFile(model, node, 'right', options)
    )
  ];
}

/**
 * Selects the pair for a workflow from explicit repo ids or from two quick picks. The master is
 * offered last for the left side and first for the right side, so it defaults to the right.
 * @param registry Registry state.
 * @param model Compare session state.
 * @param arg Workflow item, workflow id, or undefined.
 * @param leftId Optional repo id for the left side.
 * @param rightId Optional repo id for the right side.
 */
async function selectPair(
  registry: RegistryService,
  model: CompareModel,
  arg: unknown,
  leftId: unknown,
  rightId: unknown
): Promise<ResolvedPair | undefined> {
  const workflow = await resolveWorkflow(registry, arg, 'Async: choose repos to compare');
  if (!workflow) {
    return undefined;
  }
  if (typeof leftId === 'string' && typeof rightId === 'string') {
    return model.setPair(workflow.id, leftId, rightId);
  }

  const members = registry.membersOf(workflow);
  if (members.length < 2) {
    throw new Error(`Workflow "${workflow.label}" needs at least two repos to compare.`);
  }
  const masterLast = [...members].sort((a, b) => Number(a.id === workflow.master) - Number(b.id === workflow.master));
  const left = await pickRepo(masterLast, workflow, 'Left side (original)');
  if (!left) {
    return undefined;
  }
  const masterFirst = members
    .filter((repo) => repo.id !== left.id)
    .sort((a, b) => Number(b.id === workflow.master) - Number(a.id === workflow.master));
  const right = await pickRepo(masterFirst, workflow, 'Right side (editable)');
  if (!right) {
    return undefined;
  }
  return model.setPair(workflow.id, left.id, right.id);
}

/**
 * Shows a quick pick of repos.
 * @param repos Repos in display order.
 * @param workflow Workflow the repos belong to.
 * @param side Description of the side being chosen.
 */
async function pickRepo(repos: readonly RepoEntry[], workflow: WorkflowEntry, side: string): Promise<RepoEntry | undefined> {
  const picked = await vscode.window.showQuickPick(
    repos.map((repo) => ({
      label: repo.label,
      description: repo.id === workflow.master ? 'master' : undefined,
      detail: repo.path,
      repo
    })),
    { title: `Async: compare ${workflow.label}`, placeHolder: side }
  );
  return picked?.repo;
}

/**
 * Opens the diff for a file item. A file missing on one side diffs against an empty document.
 * @param node File item.
 */
async function openDiff(node: unknown): Promise<void> {
  const file = requireFileNode(node);
  const { left, right } = file.pair;
  await openFileDiff(
    file.entry.relPath,
    { root: left.path, label: left.label, exists: file.entry.state !== 'rightOnly' },
    { root: right.path, label: right.label, exists: file.entry.state !== 'leftOnly' }
  );
}

/**
 * Copies a whole file from one side to the other, asking before it replaces an existing file.
 * @param model Compare session state.
 * @param node File item.
 * @param from Side to copy from.
 * @param options Programmatic options; `{ confirm: false }` skips the dialog.
 */
async function copyFile(model: CompareModel, node: unknown, from: Side, options: unknown): Promise<boolean> {
  const file = requireFileNode(node);
  const relPath = file.entry.relPath;
  const source = repoOn(file.pair, from);
  const target = repoOn(file.pair, from === 'left' ? 'right' : 'left');
  if (!existsOn(file, from)) {
    throw new Error(`${relPath} does not exist in ${source.label}.`);
  }
  const targetPath = toAbsolutePath(target.path, relPath);
  const targetExists = await fs.stat(targetPath).then(() => true, () => false);
  if (targetExists && shouldConfirm(options)) {
    const choice = await vscode.window.showWarningMessage(
      `Replace ${relPath} in ${target.label} with the copy from ${source.label}?`,
      { modal: true },
      'Replace'
    );
    if (choice !== 'Replace') {
      return false;
    }
  }
  const data = await fs.readFile(toAbsolutePath(source.path, relPath));
  await writeFileAtomic(targetPath, data);
  model.invalidate([file.workflowId]);
  return true;
}

/**
 * Deletes a file from one side after confirmation. The file goes to the trash when possible.
 * @param model Compare session state.
 * @param node File item.
 * @param side Side to delete from.
 * @param options Programmatic options; `{ confirm: false }` skips the dialog.
 */
async function deleteFile(model: CompareModel, node: unknown, side: Side, options: unknown): Promise<boolean> {
  const file = requireFileNode(node);
  const relPath = file.entry.relPath;
  const repo = repoOn(file.pair, side);
  if (!existsOn(file, side)) {
    throw new Error(`${relPath} does not exist in ${repo.label}.`);
  }
  if (shouldConfirm(options)) {
    const choice = await vscode.window.showWarningMessage(
      `Delete ${relPath} from ${repo.label}?`,
      { modal: true, detail: 'The file moves to the trash when the system supports it.' },
      'Delete'
    );
    if (choice !== 'Delete') {
      return false;
    }
  }
  const uri = vscode.Uri.file(toAbsolutePath(repo.path, relPath));
  try {
    await vscode.workspace.fs.delete(uri, { useTrash: true });
  } catch {
    await vscode.workspace.fs.delete(uri, { useTrash: false });
  }
  model.invalidate([file.workflowId]);
  return true;
}

/**
 * Returns the repo on one side of a pair.
 * @param pair Pair.
 * @param side Side.
 */
function repoOn(pair: ResolvedPair, side: Side): RepoEntry {
  return side === 'left' ? pair.left : pair.right;
}

/**
 * Returns whether a file item's file exists on a side.
 * @param file File item.
 * @param side Side.
 */
function existsOn(file: FileNode, side: Side): boolean {
  return side === 'left' ? file.entry.state !== 'rightOnly' : file.entry.state !== 'leftOnly';
}

/**
 * Returns the argument as a file item or throws a helpful error.
 * @param node Command argument.
 */
function requireFileNode(node: unknown): FileNode {
  if (!(node instanceof FileNode)) {
    throw new Error('Run this command on a file in the Async Compare view.');
  }
  return node;
}
