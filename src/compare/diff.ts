/**
 * Opens the editor's built-in diff between the same repo-relative file in two repos. Compare and
 * Migration both use it.
 */
import * as vscode from 'vscode';
import { toAbsolutePath } from '../fileset/paths';
import { emptyDocumentUri } from './emptyDocument';

/** One side of a diff. */
export interface DiffSide {
  /** Absolute repo folder. */
  readonly root: string;
  /** Repo label shown in the title. */
  readonly label: string;
  /** Whether the file exists on this side; a missing file shows as an empty document. */
  readonly exists: boolean;
}

/**
 * Returns the URI that represents a file on one side of a diff.
 * @param relPath Repo-relative POSIX path.
 * @param side Diff side.
 */
export function diffSideUri(relPath: string, side: DiffSide): vscode.Uri {
  return side.exists ? vscode.Uri.file(toAbsolutePath(side.root, relPath)) : emptyDocumentUri(relPath, side.label);
}

/**
 * Opens a diff with `left` as the original and `right` as the modified, editable side.
 * @param relPath Repo-relative POSIX path.
 * @param left Left side.
 * @param right Right side.
 * @param separator Text between the two labels in the title.
 */
export async function openFileDiff(relPath: string, left: DiffSide, right: DiffSide, separator = '<->'): Promise<void> {
  await vscode.commands.executeCommand(
    'vscode.diff',
    diffSideUri(relPath, left),
    diffSideUri(relPath, right),
    `${relPath} (${left.label} ${separator} ${right.label})`,
    { preview: true }
  );
}
