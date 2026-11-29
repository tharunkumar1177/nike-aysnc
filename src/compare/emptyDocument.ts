/**
 * Read-only empty document shown on the missing side of a diff when a file exists on one side only.
 */
import * as vscode from 'vscode';
import { EMPTY_DOCUMENT_SCHEME } from '../constants';

/**
 * Returns the URI of an empty document named after the missing file, so the diff title and
 * language mode match the file that exists.
 * @param relPath Repo-relative POSIX path of the missing file.
 * @param sideLabel Label of the repo where the file is missing; keeps left and right URIs distinct.
 */
export function emptyDocumentUri(relPath: string, sideLabel: string): vscode.Uri {
  return vscode.Uri.from({ scheme: EMPTY_DOCUMENT_SCHEME, path: `/${relPath}`, query: sideLabel });
}

/**
 * Registers the provider that serves every empty-document URI as an empty string.
 */
export function registerEmptyDocumentProvider(): vscode.Disposable {
  return vscode.workspace.registerTextDocumentContentProvider(EMPTY_DOCUMENT_SCHEME, {
    provideTextDocumentContent: () => ''
  });
}
