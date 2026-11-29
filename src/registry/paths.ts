/**
 * Resolves the per-user registry location, shared by Cursor and VS Code and kept outside every repo.
 */
import * as os from 'node:os';
import * as path from 'node:path';

/**
 * Returns the absolute path of the registry file.
 * Windows: `%APPDATA%\Async\registry.json`. Elsewhere: `$XDG_CONFIG_HOME/async/registry.json`
 * when that variable is absolute, else `~/.config/async/registry.json`.
 * @param env Environment variables to read.
 * @param platform Platform to resolve for.
 * @param home Home folder of the current user.
 */
export function registryFilePath(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = os.homedir()
): string {
  if (platform === 'win32') {
    const appData = env.APPDATA && path.win32.isAbsolute(env.APPDATA)
      ? env.APPDATA
      : path.win32.join(home, 'AppData', 'Roaming');
    return path.win32.join(appData, 'Async', 'registry.json');
  }
  const configHome = env.XDG_CONFIG_HOME && path.posix.isAbsolute(env.XDG_CONFIG_HOME)
    ? env.XDG_CONFIG_HOME
    : path.posix.join(home, '.config');
  return path.posix.join(configHome, 'async', 'registry.json');
}
