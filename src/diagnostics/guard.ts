/**
 * Wraps event and timer callbacks so their failures land in the Async log with the operation
 * name, instead of reaching the extension host's log with nothing that points back to Async.
 */
import { describeError, type DiagnosticsLog } from './logger';

/**
 * Returns a callback that runs `fn` and logs, then swallows, any synchronous throw or rejection.
 * @param log Logger for failures.
 * @param label Operation name used in the log line.
 * @param fn Callback to protect.
 */
export function guard<A extends unknown[]>(
  log: DiagnosticsLog,
  label: string,
  fn: (...args: A) => unknown
): (...args: A) => void {
  const report = (error: unknown): void => log.error(`${label} failed: ${describeError(error)}`);
  return (...args: A): void => {
    try {
      const result = fn(...args);
      if (isThenable(result)) {
        result.then(undefined, report);
      }
    } catch (error) {
      report(error);
    }
  };
}

/**
 * Returns whether a value is promise-like.
 * @param value Value to test.
 */
export function isThenable(value: unknown): value is PromiseLike<unknown> {
  return typeof value === 'object' && value !== null && typeof (value as PromiseLike<unknown>).then === 'function';
}
