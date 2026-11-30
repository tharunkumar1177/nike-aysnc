/**
 * Extension entry point. Wires the registry, the Compare view, the Migration view, and runtime
 * diagnostics together and registers every command.
 */
import * as vscode from 'vscode';
import type { AsyncHarnessApi } from './api';
import { registerCompareCommands } from './compare/compareCommands';
import { CompareModel } from './compare/compareModel';
import { CompareTreeProvider } from './compare/compareTree';
import { CompareWatcher } from './compare/compareWatcher';
import { registerEmptyDocumentProvider } from './compare/emptyDocument';
import { OUTPUT_CHANNEL_NAME, VIEWS } from './constants';
import { DiagnosticsService } from './diagnostics/diagnosticsService';
import { OperationTimer } from './diagnostics/timing';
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
  const timer = new OperationTimer(log);
  const registry = new RegistryService(new RegistryStore(registryFilePath()), log, timer);
  context.subscriptions.push(log, registry);

  const compareModel = new CompareModel(registry, timer);
  const compareTree = new CompareTreeProvider(registry, compareModel);
  const compareView = vscode.window.createTreeView(VIEWS.compare, { treeDataProvider: compareTree, showCollapseAll: true });
  const compareWatcher = new CompareWatcher(compareModel, log, timer);
  const migration = new MigrationController(registry, log, timer);
  const diagnostics = new DiagnosticsService(context, log, timer, registry, compareModel, compareWatcher);

  context.subscriptions.push(
    compareModel,
    compareTree,
    compareView,
    compareWatcher,
    migration,
    diagnostics,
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
    getMigrationPlan: () => migration.currentPlan,
    getDiagnostics: () => diagnostics.collect()
  };
}

/**
 * Deactivates the extension. Every resource is released through the context subscriptions.
 */
export function deactivate(): void {}
