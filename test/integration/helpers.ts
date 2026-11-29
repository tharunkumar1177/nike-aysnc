/**
 * Shared helpers for integration tests: temporary git repos, registry setup, and polling.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { AsyncHarnessApi } from '../../src/api';

/** Extension id: publisher and name from package.json. */
export const EXTENSION_ID = 'async-harness.async-harness';

/**
 * Activates the extension under test and returns its API.
 */
export async function getApi(): Promise<AsyncHarnessApi> {
  const extension = vscode.extensions.getExtension<AsyncHarnessApi>(EXTENSION_ID);
  assert.ok(extension, `Extension ${EXTENSION_ID} is not installed in the test host.`);
  return extension.isActive ? extension.exports : await extension.activate();
}

/**
 * Creates a fresh temporary folder under the run's temporary root.
 * @param prefix Folder name prefix.
 */
export function makeTempDir(prefix: string): string {
  const base = process.env.ASYNC_HARNESS_IT_TMP ?? os.tmpdir();
  return fs.mkdtempSync(path.join(base, prefix));
}

/**
 * Runs git with a fixed identity and no line-ending conversion.
 * @param cwd Working folder.
 * @param args Git arguments.
 */
export function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    'git',
    ['-c', 'user.name=Async Tests', '-c', 'user.email=tests@async.invalid', '-c', 'core.autocrlf=false', ...args],
    { cwd, stdio: 'pipe', encoding: 'utf8' }
  );
}

/**
 * Writes files under a folder, creating subfolders.
 * @param root Folder.
 * @param files Repo-relative POSIX paths mapped to contents.
 */
export function writeFiles(root: string, files: Record<string, string>): void {
  for (const [relPath, content] of Object.entries(files)) {
    const absPath = path.join(root, ...relPath.split('/'));
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, content);
  }
}

/**
 * Creates a git repo with one commit containing the given files.
 * @param root Folder to create.
 * @param files Repo-relative POSIX paths mapped to contents.
 * @returns The folder path.
 */
export function createRepo(root: string, files: Record<string, string>): string {
  fs.mkdirSync(root, { recursive: true });
  git(root, 'init', '-q');
  writeFiles(root, files);
  commitAll(root, 'initial');
  return root;
}

/**
 * Stages and commits every change in a repo.
 * @param root Repo folder.
 * @param message Commit message.
 */
export function commitAll(root: string, message: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--allow-empty', '-m', message);
}

/**
 * Reads a file as UTF-8, or returns undefined when it does not exist.
 * @param root Folder.
 * @param relPath Repo-relative POSIX path.
 */
export function readFile(root: string, relPath: string): string | undefined {
  const absPath = path.join(root, ...relPath.split('/'));
  return fs.existsSync(absPath) ? fs.readFileSync(absPath, 'utf8') : undefined;
}

/**
 * Writes the registry file the extension uses and reloads it.
 * @param api Extension API.
 * @param registry Registry document.
 */
export async function writeRegistry(api: AsyncHarnessApi, registry: unknown): Promise<void> {
  fs.mkdirSync(path.dirname(api.registryPath), { recursive: true });
  fs.writeFileSync(api.registryPath, JSON.stringify(registry, null, 2));
  await api.reloadRegistry();
}

/**
 * Returns whether two paths name the same file, ignoring case differences Windows ignores.
 * @param a First path.
 * @param b Second path.
 */
export function samePath(a: string, b: string): boolean {
  return path.relative(a, b) === '';
}

/**
 * Polls a condition until it holds or the timeout passes.
 * @param condition Condition to check.
 * @param description What is awaited, for the failure message.
 * @param timeoutMs Maximum wait.
 */
export async function waitFor(condition: () => boolean | Promise<boolean>, description: string, timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await condition()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(`Timed out waiting for ${description}.`);
}
