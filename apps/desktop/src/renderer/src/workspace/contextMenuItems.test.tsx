import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceDirectoryNode, WorkspaceFileNode } from "../../../shared/contracts";
import { workspaceContextMenuItems, type WorkspaceTreeFileActions } from "./contextMenuItems";

const root: WorkspaceDirectoryNode = { kind: "directory", id: "root", name: "workspace", path: "/workspace", children: [] };
const document: WorkspaceFileNode = {
  kind: "file", id: "a", fileId: "a", name: "第一讲.chalklee", path: "/workspace/第一讲.chalklee",
  extension: "chalklee", size: 1, modifiedAt: 1, status: "unparsed"
};
const folder: WorkspaceDirectoryNode = { kind: "directory", id: "f", name: "讲义", path: "/workspace/讲义", children: [] };

/** Only what a menu asks of the tree: the document's look is its editor's, reached through this one call. */
const actions = (extra: Partial<WorkspaceTreeFileActions>) => ({
  clipboard: null, busy: false, onCopy: vi.fn(), onPaste: vi.fn(), onMove: vi.fn(), onRename: vi.fn(),
  onDuplicate: vi.fn(), onTrash: vi.fn(), onCancelCut: vi.fn(), ...extra
});
const menu = (node: WorkspaceFileNode | WorkspaceDirectoryNode, fileActions: ReturnType<typeof actions>) =>
  workspaceContextMenuItems({ root, node, fileActions, onOpen: vi.fn() });
const labels = (items: ReturnType<typeof menu>) => items.map(item => item.label);

beforeEach(() => { vi.stubGlobal("window", { chalkLee: { platform: "win32" } }); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("文件树的另存为模板", () => {
  it("offers a ChalkLee document the way to keep its look as a template", () => {
    const onSaveAsTemplate = vi.fn();
    const items = menu(document, actions({ onSaveAsTemplate }));
    const item = items.find(candidate => candidate.label === "另存为模板…")!;
    expect(item).toBeTruthy();
    item.onSelect();
    expect(onSaveAsTemplate).toHaveBeenCalledWith(document);
  });

  it("offers it only on ChalkLee documents, and not while another file action runs", () => {
    expect(labels(menu(folder, actions({ onSaveAsTemplate: vi.fn() })))).not.toContain("另存为模板…");
    // 没有接过这个动作时，菜单里就没有这一项。
    expect(labels(menu(document, actions({})))).not.toContain("另存为模板…");
    const busy = menu(document, actions({ onSaveAsTemplate: vi.fn(), busy: true })).find(item => item.label === "另存为模板…");
    expect(busy?.disabled).toBe(true);
  });
});
