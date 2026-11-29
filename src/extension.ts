/**
 * Extension entry point. Wires the registry, the Compare view, and the Migration view together
 * and registers every command.
 */
import * as vscode from 'vscode';
import type { AsyncHarnessApi } from './api';
import { registerCompareCommands } from './compare/compareCommands';
import { CompareModel } from './compare/compareModel';
import { CompareTreeProvider } from './compare/compareTree';
import { CompareWatcher } from './compare/compareWatcher';
import { registerEmptyDocumentProvider } from './compare/emptyDocument';
import { OUTPUT_CHANNEL_NAME, VIEWS } from './constants';
import { MigrationController } from './migrate/migrateController';
import { registerRegistryCommands } from './registry/commands';
import { registryFilePath } from './registry/paths';
import { RegistryService } from './registry/registryService';
import { RegistryStore } from './registry/store';

/**
 * Activates the extension.
 * @param context Extension context that owns every disposable.
 * @returns The Async API.
 */
export async function activate(context: vscode.ExtensionContext): Promise<AsyncHarnessApi> {
  const log = vscode.window.createOutputChannel(OUTPUT_CHANNEL_NAME, { log: true });
  const registry = new RegistryService(new RegistryStore(registryFilePath()), log);
  context.subscriptions.push(log, registry);

  const compareModel = new CompareModel(registry);
  const compareTree = new CompareTreeProvider(registry, compareModel);
  const compareView = vscode.window.createTreeView(VIEWS.compare, { treeDataProvider: compareTree, showCollapseAll: true });
  const migration = new MigrationController(registry, log);

  context.subscriptions.push(
    compareModel,
    compareTree,
    compareView,
    new CompareWatcher(compareModel),
    migration,
    registerEmptyDocumentProvider(),
    ...registerRegistryCommands(registry, log),
    ...registerCompareCommands(registry, compareModel, log)
  );

  await registry.start();
  log.info(`Async registry: ${registry.filePath}`);

  return {
    registryPath: registry.filePath,
    reloadRegistry: () => registry.reload(),
    getCompareEntries: (workflowId) => compareTree.fileNodes(workflowId),
    getMigrationPlan: () => migration.currentPlan
  };
}

/**
 * Deactivates the extension. Every resource is released through the context subscriptions.
 */
export function deactivate(): void {}
