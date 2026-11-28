/**
 * Workflow resolution shared by Compare and Migration commands. A command argument can be a tree
 * item that carries a workflow, a workflow id, or nothing, in which case the user picks one.
 */
import * as vscode from 'vscode';
import type { RegistryService } from '../registry/registryService';
import type { WorkflowEntry } from '../registry/types';

/** Any tree item that carries a workflow, such as a Compare view workflow item. */
interface WorkflowCarrier {
  readonly workflow: { readonly id: string };
}

/**
 * Resolves a command argument to a workflow of the current registry, prompting when needed.
 * @param registry Registry state.
 * @param arg Tree item, workflow id, or undefined.
 * @param title Title of the quick pick.
 * @returns The workflow, or undefined when the user cancelled.
 */
export async function resolveWorkflow(registry: RegistryService, arg: unknown, title: string): Promise<WorkflowEntry | undefined> {
  const current = registry.requireRegistry();
  const id = typeof arg === 'string' ? arg : isWorkflowCarrier(arg) ? arg.workflow.id : undefined;
  if (id !== undefined) {
    const workflow = registry.findWorkflow(id);
    if (!workflow) {
      throw new Error(`Unknown workflow "${id}".`);
    }
    return workflow;
  }
  if (current.workflows.length === 0) {
    throw new Error('There are no workflows yet. Run "Async: Add Workflow" first.');
  }
  if (current.workflows.length === 1) {
    return current.workflows[0];
  }
  const picked = await vscode.window.showQuickPick(
    current.workflows.map((workflow) => ({
      label: workflow.label,
      description: `${workflow.repos.length} repos, master ${registry.findRepo(workflow.master)?.label ?? workflow.master}`,
      workflow
    })),
    { title, placeHolder: 'Choose a workflow' }
  );
  return picked?.workflow;
}

/**
 * Returns whether a value carries a workflow.
 * @param value Any value.
 */
function isWorkflowCarrier(value: unknown): value is WorkflowCarrier {
  if (typeof value !== 'object' || value === null || !('workflow' in value)) {
    return false;
  }
  const workflow = (value as { workflow: unknown }).workflow;
  return typeof workflow === 'object' && workflow !== null && typeof (workflow as { id?: unknown }).id === 'string';
}
