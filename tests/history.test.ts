import {describe, expect, it} from "vitest";
import {createHistory, isDirty, pushHistory, redoHistory, undoHistory} from "../src/shared/history";

const snapshot = (id: number) => ({objects: [{id}], crop: null});

describe("editor history", () => {
  it("derives dirty state from the current history index", () => {
    const initial = createHistory(snapshot(0));
    const changed = pushHistory(initial, snapshot(1));
    expect(isDirty(changed)).toBe(true);
    expect(isDirty(undoHistory(changed))).toBe(false);
    expect(redoHistory(undoHistory(changed)).index).toBe(1);
  });

  it("drops redo entries when a new branch is added", () => {
    const history = pushHistory(pushHistory(createHistory(snapshot(0)), snapshot(1)), snapshot(2));
    const branch = pushHistory(undoHistory(history), snapshot(3));
    expect(branch.entries.map((entry) => (entry.objects[0] as {id: number}).id)).toEqual([0, 1, 3]);
  });

  it("caps history at fifty states", () => {
    let history = createHistory(snapshot(0));
    for (let id = 1; id <= 60; id += 1) history = pushHistory(history, snapshot(id));
    expect(history.entries).toHaveLength(50);
    expect((history.entries[0].objects[0] as {id: number}).id).toBe(11);
    expect(history.index).toBe(49);
  });
});
