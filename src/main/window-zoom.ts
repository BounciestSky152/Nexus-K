// The layout is designed for a 1440x900 window. Larger windows scale the
// whole interface up so it fills high-resolution screens instead of
// spreading small controls. Sizes are in device-independent pixels, so OS
// display scaling is already accounted for. Settings > Appearance > Interface
// size makes everything larger or smaller on top of that.
const BASE_WIDTH = 1440, BASE_HEIGHT = 900, MAX_ZOOM = 3;
export const interfaceScales = [85, 100, 115, 130, 150] as const;

export function resolutionZoom(width: number, height: number, scale = 100): number {
  const factor = Math.max(1, Math.min(width / BASE_WIDTH, height / BASE_HEIGHT));
  const size = Number.isFinite(scale) ? Math.max(50, Math.min(200, scale)) / 100 : 1;
  if (!Number.isFinite(factor)) return size;
  return Math.max(0.5, Math.min(MAX_ZOOM, Math.round(factor * size * 20) / 20));
}
