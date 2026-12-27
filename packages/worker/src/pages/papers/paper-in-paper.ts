/**
 * The second layout, by the library paper-in-paper: what the reader uses gets more room, and the rest less. When a room
 * is too small for all that is in it, the paper that was used least is folded into a tab on the left edge, and is closed
 * some time later.
 */
import {
  buildPaperMap,
  createInitialState,
  createPaperStore,
  type PaperStore,
  resolvePaperCanvasConfig,
} from "@keyhole-koro/paper-in-paper/core";
import type { Engine, Placement } from "./engine.ts";
import { BAR, clamp, GAP, TABS } from "./layout.ts";

const config = resolvePaperCanvasConfig({
  // The edge of a paper lies above what it shows (papers.css).
  paperNode: { headerHeight: BAR, borderWidth: 0 },
  // The library's own least size, 160 × 96, is for a few words. A page in a frame needs more to be read. With the 340
  // of the simple layout it would close more: where a room is too small and only a paper with papers in it is left to
  // fold, the library closes that one with all that is in it.
  layout: { minPaperWidth: 240, minPaperHeight: 180 },
});

export function createEngine(): Engine {
  let store: PaperStore | undefined;
  return {
    kind: "pip",
    add(id, parentId, beforeId, title) {
      if (parentId === null) {
        const root = { id, title, description: "", content: null, parentId, childIds: [] };
        store = createPaperStore({ state: createInitialState(buildPaperMap([root]), config), config, rootId: id });
        return;
      }
      store?.dispatch({ type: "CREATE_CHILD_NODE", id, parentId, title, description: "", content: null });
      if (beforeId !== null && store?.getState().paperMap.has(beforeId))
        store.dispatch({ type: "MOVE_NODE", nodeId: id, targetParentId: parentId, insertBeforeId: beforeId });
    },
    remove(id) {
      if (id === store?.getSnapshot().rootId) store = undefined;
      else store?.dispatch({ type: "DELETE_NODE", nodeId: id });
    },
    move(id, parentId, beforeId) {
      store?.dispatch({ type: "MOVE_NODE", nodeId: id, targetParentId: parentId, insertBeforeId: beforeId });
      store?.dispatch({ type: "REVEAL_NODE", nodeId: id });
    },
    focus(id) {
      store?.dispatch({ type: "FOCUS_NODE", nodeId: id });
    },
    reveal(id) {
      store?.dispatch({ type: "REVEAL_NODE", nodeId: id });
      store?.dispatch({ type: "LABEL_CLICK_BOOST", nodeId: id });
    },
    title(id, title) {
      store?.dispatch({ type: "PATCH_NODE", nodeId: id, patch: { title } });
    },
    layout(width, height, rootBar) {
      const placement: Placement = { boxes: new Map(), dividers: [], labels: [], gone: [] };
      if (!store || width <= 0 || height <= 0) return placement;
      // The library gives the root a bar too. When it is to have none, its bar goes above the canvas, where nobody sees it.
      const above = rootBar ? 0 : BAR;
      store.setCanvasSize({ width, height: height + above });
      // The library has no place for its tabs: they lie at the left edge of the canvas, which is where the page begins.
      // As in the simple layout, everything moves over when there are some, and what has no room then is folded too.
      const edge = store.getSnapshot().indexLabels.length > 0 ? Math.min(TABS, width) : 0;
      if (edge > 0) store.setCanvasSize({ width: width - edge, height: height + above });
      const { layout, indexLabels, rootId, state } = store.getSnapshot();
      for (const [id, { allocatedRect: rect, policy, roomLayout }] of layout.entries) {
        if (policy.mode === "indexed-leaf" || rect.width <= 0 || rect.height <= 0) continue;
        const { x, y, width: w, height: h } = roomLayout.contentRect;
        // It lays papers edge to edge. Each leaves a gap at its left and above it, where the one beside it ends.
        const gap = id === rootId ? 0 : GAP;
        // The root keeps the whole canvas, and what it shows begins after the tabs.
        const [left, over] = id === rootId ? [0, edge] : [edge, 0];
        placement.boxes.set(id, {
          x: rect.x + gap + left,
          y: rect.y - above + gap,
          w: rect.width - gap + over,
          h: rect.height - gap,
          bar: policy.hasHeader && (rootBar || id !== rootId),
          content:
            policy.hasContent && w > 0 && h > 0
              ? { x: x + over, y: policy.headerHeight + y, w: w - gap, h: h - gap }
              : null,
        });
      }
      for (const { id, title, centerY, extent } of indexLabels) {
        const h = Math.min(extent, height);
        placement.labels.push({ id, title, y: clamp(centerY - above - h / 2, 0, height - h), h });
      }
      placement.gone = [...state.paperMap.keys()].filter((id) => !layout.entries.has(id));
      return placement;
    },
  };
}
