import { describe, expect, it, vi } from "vitest";
import { CommandHistory } from "./CommandHistory";

function setter(target: { value: number }, from: number, to: number, mergeKey?: string) {
  return {
    mergeKey,
    execute: () => {
      target.value = to;
    },
    undo: () => {
      target.value = from;
    },
  };
}

describe("CommandHistory", () => {
  it("runs a command when it is pushed and walks it back and forth", () => {
    const history = new CommandHistory();
    const target = { value: 0 };

    history.push(setter(target, 0, 5));
    expect(target.value).toBe(5);
    expect(history.canUndo()).toBe(true);
    expect(history.canRedo()).toBe(false);

    expect(history.undo()).toBe(true);
    expect(target.value).toBe(0);
    expect(history.canRedo()).toBe(true);

    expect(history.redo()).toBe(true);
    expect(target.value).toBe(5);
  });

  it("reports when there is nothing to undo or redo", () => {
    const history = new CommandHistory();
    expect(history.undo()).toBe(false);
    expect(history.redo()).toBe(false);
  });

  it("drops the redo stack when a new command is pushed", () => {
    const history = new CommandHistory();
    const target = { value: 0 };
    history.push(setter(target, 0, 1));
    history.undo();
    history.push(setter(target, 0, 2));
    expect(history.canRedo()).toBe(false);
  });

  it("folds quick edits with the same key into one undo step", () => {
    const history = new CommandHistory();
    const target = { value: 0 };

    // Typing "1", "12", "123" into a number field.
    history.push(setter(target, 0, 1, "x"), 1000);
    history.push(setter(target, 1, 12, "x"), 1200);
    history.push(setter(target, 12, 123, "x"), 1400);
    expect(target.value).toBe(123);

    history.undo();
    expect(target.value).toBe(0);
    expect(history.canUndo()).toBe(false);

    history.redo();
    expect(target.value).toBe(123);
  });

  it("keeps edits apart when the key differs or time has passed", () => {
    const history = new CommandHistory();
    const target = { value: 0 };

    history.push(setter(target, 0, 1, "x"), 1000);
    history.push(setter(target, 1, 2, "y"), 1100);
    history.push(setter(target, 2, 3, "y"), 5000);

    history.undo();
    expect(target.value).toBe(2);
    history.undo();
    expect(target.value).toBe(1);
    history.undo();
    expect(target.value).toBe(0);
  });

  it("does not fold an edit into one that was undone and redone", () => {
    const history = new CommandHistory();
    const target = { value: 0 };
    history.push(setter(target, 0, 1, "x"), 1000);
    history.undo();
    history.redo();
    history.push(setter(target, 1, 2, "x"), 1050);
    history.undo();
    expect(target.value).toBe(1);
  });

  it("tells its listener about every change", () => {
    const history = new CommandHistory();
    const onChange = vi.fn();
    history.onChange = onChange;
    const target = { value: 0 };
    history.push(setter(target, 0, 1));
    history.undo();
    history.redo();
    history.clear();
    expect(onChange).toHaveBeenCalledTimes(4);
  });
});
