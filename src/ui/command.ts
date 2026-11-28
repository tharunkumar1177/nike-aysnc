/**
 * Registers commands with uniform error reporting: failures show an error message and go to the
 * "Async" output channel instead of disappearing as rejected promises.
 */
import * as vscode from 'vscode';
import { errorMessage } from '../fsutil/atomicWrite';

/**
 * Registers a command whose failures are logged and shown to the user. The handler's return value
 * is passed back to `executeCommand` callers.
 * @param id Command id.
 * @param log Output channel for failure details.
 * @param handler Command implementation.
 */
export function registerSafeCommand<A extends unknown[], R>(
  id: string,
  log: vscode.LogOutputChannel,
  handler: (...args: A) => Promise<R> | R
): vscode.Disposable {
  return vscode.commands.registerCommand(id, async (...args: unknown[]) => {
    try {
      return await handler(...(args as A));
    } catch (error) {
      log.error(`${id} failed: ${error instanceof Error && error.stack ? error.stack : errorMessage(error)}`);
      void vscode.window.showErrorMessage(`Async: ${errorMessage(error)}`);
      return undefined;
    }
  });
}

/** Options that programmatic callers pass to commands that normally ask for confirmation. */
export interface ConfirmOptions {
  /** Set to false to skip the confirmation dialog. */
  readonly confirm?: boolean;
}

/**
 * Returns whether a command argument asks to skip confirmation. Menu invocations pass tree items
 * or arrays here, which never match.
 * @param value Command argument.
 */
export function shouldConfirm(value: unknown): boolean {
  if (typeof value === 'object' && value !== null && !Array.isArray(value) && 'confirm' in value) {
    return (value as ConfirmOptions).confirm !== false;
  }
  return true;
}
