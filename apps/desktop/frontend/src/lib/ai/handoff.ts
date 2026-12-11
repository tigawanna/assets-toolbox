/**
 * AI Generate → Icon Compose hand-off. AI Generate queues the files, navigates
 * to Icon Compose, and the editor takes them once its saved work is restored.
 * In-memory only: the files are also saved as project assets, so nothing is
 * lost if the app closes in between.
 */
const pending = new Map<string, File[]>();

export function queueComposeImport(projectId: string, files: File[]): void {
  pending.set(projectId, [...(pending.get(projectId) ?? []), ...files]);
}

export function takeComposeImports(projectId?: string): File[] {
  if (!projectId) return [];
  const files = pending.get(projectId) ?? [];
  pending.delete(projectId);
  return files;
}
