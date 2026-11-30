/**
 * Editor-side registry state. Loads the registry at activation, reloads it when the file changes
 * on disk, and fires a change event that the Compare and Migration views follow.
 */
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { guard } from '../diagnostics/guard';
import type { OperationTimer } from '../diagnostics/timing';
import type { RegistryLoadResult, RegistryStore } from './store';
import { emptyRegistry, type Registry, type RepoEntry, type WorkflowEntry } from './types';

/** Delay that groups the several watcher events one save produces. */
const RELOAD_DEBOUNCE_MS = 200;

/** Holds the current registry and keeps it in sync with the file. */
export class RegistryService implements vscode.Disposable {
  private state: RegistryLoadResult = { registry: emptyRegistry(), errors: [], exists: false };
  private readonly changeEmitter = new vscode.EventEmitter<void>();
  private readonly disposables: vscode.Disposable[] = [this.changeEmitter];
  private reloadTimer: NodeJS.Timeout | undefined;

  /** Fires after every reload. */
  readonly onDidChange = this.changeEmitter.event;

  /**
   * @param store File-backed storage.
   * @param log Output channel for registry problems.
   * @param timer Operation timer for reloads.
   */
  constructor(
    private readonly store: RegistryStore,
    private readonly log: vscode.LogOutputChannel,
    private readonly timer: OperationTimer
  ) {}

  /** Absolute path of the registry file. */
  get filePath(): string {
    return this.store.filePath;
  }

  /** The current registry, or undefined when it has errors. */
  get registry(): Registry | undefined {
    return this.state.registry;
  }

  /** Problems that make the current registry unusable. */
  get errors(): readonly string[] {
    return this.state.errors;
  }

  /**
   * Creates the registry folder if needed, starts watching the file, and loads it.
   */
  async start(): Promise<void> {
    const folder = path.dirname(this.store.filePath);
    await fs.mkdir(folder, { recursive: true });
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.file(folder), path.basename(this.store.filePath))
    );
    const schedule = guard(this.log, 'registry.watch', () => this.scheduleReload());
    this.disposables.push(watcher, watcher.onDidChange(schedule), watcher.onDidCreate(schedule), watcher.onDidDelete(schedule));
    await this.reload();
  }

  /**
   * Reloads the registry from disk and notifies listeners.
   */
  async reload(): Promise<void> {
    this.state = await this.timer.measure('registry.reload', () => this.store.load());
    if (this.state.errors.length > 0) {
      this.log.warn(`Registry problems in ${this.store.filePath}:\n  ${this.state.errors.join('\n  ')}`);
    }
    this.changeEmitter.fire();
  }

  /**
   * Returns the current registry or throws an error that names the first problem.
   */
  requireRegistry(): Registry {
    if (!this.state.registry) {
      throw new Error(`The registry has problems; run "Async: Open Registry" to fix them. ${this.state.errors[0] ?? ''}`.trim());
    }
    return this.state.registry;
  }

  /**
   * Reloads, applies a pure change, saves the result, and reloads again.
   * @param change Function that derives the new registry.
   * @returns The saved registry.
   */
  async update(change: (registry: Registry) => Registry): Promise<Registry> {
    await this.reload();
    const next = change(this.requireRegistry());
    await this.store.save(next);
    await this.reload();
    return next;
  }

  /**
   * Creates the registry file when it does not exist yet.
   */
  async ensureFile(): Promise<void> {
    await this.store.ensureExists();
  }

  /**
   * Finds a workflow in the current registry.
   * @param id Workflow id.
   */
  findWorkflow(id: string): WorkflowEntry | undefined {
    return this.state.registry?.workflows.find((workflow) => workflow.id === id);
  }

  /**
   * Finds a repo in the current registry.
   * @param id Repo id.
   */
  findRepo(id: string): RepoEntry | undefined {
    return this.state.registry?.repos.find((repo) => repo.id === id);
  }

  /**
   * Returns the member repos of a workflow in registry order.
   * @param workflow Workflow to resolve.
   */
  membersOf(workflow: WorkflowEntry): RepoEntry[] {
    return workflow.repos
      .map((id) => this.findRepo(id))
      .filter((repo): repo is RepoEntry => repo !== undefined);
  }

  /**
   * Stops watching and releases resources.
   */
  dispose(): void {
    if (this.reloadTimer) {
      clearTimeout(this.reloadTimer);
    }
    vscode.Disposable.from(...this.disposables).dispose();
  }

  /**
   * Reloads shortly after the last file event in a burst.
   */
  private scheduleReload(): void {
    if (this.reloadTimer) {
      clearTimeout(this.reloadTimer);
    }
    this.reloadTimer = setTimeout(() => {
      this.reloadTimer = undefined;
      this.reload().catch((error: unknown) => this.log.error(`Registry reload failed: ${String(error)}`));
    }, RELOAD_DEBOUNCE_MS);
  }
}
