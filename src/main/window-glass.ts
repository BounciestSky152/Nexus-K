import { execFile } from 'node:child_process';

/**
 * Frosted glass (Settings > Appearance: Background Off with Panel opacity below 100%):
 * the launcher window is created see-through, so the desktop shows behind its panels.
 * A window can only be made see-through when it is created, so the choice applies at
 * the next start. Steam's Gaming Mode has no desktop behind the window.
 */

/** The X11 window ID inside an Electron native window handle (X11 and Xwayland). */
export function x11WindowId(handle: Buffer): number | undefined {
  if (handle.length >= 8) {
    const id = handle.readBigUInt64LE(0);
    return id > 0n && id <= 0xffffffffn ? Number(id) : undefined;
  }
  return handle.length >= 4 ? handle.readUInt32LE(0) || undefined : undefined;
}

type Run = (file: string, args: string[], options: { timeout: number }, done: (error: Error | null) => void) => unknown;

/**
 * Asks the desktop to blur what is behind the window, so it reads as fogged glass.
 * KDE Plasma reads _KDE_NET_WM_BLUR_BEHIND_REGION, and a region with no rectangles
 * means the whole window. Hyprland and picom blur see-through windows by their own
 * rules. Elsewhere the desktop shows through clearly, under the panels' tint.
 */
export function requestBlurBehind(handle: Buffer, environment: NodeJS.ProcessEnv = process.env, run: Run = execFile): boolean {
  if (process.platform !== 'linux' || !environment.DISPLAY) return false;
  const id = x11WindowId(handle);
  if (!id) return false;
  run('xprop', ['-id', `0x${id.toString(16)}`, '-f', '_KDE_NET_WM_BLUR_BEHIND_REGION', '32c', '-set', '_KDE_NET_WM_BLUR_BEHIND_REGION', '0'],
    { timeout: 5000 }, () => { /* No xprop here: the glass stays clear. */ });
  return true;
}

/** Whether the desktop blurs what is behind see-through windows: KDE Plasma and Hyprland do by default. */
export function desktopBlursGlass(environment: NodeJS.ProcessEnv = process.env): boolean {
  return /\b(kde|plasma|hyprland)\b/i.test(environment.XDG_CURRENT_DESKTOP ?? '') || environment.KDE_FULL_SESSION === 'true' || Boolean(environment.HYPRLAND_INSTANCE_SIGNATURE);
}

/** The launcher's own arguments for a restart, without a game shortcut's one-time launch request. */
export function relaunchArguments(argv: string[]): string[] {
  const result: string[] = [];
  for (let index = 0; index < argv.length; index++) {
    if (argv[index] === '--launch-game') { index++; continue; }
    result.push(argv[index]);
  }
  return result;
}
