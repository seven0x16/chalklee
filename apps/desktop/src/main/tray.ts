import { Menu, Tray, app, nativeImage } from "electron";
import path from "node:path";

const BADGE_ICON = "tray.png";
/** macOS draws a template image from its alpha alone, so it follows the menu bar's appearance. */
const TEMPLATE_ICON = "tray-template.png";

export interface AppTrayActions {
  show(): void;
  quit(): void;
}

export interface AppTray {
  /** Says where the window went, the first time it is hidden. */
  hint(): void;
  close(): void;
}

/** Beside the sources while developing, in resources inside a packaged app. */
function trayIconPath(file: string): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, file)
    : path.resolve(app.getAppPath(), "resources", file);
}

/**
 * The icon in the notification area (the menu bar on macOS). With the window hidden it is both the way back and the
 * only way to quit, so it carries those two actions and nothing else.
 */
export function createAppTray(actions: AppTrayActions): AppTray | null {
  const image = nativeImage.createFromPath(trayIconPath(process.platform === "darwin" ? TEMPLATE_ICON : BADGE_ICON));
  // Without an icon the window would be impossible to get back: the caller keeps the old close behaviour instead.
  if (image.isEmpty()) return null;
  if (process.platform === "darwin") image.setTemplateImage(true);
  const tray = new Tray(image);
  tray.setToolTip("ChalkLee");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "显示主窗口", click: actions.show },
    { type: "separator" },
    { label: "退出 ChalkLee", click: actions.quit }
  ]));
  if (process.platform === "win32") {
    tray.on("click", actions.show);
    tray.on("double-click", actions.show);
  }
  return {
    hint() {
      if (process.platform === "win32") {
        if (tray.isDestroyed()) return;
        tray.displayBalloon({ title: "ChalkLee 仍在运行", content: "窗口已收进任务栏的通知区域，点击这里的图标可以重新打开，右键退出。" });
      } else if (process.platform === "darwin") tray.popUpContextMenu();
    },
    close() {
      if (!tray.isDestroyed()) tray.destroy();
    }
  };
}
