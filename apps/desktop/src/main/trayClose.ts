export interface TrayCloseHost {
  /** A tray icon is showing, so the app can live on with no window. */
  tray(): boolean;
  /** The teacher's choice: hide in the notification area, or end the session as closing used to. */
  closeToTray(): boolean;
  /** The teacher asked to quit; the window must close for real now. */
  quitting(): boolean;
  hide(): void;
  quit(): void;
}

/**
 * Closing the main window keeps ChalkLee running in the tray instead of ending the session: documents stay open with
 * their unsaved edits, conversions keep going, and only the tray's own quit asks about anything. The app therefore
 * outlives its window, and a close is only a real close once the teacher chooses to quit — or turns the behaviour off.
 */
export function createTrayCloseGuard(host: TrayCloseHost) {
  let hinted = false;
  return {
    /** True when the close was turned into hiding the window. */
    close(): boolean {
      if (host.quitting() || !host.tray() || !host.closeToTray()) return false;
      host.hide();
      return true;
    },
    /**
     * No window is left. With the icon in place that is a session still running in the tray; without one — the
     * teacher turned the habit off, or the image never loaded — nothing could ever show a window again.
     */
    allWindowsClosed(): void {
      if (!host.tray() || !host.closeToTray()) host.quit();
    },
    /** The window sinking into the notification area is easy to miss, so the first hide says where it went. */
    takeHint(): boolean {
      if (hinted) return false;
      hinted = true;
      return true;
    }
  };
}
