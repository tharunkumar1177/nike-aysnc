/**
 * Launches the editor through @vscode/test-electron with the built extension and runs the Mocha
 * suite inside it. The registry location points at a temporary folder so no real registry is touched.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { runTests } from '@vscode/test-electron';

/**
 * Downloads the editor if needed, runs the suite, and removes the temporary folder.
 */
async function main(): Promise<void> {
  const root = path.resolve(__dirname, '..', '..', '..');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'async-harness-it-'));
  const configHome = path.join(tmp, 'config');
  fs.mkdirSync(configHome, { recursive: true });
  try {
    await runTests({
      extensionDevelopmentPath: root,
      extensionTestsPath: path.join(__dirname, 'index'),
      launchArgs: [
        '--disable-extensions',
        '--disable-workspace-trust',
        '--skip-welcome',
        '--skip-release-notes',
        `--user-data-dir=${path.join(tmp, 'user-data')}`
      ],
      extensionTestsEnv: {
        APPDATA: configHome,
        XDG_CONFIG_HOME: configHome,
        ASYNC_HARNESS_IT_TMP: tmp
      }
    });
  } finally {
    try {
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    } catch (error) {
      process.stderr.write(`Could not remove ${tmp}: ${String(error)}\n`);
    }
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`Integration tests failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exit(1);
});
