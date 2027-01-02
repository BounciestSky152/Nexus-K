import { describe, expect, it, vi } from 'vitest';
import { desktopBlursGlass, relaunchArguments, requestBlurBehind, x11WindowId } from './window-glass';

describe('window glass', () => {
  it('reads the X11 window ID from 4- and 8-byte handles', () => {
    const wide = Buffer.alloc(8); wide.writeBigUInt64LE(0x3a00007n);
    const narrow = Buffer.alloc(4); narrow.writeUInt32LE(0x3a00007);
    expect(x11WindowId(wide)).toBe(0x3a00007);
    expect(x11WindowId(narrow)).toBe(0x3a00007);
    expect(x11WindowId(Buffer.alloc(8))).toBeUndefined();
    expect(x11WindowId(Buffer.alloc(2))).toBeUndefined();
  });

  it('asks KDE to blur behind the whole window', () => {
    if (process.platform !== 'linux') return;
    const handle = Buffer.alloc(8); handle.writeBigUInt64LE(0x4c0000an);
    const run = vi.fn();
    expect(requestBlurBehind(handle, { DISPLAY: ':0' }, run)).toBe(true);
    expect(run).toHaveBeenCalledWith('xprop', ['-id', '0x4c0000a', '-f', '_KDE_NET_WM_BLUR_BEHIND_REGION', '32c', '-set', '_KDE_NET_WM_BLUR_BEHIND_REGION', '0'], { timeout: 5000 }, expect.any(Function));
    expect(requestBlurBehind(handle, {}, run)).toBe(false);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('knows which desktops blur behind see-through windows', () => {
    expect(desktopBlursGlass({ XDG_CURRENT_DESKTOP: 'KDE' })).toBe(true);
    expect(desktopBlursGlass({ XDG_CURRENT_DESKTOP: 'Hyprland' })).toBe(true);
    expect(desktopBlursGlass({ HYPRLAND_INSTANCE_SIGNATURE: 'abc' })).toBe(true);
    expect(desktopBlursGlass({ XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' })).toBe(false);
    expect(desktopBlursGlass({})).toBe(false);
  });

  it('restarts without repeating a shortcut game launch', () => {
    expect(relaunchArguments(['/app', '--launch-game', 'abc', '--nexus-profile', '/home/p'])).toEqual(['/app', '--nexus-profile', '/home/p']);
    expect(relaunchArguments(['/app', '--no-sandbox'])).toEqual(['/app', '--no-sandbox']);
  });
});
