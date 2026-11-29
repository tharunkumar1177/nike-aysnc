/**
 * Unit tests for the registry store: missing files, parse and validation errors, folder checks,
 * and atomic saving.
 */
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RegistryStore, RegistryValidationError, serializeRegistry } from '../../src/registry/store';
import { emptyRegistry, type Registry } from '../../src/registry/types';

let tempDir: string;
let filePath: string;

beforeEach(async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'async-store-'));
  filePath = path.join(tempDir, 'config', 'Async', 'registry.json');
});

afterEach(async () => {
  await fs.rm(tempDir, { recursive: true, force: true });
});

/**
 * Creates a repo folder under the temporary directory.
 * @param name Folder name.
 */
async function makeFolder(name: string): Promise<string> {
  const folder = path.join(tempDir, name);
  await fs.mkdir(folder, { recursive: true });
  return folder;
}

describe('RegistryStore', () => {
  it('loads a missing file as an empty registry', async () => {
    const result = await new RegistryStore(filePath).load();
    expect(result).toEqual({ registry: emptyRegistry(), errors: [], exists: false });
  });

  it('reports invalid JSON', async () => {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, '{ not json');
    const result = await new RegistryStore(filePath).load();
    expect(result.registry).toBeUndefined();
    expect(result.errors[0]).toContain('is not valid JSON');
  });

  it('reports validation errors', async () => {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, JSON.stringify({ version: 1, repos: 'x', workflows: [] }));
    const result = await new RegistryStore(filePath).load();
    expect(result.errors).toContain('"repos" must be an array.');
  });

  it('reports repo folders that do not exist', async () => {
    const missing = path.join(tempDir, 'missing');
    const registry: Registry = { version: 1, repos: [{ id: 'a', label: 'A', path: missing }], workflows: [] };
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, serializeRegistry(registry));
    const result = await new RegistryStore(filePath).load();
    expect(result.errors).toEqual([`Repo "a" folder does not exist: ${missing}`]);
  });

  it('saves atomically and loads the saved registry, accepting a byte order mark', async () => {
    const alpha = await makeFolder('alpha');
    const beta = await makeFolder('beta');
    const registry: Registry = {
      version: 1,
      repos: [
        { id: 'alpha', label: 'Alpha', path: alpha },
        { id: 'beta', label: 'Beta', path: beta }
      ],
      workflows: [{ id: 'flow', label: 'Flow', include: ['.cursor/**'], exclude: [], repos: ['alpha', 'beta'], master: 'alpha' }]
    };
    const store = new RegistryStore(filePath);
    await store.save(registry);
    const entries = await fs.readdir(path.dirname(filePath));
    expect(entries).toEqual(['registry.json']);
    expect(await fs.readFile(filePath, 'utf8')).toBe(serializeRegistry(registry));

    await fs.writeFile(filePath, `\uFEFF${serializeRegistry(registry)}`);
    expect((await store.load()).registry).toEqual(registry);
  });

  it('refuses to save an invalid registry', async () => {
    const store = new RegistryStore(filePath);
    const invalid = { version: 1, repos: [], workflows: [{ id: 'x', label: 'X', include: ['a'], exclude: [], repos: ['nope'], master: 'nope' }] } as Registry;
    await expect(store.save(invalid)).rejects.toBeInstanceOf(RegistryValidationError);
    await expect(fs.access(filePath)).rejects.toThrow();
  });

  it('creates an empty file once and leaves an existing file alone', async () => {
    const store = new RegistryStore(filePath);
    await store.ensureExists();
    expect(JSON.parse(await fs.readFile(filePath, 'utf8'))).toEqual(emptyRegistry());
    await fs.writeFile(filePath, '{"custom": true}');
    await store.ensureExists();
    expect(await fs.readFile(filePath, 'utf8')).toBe('{"custom": true}');
  });
});
