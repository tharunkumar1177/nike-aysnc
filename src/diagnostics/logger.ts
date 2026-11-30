/**
 * The logging surface that the diagnostics module needs. `vscode.LogOutputChannel` satisfies it,
 * and unit tests pass a recording implementation, so this module never imports `vscode`.
 */

/** Minimal leveled logger. */
export interface DiagnosticsLog {
  /**
   * Logs a message that is shown only at the Trace level.
   * @param message Text to log.
   */
  trace(message: string): void;
  /**
   * Logs a warning.
   * @param message Text to log.
   */
  warn(message: string): void;
  /**
   * Logs an error.
   * @param message Text to log.
   */
  error(message: string): void;
}

/**
 * Formats an error with its stack when it has one.
 * @param error Thrown value.
 */
export function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.stack ?? `${error.name}: ${error.message}`;
  }
  return String(error);
}
