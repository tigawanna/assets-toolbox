/**
 * Snapshot command stack over the live document.
 *
 * The DOM is the source of truth, so an undo entry is just the serialized
 * document before a mutation: lossless by construction, and cheap enough for
 * icon-sized documents.
 */
export class HistoryStack {
  private past: string[] = [];
  private future: string[] = [];
  /** Coalescing key of the last checkpoint, and when it was last extended. */
  private group: { key: string; at: number } | null = null;

  constructor(
    private readonly read: () => string,
    private readonly write: (snapshot: string) => void,
    private readonly limit = 80,
    /** How long a run of same-key edits keeps merging into one undo step. */
    private readonly coalesceMs = 1000,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /**
   * Call *before* mutating the document.
   *
   * Continuous edits (dragging a colour picker or slider, typing in a field)
   * pass a `coalesce` key: consecutive checkpoints with the same key that
   * arrive within `coalesceMs` of each other collapse into a single undo step.
   */
  checkpoint(coalesce?: string): void {
    const at = this.now();
    if (coalesce && this.group?.key === coalesce && at - this.group.at <= this.coalesceMs) {
      this.group.at = at;
      return;
    }
    this.group = coalesce ? { key: coalesce, at } : null;
    const snapshot = this.read();
    if (this.past[this.past.length - 1] === snapshot) return;
    this.past.push(snapshot);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /**
   * Step back to the last snapshot that differs from the current document.
   * Entries recorded for mutations that changed nothing are skipped, so one
   * undo always produces a visible change when one is possible.
   */
  undo(): boolean {
    return this.step(this.past, this.future);
  }

  redo(): boolean {
    return this.step(this.future, this.past);
  }

  private step(from: string[], to: string[]): boolean {
    this.group = null;
    const current = this.read();
    let snapshot = from.pop();
    while (snapshot === current) snapshot = from.pop();
    if (snapshot === undefined) return false;
    to.push(current);
    this.write(snapshot);
    return true;
  }

  clear(): void {
    this.past = [];
    this.future = [];
    this.group = null;
  }
}
