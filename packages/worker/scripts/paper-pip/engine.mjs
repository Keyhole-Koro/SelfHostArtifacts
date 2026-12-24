// The paper-in-paper layout for the viewer's papers (src/ui/paper-client.ts).
//
// scripts/build-paper-pip.mjs bundles this file with @keyhole-koro/paper-in-paper/core (the
// library without React) into src/ui/paper-pip.generated.ts, which the worker serves at
// /assets/paper-pip.js. The viewer loads it only when the reader picks this layout.
//
// One engine lays out one canvas: the page's frame area, or one floating paper. The viewer
// tells the engine what is open (add, remove, move) and what the reader touches (focus), and
// asks it where everything goes (layout). The library decides the sizes from attention: a
// paper the reader does not touch gets smaller, and when a room runs out of space, its least
// used paper folds into a tab on the left edge ("indexed"), and folded papers close later.
import {
  buildPaperMap,
  createInitialState,
  createPaperStore,
  getDescendantIds,
  resolvePaperCanvasConfig,
} from "@keyhole-koro/paper-in-paper/core";

/**
 * @param {{ bar?: number }} [options] bar: the height of a paper's bar, in px.
 */
function createEngine(options) {
  const bar = (options && options.bar) || 34;
  // A paper holds a page or a PDF in a frame: below about 240 × 180 px there is little to read,
  // so a room folds its least used paper before any gets smaller than that (the library's own
  // smallest, 160 × 96, suits short text).
  const config = resolvePaperCanvasConfig({
    paperNode: { headerHeight: bar },
    layout: { minPaperWidth: 240, minPaperHeight: 180 },
  });
  /** @type {ReturnType<typeof createPaperStore> | null} */
  let store = null;
  let root = null;
  const ids = new Set();

  const paper = (id, title, parentId) => ({
    id,
    title: title || "",
    description: "",
    content: null,
    parentId,
    childIds: [],
  });
  const dispatch = (command) => store && store.dispatch(command);

  return {
    kind: "pip",

    /** A paper opened in this canvas; the first one is the canvas's root. */
    add(id, parentId, beforeId, title) {
      if (ids.has(id)) return;
      if (!store) {
        root = id;
        store = createPaperStore({
          state: createInitialState(buildPaperMap([paper(id, title, null)]), config),
          config,
          rootId: id,
        });
        ids.add(id);
        return;
      }
      if (!ids.has(parentId)) return;
      dispatch({ type: "CREATE_CHILD_NODE", id, parentId, title: title || "", description: "", content: null });
      ids.add(id);
      if (beforeId && ids.has(beforeId))
        dispatch({ type: "MOVE_NODE", nodeId: id, targetParentId: parentId, insertBeforeId: beforeId });
    },

    /** A paper closed, with everything inside it. */
    remove(id) {
      if (!ids.has(id)) return;
      if (id === root) {
        store = null;
        root = null;
        ids.clear();
        return;
      }
      const gone = [id, ...getDescendantIds(store.getState().paperMap, id)];
      dispatch({ type: "DELETE_NODE", nodeId: id });
      for (const g of gone) ids.delete(g);
    },

    /** A paper moved to another place in this canvas. */
    move(id, parentId, beforeId) {
      if (!ids.has(id) || !ids.has(parentId) || id === root) return;
      dispatch({
        type: "MOVE_NODE",
        nodeId: id,
        targetParentId: parentId,
        insertBeforeId: beforeId && ids.has(beforeId) ? beforeId : null,
      });
      dispatch({ type: "REVEAL_NODE", nodeId: id });
    },

    /** The reader touched a paper. */
    focus(id) {
      if (ids.has(id)) dispatch({ type: "FOCUS_NODE", nodeId: id });
    },

    /** The reader asked for a folded paper back (its tab, or its link again). */
    reveal(id) {
      if (!ids.has(id)) return;
      dispatch({ type: "REVEAL_NODE", nodeId: id });
      dispatch({ type: "LABEL_CLICK_BOOST", nodeId: id });
    },

    title(id, title) {
      if (ids.has(id)) dispatch({ type: "PATCH_NODE", nodeId: id, patch: { title: title || "" } });
    },

    /**
     * Where everything goes in a canvas of width × height. Without a bar for the root (the
     * page's own frame), the library's root header is laid out above the canvas and cut off.
     *
     * boxes: id → { x, y, w, h, bar, content }, in canvas px; content is relative to the box,
     * or null when the paper's own content is folded away. A folded paper with nothing open
     * inside has no box: only its tab. labels: the tabs, on the left edge. gone: papers the
     * library closed, for the viewer to close too.
     */
    layout(width, height, rootBar) {
      const placement = { boxes: new Map(), dividers: [], labels: [], gone: [] };
      if (!store || width <= 0 || height <= 0) return placement;
      const shift = rootBar ? 0 : bar;
      store.setCanvasSize({ width, height: height + shift });
      const { layout, indexLabels } = store.getSnapshot();
      for (const [id, entry] of layout.entries) {
        if (!ids.has(id)) continue;
        const r = entry.allocatedRect,
          policy = entry.policy,
          c = entry.roomLayout.contentRect;
        if (policy.mode === "indexed-leaf" || r.width <= 0 || r.height <= 0) continue;
        const content =
          policy.hasContent && c.width > 0 && c.height > 0
            ? { x: c.x, y: policy.headerHeight + c.y, w: c.width, h: c.height }
            : null;
        placement.boxes.set(id, {
          x: r.x,
          y: r.y - shift,
          w: r.width,
          h: r.height,
          bar: policy.hasHeader && !(id === root && !rootBar),
          content,
        });
      }
      for (const id of ids) if (!layout.entries.has(id)) placement.gone.push(id);
      for (const label of indexLabels) {
        if (!ids.has(label.id)) continue;
        const h = Math.min(label.extent, height);
        placement.labels.push({
          id: label.id,
          title: label.title,
          y: Math.max(0, Math.min(label.centerY - shift - h / 2, height - h)),
          h,
        });
      }
      return placement;
    },
  };
}

globalThis.PaperPip = { createEngine };
