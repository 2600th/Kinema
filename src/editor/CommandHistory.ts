export interface Command {
  execute(): void;
  undo(): void;
  /**
   * Commands pushed in quick succession with the same key fold into one undo step: the first
   * command's `undo` and the last command's `execute`. Used for typing in a number field or
   * dragging a slider, which fire a change per keystroke.
   */
  mergeKey?: string;
}

/** How long after a command another with the same key still folds into it. */
const MERGE_WINDOW_MS = 1200;

export class CommandHistory {
  private undoStack: Command[] = [];
  private redoStack: Command[] = [];
  private maxSize = 50;
  private lastPushAt = Number.NEGATIVE_INFINITY;

  /** Called after every push, undo, redo and clear. */
  onChange: (() => void) | null = null;

  push(cmd: Command, now = performance.now()): void {
    cmd.execute();
    const top = this.undoStack[this.undoStack.length - 1];
    if (cmd.mergeKey && top?.mergeKey === cmd.mergeKey && now - this.lastPushAt < MERGE_WINDOW_MS) {
      this.undoStack[this.undoStack.length - 1] = { execute: cmd.execute, undo: top.undo, mergeKey: cmd.mergeKey };
    } else {
      this.undoStack.push(cmd);
      if (this.undoStack.length > this.maxSize) this.undoStack.shift();
    }
    this.lastPushAt = now;
    this.redoStack = [];
    this.onChange?.();
  }

  undo(): boolean {
    const cmd = this.undoStack.pop();
    if (!cmd) return false;
    cmd.undo();
    this.redoStack.push(cmd);
    this.lastPushAt = Number.NEGATIVE_INFINITY;
    this.onChange?.();
    return true;
  }

  redo(): boolean {
    const cmd = this.redoStack.pop();
    if (!cmd) return false;
    cmd.execute();
    this.undoStack.push(cmd);
    this.lastPushAt = Number.NEGATIVE_INFINITY;
    this.onChange?.();
    return true;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.lastPushAt = Number.NEGATIVE_INFINITY;
    this.onChange?.();
  }
}
