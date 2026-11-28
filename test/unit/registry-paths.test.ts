/**
 * Unit tests for the per-user registry location on each platform.
 */
import { describe, expect, it } from 'vitest';
import { registryFilePath } from '../../src/registry/paths';

describe('registryFilePath', () => {
  it('uses APPDATA on Windows', () => {
    expect(registryFilePath({ APPDATA: 'C:\\Users\\me\\AppData\\Roaming' }, 'win32', 'C:\\Users\\me')).toBe(
      'C:\\Users\\me\\AppData\\Roaming\\Async\\registry.json'
    );
  });

  it('falls back to the roaming folder under the home folder on Windows', () => {
    expect(registryFilePath({}, 'win32', 'C:\\Users\\me')).toBe('C:\\Users\\me\\AppData\\Roaming\\Async\\registry.json');
  });

  it('uses ~/.config elsewhere', () => {
    expect(registryFilePath({}, 'linux', '/home/me')).toBe('/home/me/.config/async/registry.json');
    expect(registryFilePath({}, 'darwin', '/Users/me')).toBe('/Users/me/.config/async/registry.json');
  });

  it('honors an absolute XDG_CONFIG_HOME and ignores a relative one', () => {
    expect(registryFilePath({ XDG_CONFIG_HOME: '/xdg' }, 'linux', '/home/me')).toBe('/xdg/async/registry.json');
    expect(registryFilePath({ XDG_CONFIG_HOME: 'xdg' }, 'linux', '/home/me')).toBe('/home/me/.config/async/registry.json');
  });
});
