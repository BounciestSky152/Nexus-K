import { useEffect, useRef } from 'react';
import type { BackgroundKind } from './theme';

/**
 * Reactive backgrounds: canvas scenes that follow the pointer and pulse on
 * clicks, keys, scrolling and controller focus moves. Each scene is an
 * original design in the spirit of an Xbox dashboard era (no logos or copied
 * artwork). They follow the accent color and light/dark theme; Dim and Panel
 * opacity apply on top through CSS. With Motion off (or reduced motion) they
 * draw still frames that only update on input.
 */
type Rgb = [number, number, number];
type Ripple = { x: number; y: number; age: number; strength: number };
export interface Frame {
  ctx: CanvasRenderingContext2D; w: number; h: number; size: number; scale: number;
  time: number; dt: number; px: number; py: number; energy: number; ripples: Ripple[];
  rgb: Rgb; light: boolean; animate: boolean; kicks: number;
}
type Scene = (frame: Frame) => void;

const FRAME_MS = 1000 / 30;

function accentRgb(): Rgb {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--accent-rgb');
  const parts = value.split(',').map(part => Number(part.trim()));
  return parts.length === 3 && parts.every(Number.isFinite) ? parts as Rgb : [101, 169, 69];
}
const rgba = ([r, g, b]: Rgb, alpha: number, boost = 0) =>
  `rgba(${Math.min(255, Math.round(r + boost))}, ${Math.min(255, Math.round(g + boost))}, ${Math.min(255, Math.round(b + boost))}, ${Math.max(0, Math.min(1, alpha))})`;
function random(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** Hue-shifted companion of the accent, for scenes that want a second light. */
function shifted([r, g, b]: Rgb): Rgb { return [b, r, g]; }
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
}
const rippleBoost = (frame: Frame, x: number, y: number) => frame.ripples.reduce((sum, ripple) => {
  const distance = Math.hypot(x - ripple.x * frame.w, (y - ripple.y * frame.h) / .7) / frame.size;
  return sum + Math.max(0, 1 - Math.abs(distance - ripple.age * 1.1) * 7) * (1 - ripple.age) * ripple.strength;
}, 0);

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const mix = ([r, g, b]: Rgb, t: number, to = 255): Rgb => [r + (to - r) * t, g + (to - g) * t, b + (to - b) * t];
const scaled = ([r, g, b]: Rgb, k: number): Rgb => [r * k, g * k, b * k];

/** A livelier, brighter take on the accent for glowing light: more saturated, never dim. */
function vivid([r, g, b]: Rgb): Rgb {
  const mean = (r + g + b) / 3;
  const spread = ([r, g, b] as Rgb).map(value => Math.max(0, Math.min(255, mean + (value - mean) * 1.4))) as Rgb;
  const peak = Math.max(...spread, 1);
  return spread.map(value => Math.min(255, value * Math.max(1, 200 / peak))) as Rgb;
}

/**
 * Fusion (original Xbox era): cells of glowing green plasma drift through a dark chamber. Where two meet
 * they fuse into one, and later pull apart again; each carries a bright nucleus. The pointer draws the
 * cells gently towards it; clicks, keys and controller moves push them apart and make every nucleus flare.
 */
function fusion(): Scene {
  const next = random(0xf05e);
  // Slow, never-repeating paths (two waves per axis), so the cells wander the whole screen and cross often.
  const cells = Array.from({ length: 14 }, (_, i) => {
    const r = i < 4 ? .22 + next() * .06 : i < 9 ? .14 + next() * .06 : .08 + next() * .05;
    return {
      ux: .1 + ((i * .37 + next() * .2) % 1) * .8, uy: .15 + next() * .7,
      ax: .1 + next() * .16, ay: .08 + next() * .14, bx: .04 + next() * .08, by: .04 + next() * .08,
      fx: .035 + next() * .06, fy: .03 + next() * .06, gx: .07 + next() * .09, gy: .06 + next() * .09,
      px: next() * 6.283, py: next() * 6.283, qx: next() * 6.283, qy: next() * 6.283,
      r, breathe: .5 + next() * .7, phase: next() * 6.283,
    };
  });
  const motes = Array.from({ length: 48 }, () => ({ x: next(), y: next(), depth: .3 + next() * .7, drift: next() * 6.283, twinkle: next() * 6.283 }));
  // Faint, far-off cells in the haze behind, for depth.
  const ghosts = Array.from({ length: 6 }, () => ({ x: next(), y: next(), r: .12 + next() * .14, speed: .02 + next() * .03, phase: next() * 6.283 }));
  const grid = document.createElement('canvas'), bloom = document.createElement('canvas');
  const gctx = grid.getContext('2d'), bctx = bloom.getContext('2d');
  let field = new Float32Array(0), image: ImageData | undefined, waveX = new Float32Array(0), waveY = new Float32Array(0);
  let lut = new Uint8ClampedArray(0), lutKey = '';
  const LUT_SIZE = 512, LUT_SCALE = 256, SURFACE = .5;
  const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

  // Field value to colour: a faint halo outside each cell, a bright membrane at its surface and glowing
  // plasma inside that grows hotter towards the nuclei.
  function buildLut(rgb: Rgb, light: boolean) {
    const glow = vivid(rgb), table = new Uint8ClampedArray(LUT_SIZE * 4);
    const rim: Rgb = light ? mix(glow, .25, 0) : mix(glow, .5);
    for (let i = 0; i < LUT_SIZE; i++) {
      const v = i / LUT_SCALE;
      const inside = smooth(SURFACE - .024, SURFACE + .024, v);
      const membrane = Math.exp(-(((v - SURFACE - .036) / .06) ** 2));
      // Dim just inside the membrane, hotter and whiter towards the middle, like a lit lens.
      const heat = smooth(SURFACE, 1.25, v);
      const halo = (1 - inside) * (light ? .18 : .45) * (Math.min(1, v / SURFACE) ** 3);
      const plasma: Rgb = light ? mix(glow, .7 - heat * .45) : mix(glow, .05 + heat * .55);
      const body = light ? .22 + heat * .45 : .16 + heat * .62;
      const cell: Rgb = plasma.map((value, c) => value + (rim[c] - value) * membrane) as Rgb;
      const alpha = inside * Math.max(body, membrane * (light ? .8 : .95)) + halo;
      const color: Rgb = cell.map((value, c) => glow[c] + (value - glow[c]) * inside) as Rgb;
      table.set([color[0], color[1], color[2], alpha * 255], i * 4);
    }
    return table;
  }

  return f => {
    const { ctx, w, h, size, rgb, light, time, energy } = f;
    if (!gctx) return;
    const glow = vivid(rgb);
    const key = `${rgb.join()}:${light}`;
    if (key !== lutKey) { lut = buildLut(rgb, light); lutKey = key; }

    // The chamber: deep green-black, lit softly from the upper left.
    const back = ctx.createRadialGradient(w * .42, h * .38, 0, w * .5, h * .5, Math.hypot(w, h) * .62);
    back.addColorStop(0, light ? '#f4f7f3' : rgba(scaled(glow, .16), 1));
    back.addColorStop(1, light ? '#dfe5df' : rgba(scaled(glow, .03), 1));
    ctx.fillStyle = back; ctx.fillRect(0, 0, w, h);
    for (const ghost of ghosts) {
      const x = (ghost.x + Math.sin(time * ghost.speed + ghost.phase) * .12 + (f.px - .5) * .015) * w;
      const y = (ghost.y + Math.cos(time * ghost.speed * .8 + ghost.phase) * .1) * h, radius = ghost.r * size;
      const haze = ctx.createRadialGradient(x, y, 0, x, y, radius);
      haze.addColorStop(0, rgba(glow, light ? .1 : .09)); haze.addColorStop(.6, rgba(glow, light ? .04 : .035)); haze.addColorStop(1, rgba(glow, 0));
      ctx.fillStyle = haze; ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }

    // Specks drifting up through the chamber, behind the cells.
    ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';
    for (const mote of motes) {
      const y = ((mote.y - time * .006 * mote.depth) % 1 + 1) % 1;
      const x = mote.x + Math.sin(time * .2 + mote.drift) * .015 + (f.px - .5) * .02 * mote.depth;
      const alpha = (.18 + .22 * Math.sin(time * 1.1 + mote.twinkle)) * mote.depth;
      const radius = size * (.0015 + .0025 * mote.depth);
      ctx.fillStyle = rgba(light ? scaled(glow, .6) : mix(glow, .4), alpha * (light ? .7 : 1));
      ctx.beginPath(); ctx.arc(x * w, y * h, radius, 0, 6.283); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';

    // Where each cell is now: its own path, drawn towards the pointer, pushed away by recent clicks.
    const placed = cells.map(cell => {
      let x = w * (cell.ux + cell.ax * Math.sin(time * cell.fx + cell.px) + cell.bx * Math.sin(time * cell.gx + cell.qx));
      let y = h * (cell.uy + cell.ay * Math.sin(time * cell.fy + cell.py) + cell.by * Math.sin(time * cell.gy + cell.qy));
      const pull = Math.exp(-((Math.hypot(f.px * w - x, f.py * h - y) / (size * .5)) ** 2)) * .07;
      x += (f.px * w - x) * pull; y += (f.py * h - y) * pull;
      let flare = 0;
      for (const ripple of f.ripples) {
        const dx = x - ripple.x * w, dy = y - ripple.y * h, distance = Math.hypot(dx, dy) || 1;
        const reach = Math.exp(-((distance / (size * .55)) ** 2)) * ripple.strength;
        const push = size * .07 * reach * Math.sin(Math.min(1, ripple.age) * Math.PI);
        x += dx / distance * push; y += dy / distance * push;
        flare += reach * (1 - ripple.age);
      }
      const radius = size * cell.r * (1 + .07 * Math.sin(time * cell.breathe + cell.phase));
      return { x, y, radius, flare, cell };
    });

    // The plasma: a field summed from every cell at a lower resolution, coloured through the table and
    // smoothly scaled up. Cells fuse wherever their fields overlap past the surface level.
    const step = Math.max(1.5, size / 380);
    const gw = Math.ceil(w / step) + 1, gh = Math.ceil(h / step) + 1;
    if (grid.width !== gw || grid.height !== gh || !image) {
      grid.width = gw; grid.height = gh; field = new Float32Array(gw * gh); image = gctx.createImageData(gw, gh);
      waveX = new Float32Array(gw); waveY = new Float32Array(gh);
    }
    field.fill(0);
    for (const { x, y, radius } of placed) {
      const gx = x / step, gy = y / step, gr = radius / step, gr2 = gr * gr;
      const x0 = Math.max(0, Math.floor(gx - gr - 1)), x1 = Math.min(gw - 1, Math.ceil(gx + gr));
      const y0 = Math.max(0, Math.floor(gy - gr - 1)), y1 = Math.min(gh - 1, Math.ceil(gy + gr));
      for (let row = y0; row <= y1; row++) {
        const dy = row + .5 - gy, dy2 = dy * dy;
        if (dy2 >= gr2) continue;
        const offset = row * gw;
        for (let column = x0; column <= x1; column++) {
          const dx = column + .5 - gx, q = (dx * dx + dy2) / gr2;
          if (q < 1) { const k = 1 - q; field[offset + column] += k * k; }
        }
      }
    }
    // Slow swirls inside the plasma.
    const wave = 6.283 / (size * .32);
    for (let column = 0; column < gw; column++) waveX[column] = Math.sin(column * step * wave + time * .5);
    for (let row = 0; row < gh; row++) waveY[row] = Math.sin(row * step * wave * 1.3 - time * .37);
    const data = image.data;
    for (let row = 0, i = 0; row < gh; row++) {
      const swirl = waveY[row] * .07;
      for (let column = 0; column < gw; column++, i++) {
        const value = field[i];
        if (value < .015) { data[i * 4 + 3] = 0; continue; }
        const shaped = value + swirl * waveX[column] * Math.min(1, value * 1.6);
        const index = Math.max(0, Math.min(LUT_SIZE - 1, (shaped * LUT_SCALE) | 0)) * 4;
        data[i * 4] = lut[index]; data[i * 4 + 1] = lut[index + 1]; data[i * 4 + 2] = lut[index + 2]; data[i * 4 + 3] = lut[index + 3];
      }
    }
    gctx.putImageData(image, 0, 0);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    // Bloom: the plasma, blurred and added back, so membranes and cores glow into the dark.
    if (!light && bctx) {
      if (bloom.width !== gw || bloom.height !== gh) { bloom.width = gw; bloom.height = gh; }
      bctx.clearRect(0, 0, gw, gh); bctx.filter = `blur(${Math.max(2, 7 / step)}px)`; bctx.drawImage(grid, 0, 0); bctx.filter = 'none';
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = .55;
      ctx.drawImage(bloom, 0, 0, gw * step, gh * step);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    }
    ctx.drawImage(grid, 0, 0, gw * step, gh * step);

    // Nuclei: a hot core in every cell, wobbling gently, flaring on input.
    ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';
    for (const { x, y, radius, flare, cell } of placed) {
      const intensity = Math.min(1.6, (.5 + energy * .35 + flare * .8) * (.85 + .15 * Math.sin(time * 1.7 + cell.phase)));
      const nx = x + Math.sin(time * .9 + cell.phase) * radius * .06, ny = y + Math.cos(time * .7 + cell.phase) * radius * .06;
      const core = radius * .4;
      const nucleus = ctx.createRadialGradient(nx, ny, 0, nx, ny, core);
      if (light) {
        nucleus.addColorStop(0, `rgba(255, 255, 255, ${Math.min(1, .85 * intensity)})`);
        nucleus.addColorStop(.18, rgba(mix(glow, .35), .7 * intensity));
        nucleus.addColorStop(.55, rgba(glow, .22 * intensity));
      } else {
        nucleus.addColorStop(0, `rgba(255, 255, 255, ${Math.min(1, .8 * intensity)})`);
        nucleus.addColorStop(.14, rgba(mix(glow, .45), .65 * intensity));
        nucleus.addColorStop(.5, rgba(glow, .2 * intensity));
      }
      nucleus.addColorStop(1, rgba(glow, 0));
      ctx.fillStyle = nucleus; ctx.beginPath(); ctx.arc(nx, ny, core, 0, 6.283); ctx.fill();
    }
    // Fusion: a flash where two cells' membranes first join, fading as they become one.
    for (let a = 0; a < placed.length; a++) {
      for (let b = a + 1; b < placed.length; b++) {
        const one = placed[a], two = placed[b];
        const distance = Math.hypot(one.x - two.x, one.y - two.y), touch = (one.radius + two.radius) * .56;
        const spark = Math.exp(-(((distance - touch) / (size * .035)) ** 2)) * (.55 + energy * .3);
        if (spark < .04) continue;
        const t = one.radius / (one.radius + two.radius), x = one.x + (two.x - one.x) * t, y = one.y + (two.y - one.y) * t;
        const reach = Math.min(one.radius, two.radius) * .45;
        const flash = ctx.createRadialGradient(x, y, 0, x, y, reach);
        flash.addColorStop(0, light ? rgba(mix(glow, .2, 0), .5 * spark) : `rgba(255, 255, 255, ${.55 * spark})`);
        flash.addColorStop(.3, rgba(light ? glow : mix(glow, .4), .35 * spark)); flash.addColorStop(1, rgba(glow, 0));
        ctx.fillStyle = flash; ctx.fillRect(x - reach, y - reach, reach * 2, reach * 2);
      }
    }
    ctx.globalCompositeOperation = 'source-over';

    const vignette = ctx.createRadialGradient(w / 2, h / 2, size * .35, w / 2, h / 2, Math.hypot(w, h) * .62);
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)'); vignette.addColorStop(1, light ? 'rgba(210, 218, 210, .55)' : 'rgba(0, 0, 0, .6)');
    ctx.fillStyle = vignette; ctx.fillRect(0, 0, w, h);
  };
}

/** Brushed steel: long horizontal grain with slow banding, tileable in both directions. */
function brushedTexture(light: boolean): HTMLCanvasElement {
  const W = 512, H = 256, canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const c = canvas.getContext('2d');
  if (!c) return canvas;
  const image = c.createImageData(W, H), next = random(0xb1ade), row = new Float32Array(W), K = 28;
  for (let y = 0; y < H; y++) {
    const band = .035 * Math.sin(y / H * 6.283 * 2 + 1.3) + .025 * Math.sin(y / H * 6.283 * 7 + .4) + (next() - .5) * .05;
    for (let x = 0; x < W; x++) row[x] = next();
    let sum = 0;
    for (let k = -K; k <= K; k++) sum += row[(k + W) % W];
    for (let x = 0; x < W; x++) {
      const grain = (sum / (2 * K + 1) - .5) * 2.4 + (row[x] - .5) * .06;
      sum += row[(x + K + 1) % W] - row[(x - K + W) % W];
      const v = .5 + band + grain;
      const tone = light ? 188 + v * 50 : 96 + v * 64;
      const i = (y * W + x) * 4;
      image.data[i] = tone - 4; image.data[i + 1] = tone; image.data[i + 2] = tone + 6; image.data[i + 3] = 255;
    }
  }
  c.putImageData(image, 0, 0);
  return canvas;
}

/**
 * Metal (Xbox 360 blades era): brushed-steel blades stacked from the right, each with a bevelled, curved
 * edge lit by a strip of accent light. The light catches the grain where the pointer is; clicks and keys
 * slide the next blade forward.
 */
function metal(): Scene {
  const blades = 5;
  let texture: HTMLCanvasElement | undefined, pattern: CanvasPattern | null = null, textureLight: boolean | undefined;
  let selected = 0, slide = 0, lastKicks = 0;
  return f => {
    const { ctx, w, h, size, rgb, light, time, energy, scale } = f;
    if (textureLight !== light || !texture) { texture = brushedTexture(light); pattern = ctx.createPattern(texture, 'repeat'); textureLight = light; }
    if (f.kicks !== lastKicks) { selected = (selected + f.kicks - lastKicks) % blades; lastKicks = f.kicks; }
    slide += (selected - slide) * Math.min(1, f.dt * 6 || 1);
    const glow = vivid(rgb);

    const back = ctx.createLinearGradient(0, 0, 0, h);
    back.addColorStop(0, light ? '#eef1f4' : '#15181c'); back.addColorStop(1, light ? '#cfd5db' : '#060708');
    ctx.fillStyle = back; ctx.fillRect(0, 0, w, h);
    const leak = ctx.createRadialGradient(w * .2, h * .5, 0, w * .2, h * .5, size * .85);
    leak.addColorStop(0, rgba(glow, light ? .3 : .34)); leak.addColorStop(.5, rgba(glow, light ? .08 : .1)); leak.addColorStop(1, rgba(glow, 0));
    ctx.fillStyle = leak; ctx.fillRect(0, 0, w, h);

    // Where the light falls across the blades: it follows the pointer, with a slow glint sweeping through.
    const lightX = w * (.35 + f.px * .55);
    const sweep = ((time * .07) % 1.8 - .4) * w;
    const edge = (i: number) => {
      const depth = i - slide, raised = Math.max(0, 1 - Math.abs(depth));
      const left = w * (.36 + i * .12) - raised * w * .045 + (f.px - .5) * w * .02 * (i + 1) + Math.sin(time * .45 + i) * w * .003;
      const top = h * (.05 + i * .03), bottom = h * (.95 - i * .03), bow = w * (.075 + i * .005);
      return { left, top, bottom, bow, raised };
    };
    const curve = (e: ReturnType<typeof edge>, dx = 0) => { ctx.moveTo(e.left + dx, e.top); ctx.quadraticCurveTo(e.left - e.bow + dx, h / 2, e.left + dx, e.bottom); };

    for (let i = 0; i < blades; i++) {
      const e = edge(i);
      const shade = .62 + i * .09 + e.raised * .12;
      // The shadow this blade casts on the one behind it: nested strokes along the edge, darkest at the edge.
      // The blade drawn next covers their right half.
      if (i > 0) {
        const reach = size * (.05 + e.raised * .03);
        ctx.lineCap = 'butt'; ctx.strokeStyle = `rgba(0, 0, 0, ${light ? .05 : .11})`;
        for (let k = 1; k <= 6; k++) { ctx.lineWidth = reach * 2 * k / 6; ctx.beginPath(); curve(e); ctx.stroke(); }
      }
      ctx.save();
      ctx.beginPath(); curve(e); ctx.lineTo(w + 4, e.bottom + h * .025); ctx.lineTo(w + 4, e.top - h * .025); ctx.closePath();
      ctx.clip();
      // Brushed steel, the grain running along the blade.
      if (pattern) {
        pattern.setTransform(new DOMMatrix().translate(e.left, i * 97).scale(Math.max(.6, scale * 1.2)));
        ctx.fillStyle = pattern; ctx.fillRect(e.left - e.bow, 0, w - e.left + e.bow + 4, h);
      }
      // Blades further back sit in shadow; the raised one catches more light.
      ctx.fillStyle = `rgba(${light ? '255, 255, 255' : '0, 0, 0'}, ${light ? (1 - shade) * .25 : (1 - shade) * .9})`;
      ctx.fillRect(0, 0, w, h);
      // The bow: light along the bevel, a dip just behind it, then the flat face.
      const face = ctx.createLinearGradient(e.left - e.bow, 0, e.left - e.bow + size * .34, 0);
      face.addColorStop(0, `rgba(255, 255, 255, ${light ? .45 : .26})`);
      face.addColorStop(.12, 'rgba(0, 0, 0, 0)');
      face.addColorStop(.35, `rgba(0, 0, 0, ${light ? .1 : .28})`);
      face.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = face; ctx.fillRect(0, 0, w, h);
      const fall = ctx.createLinearGradient(0, e.top, 0, e.bottom);
      fall.addColorStop(0, `rgba(255, 255, 255, ${light ? .14 : .08})`); fall.addColorStop(.55, 'rgba(0, 0, 0, 0)'); fall.addColorStop(1, `rgba(0, 0, 0, ${light ? .12 : .32})`);
      ctx.fillStyle = fall; ctx.fillRect(0, 0, w, h);
      // Brushed metal stretches a highlight across its grain: a tall band that brings the streaks out.
      ctx.globalCompositeOperation = 'overlay';
      for (const [x, width, strength] of [[lightX + (i - 2) * w * .02, size * .2, .5 + energy * .25 + e.raised * .15], [sweep + i * w * .05, size * .09, .32]] as const) {
        const band = ctx.createLinearGradient(x - width, 0, x + width, 0);
        band.addColorStop(0, 'rgba(255, 255, 255, 0)'); band.addColorStop(.5, `rgba(255, 255, 255, ${Math.min(.9, strength)})`); band.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = band; ctx.fillRect(x - width, 0, width * 2, h);
      }
      ctx.globalCompositeOperation = 'source-over';
      // Accent light spilling onto the face from the edge strip.
      const spill = ctx.createLinearGradient(e.left - e.bow, 0, e.left - e.bow + size * .16, 0);
      spill.addColorStop(0, rgba(glow, (light ? .16 : .22) + e.raised * .18 + energy * .06)); spill.addColorStop(1, rgba(glow, 0));
      ctx.fillStyle = spill; ctx.fillRect(0, 0, w, h);
      ctx.restore();

      // The bevel: a bright chamfer line on the edge, with the accent strip set just inside it.
      const unit = Math.max(1, scale * 1.35);
      ctx.lineCap = 'round';
      ctx.beginPath(); curve(e, unit * 4.5);
      ctx.strokeStyle = rgba(glow, (light ? .2 : .28) + e.raised * .25 + energy * .1); ctx.lineWidth = unit * (9 + e.raised * 7); ctx.stroke();
      ctx.beginPath(); curve(e, unit * 4.5);
      ctx.strokeStyle = rgba(mix(glow, light ? .1 : .35), .85 + e.raised * .15); ctx.lineWidth = unit * (2.2 + e.raised * 1.2); ctx.stroke();
      ctx.beginPath(); curve(e);
      ctx.strokeStyle = `rgba(255, 255, 255, ${light ? .9 : .55})`; ctx.lineWidth = unit * 1.2; ctx.stroke();
      // The blade's cut ends catch a little light too.
      ctx.strokeStyle = `rgba(255, 255, 255, ${light ? .5 : .16})`; ctx.lineWidth = unit;
      ctx.beginPath(); ctx.moveTo(e.left, e.top); ctx.lineTo(w + 4, e.top - h * .025); ctx.stroke();
    }

    const vignette = ctx.createRadialGradient(w * .55, h / 2, size * .3, w * .55, h / 2, Math.hypot(w, h) * .65);
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)'); vignette.addColorStop(1, light ? 'rgba(200, 206, 212, .45)' : 'rgba(0, 0, 0, .55)');
    ctx.fillStyle = vignette; ctx.fillRect(0, 0, w, h);
  };
}

/** ERA: bright tiles floating over a reflective floor (later Xbox 360 era). */
function era(): Scene {
  const next = random(42);
  const tiles = Array.from({ length: 28 }, (_, i) => ({ column: Math.floor(i / 2), row: i % 2, wide: false, accent: i === 3 || i === 12 || i === 22, tint: next() * .15 }));
  let glow = -1;
  let lastKicks = 0;
  return f => {
    const { ctx, w, h, size, rgb, light, time, energy } = f;
    if (f.kicks !== lastKicks) { glow = Math.floor(next() * tiles.length); lastKicks = f.kicks; }
    const back = ctx.createLinearGradient(0, 0, 0, h);
    back.addColorStop(0, light ? '#ffffff' : '#3a3e44'); back.addColorStop(.62, light ? '#e8ebee' : '#23262a'); back.addColorStop(1, light ? '#cfd4d9' : '#151719');
    ctx.fillStyle = back; ctx.fillRect(0, 0, w, h);
    const halo = ctx.createRadialGradient(w * f.px, h * .35, 0, w * f.px, h * .35, size * .8);
    halo.addColorStop(0, rgba(rgb, light ? .18 : .22)); halo.addColorStop(1, rgba(rgb, 0));
    ctx.fillStyle = halo; ctx.fillRect(0, 0, w, h);
    const unit = size * .16, gap = unit * .09, floor = h * .72;
    const drift = ((time * unit * .12) % ((unit + gap) * tiles.length / 2)) + (f.px - .5) * unit * .8;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < tiles.length; i++) {
        const tile = tiles[i];
        const width = tile.wide ? unit * 2 + gap : unit;
        let x = w * .08 + tile.column * (unit + gap) - drift;
        const span = (tiles.length / 2) * (unit + gap);
        while (x < -width * 2) x += span;
        const lift = (i === glow ? .12 : 0) + Math.sin(time * .8 + i) * .02 + rippleBoost(f, x + width / 2, floor - unit) * .15;
        const y = floor - (tile.row + 1) * (unit + gap) - lift * unit - (f.py - .5) * unit * .2;
        const fill = tile.accent ? rgba(rgb, 1, 10 + lift * 80) : light ? `rgb(${248 - tile.tint * 60}, ${249 - tile.tint * 60}, ${250 - tile.tint * 50})` : `rgb(${92 + tile.tint * 80}, ${96 + tile.tint * 80}, ${102 + tile.tint * 80})`;
        if (pass === 0) {
          ctx.save(); ctx.translate(0, floor * 2); ctx.scale(1, -1);
          ctx.globalAlpha = .18; ctx.fillStyle = fill; roundRect(ctx, x, y, width, unit, unit * .04); ctx.fill();
          ctx.restore(); ctx.globalAlpha = 1;
        } else {
          ctx.shadowColor = 'rgba(0, 0, 0, .25)'; ctx.shadowBlur = unit * .25; ctx.shadowOffsetY = unit * .08;
          ctx.fillStyle = fill; roundRect(ctx, x, y, width, unit, unit * .04); ctx.fill();
          ctx.shadowColor = 'transparent';
          const shine = ctx.createLinearGradient(0, y, 0, y + unit);
          shine.addColorStop(0, `rgba(255, 255, 255, ${.35 + energy * .15})`); shine.addColorStop(.5, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = shine; roundRect(ctx, x, y, width, unit, unit * .04); ctx.fill();
        }
      }
      if (pass === 0) {
        const fade = ctx.createLinearGradient(0, floor, 0, h);
        fade.addColorStop(0, light ? 'rgba(232, 235, 238, .2)' : 'rgba(35, 38, 42, .2)'); fade.addColorStop(.6, light ? 'rgba(214, 219, 224, 1)' : 'rgba(21, 23, 25, 1)');
        ctx.fillStyle = fade; ctx.fillRect(0, floor, w, h - floor);
      }
    }
    ctx.strokeStyle = light ? 'rgba(255, 255, 255, .9)' : 'rgba(255, 255, 255, .12)'; ctx.lineWidth = Math.max(1, f.scale);
    ctx.beginPath(); ctx.moveTo(0, floor); ctx.lineTo(w, floor); ctx.stroke();
  };
}

/** Failure: a dark, flat wall of tiles that pulse and light up around the pointer (early Xbox One era). */
function failure(): Scene {
  const next = random(2013);
  const cells = Array.from({ length: 400 }, () => ({ phase: next() * Math.PI * 2, accent: next() < .12, shade: next() }));
  return f => {
    const { ctx, w, h, size, rgb, light, time, energy } = f;
    ctx.fillStyle = light ? '#e9ebee' : '#0d0f11'; ctx.fillRect(0, 0, w, h);
    const cell = size / 6.5, gap = Math.max(2, cell * .05), columns = Math.ceil(w / cell) + 2, rows = Math.ceil(h / cell) + 1;
    const scroll = (time * cell * .05) % cell;
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const index = (column + Math.floor(time * .05)) % 20 + row * 20;
        const tile = cells[index % cells.length];
        const x = column * cell - scroll - cell * .5, y = row * cell + (h - rows * cell) / 2;
        const cx = x + cell / 2, cy = y + cell / 2;
        const near = Math.max(0, 1 - Math.hypot(cx - f.px * w, cy - f.py * h) / (size * .35));
        const pulse = .5 + .5 * Math.sin(time * 1.1 + tile.phase);
        const lit = near * .55 + rippleBoost(f, cx, cy) * .7 + pulse * .12 + energy * .05;
        if (tile.accent) ctx.fillStyle = rgba(rgb, .35 + lit * .65, lit * 40);
        else if (light) { const v = 222 - tile.shade * 28 - lit * 30; ctx.fillStyle = `rgb(${v}, ${v + 1}, ${v + 3})`; }
        else { const v = 22 + tile.shade * 14 + lit * 40; ctx.fillStyle = `rgb(${v}, ${v + 2}, ${v + 4})`; }
        ctx.fillRect(x + gap / 2, y + gap / 2, cell - gap, cell - gap);
        if (lit > .2) { ctx.strokeStyle = rgba(rgb, (lit - .2) * .8); ctx.lineWidth = Math.max(1, f.scale * 1.5); ctx.strokeRect(x + gap / 2, y + gap / 2, cell - gap, cell - gap); }
      }
    }
    const shade = ctx.createLinearGradient(0, 0, w, 0);
    shade.addColorStop(0, light ? 'rgba(233, 235, 238, .75)' : 'rgba(13, 15, 17, .8)'); shade.addColorStop(.35, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = shade; ctx.fillRect(0, 0, w, h);
  };
}

/** The End: translucent acrylic cards over soft moving light, with a reveal glow at the pointer (late Xbox One era). */
function theEnd(): Scene {
  const cards = [[.08, .16, .36, .34], [.48, .1, .42, .22], [.48, .36, .2, .3], [.7, .36, .2, .3], [.08, .54, .36, .3]] as const;
  return f => {
    const { ctx, w, h, size, rgb, light, time, energy } = f;
    ctx.fillStyle = light ? '#eef0f3' : '#0c0d10'; ctx.fillRect(0, 0, w, h);
    const lights: [number, number, Rgb, number][] = [
      [.25 + .12 * Math.sin(time * .17), .3 + .1 * Math.cos(time * .21), rgb, .55],
      [.75 + .1 * Math.cos(time * .13), .65 + .12 * Math.sin(time * .19), shifted(rgb), .4],
      [f.px, f.py, rgb, .18 + energy * .2],
    ];
    for (const [x, y, color, alpha] of lights) {
      const blob = ctx.createRadialGradient(x * w, y * h, 0, x * w, y * h, size * .75);
      blob.addColorStop(0, rgba(color, light ? alpha * .6 : alpha)); blob.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = blob; ctx.fillRect(0, 0, w, h);
    }
    const parallaxX = (f.px - .5) * size * .03, parallaxY = (f.py - .5) * size * .03;
    for (const [cx, cy, cw, ch] of cards) {
      const x = cx * w + parallaxX, y = cy * h + parallaxY, width = cw * w, height = ch * h, radius = size * .012;
      ctx.fillStyle = light ? 'rgba(255, 255, 255, .45)' : 'rgba(255, 255, 255, .06)';
      roundRect(ctx, x, y, width, height, radius); ctx.fill();
      ctx.save(); roundRect(ctx, x, y, width, height, radius); ctx.clip();
      const reveal = ctx.createRadialGradient(f.px * w, f.py * h, 0, f.px * w, f.py * h, size * .25);
      reveal.addColorStop(0, `rgba(255, 255, 255, ${light ? .35 : .12 + energy * .08})`); reveal.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = reveal; ctx.fillRect(x, y, width, height);
      ctx.restore();
      const edge = ctx.createRadialGradient(f.px * w, f.py * h, 0, f.px * w, f.py * h, size * .3);
      edge.addColorStop(0, light ? 'rgba(255, 255, 255, 1)' : `rgba(255, 255, 255, ${.55 + energy * .3})`); edge.addColorStop(1, light ? 'rgba(255, 255, 255, .5)' : 'rgba(255, 255, 255, .08)');
      ctx.strokeStyle = edge; ctx.lineWidth = Math.max(1, f.scale * 1.2);
      roundRect(ctx, x + .5, y + .5, width - 1, height - 1, radius); ctx.stroke();
      const wave = rippleBoost(f, x + width / 2, y + height / 2);
      if (wave > .02) { ctx.strokeStyle = rgba(rgb, wave); ctx.lineWidth = size * .004; roundRect(ctx, x, y, width, height, radius); ctx.stroke(); }
    }
  };
}

/** Seriesous: accent light flowing beneath a black, dotted surface (Xbox Series X|S era). */
function seriesous(): Scene {
  return f => {
    const { ctx, w, h, size, rgb, light, time, energy } = f;
    ctx.fillStyle = light ? '#e6e8e9' : '#030404'; ctx.fillRect(0, 0, w, h);
    const sources: [number, number, number, number][] = [
      [.5 + .3 * Math.sin(time * .23), .55 + .25 * Math.sin(time * .31 + 1), .42, .9],
      [.5 + .35 * Math.cos(time * .17 + 2), .4 + .3 * Math.cos(time * .27), .3, .7],
      [f.px, f.py, .22, .45 + energy * .4],
    ];
    const under = ctx.createRadialGradient(w / 2, h * .6, 0, w / 2, h * .6, size * .9);
    under.addColorStop(0, rgba(rgb, light ? .14 : .12)); under.addColorStop(1, rgba(rgb, 0));
    ctx.fillStyle = under; ctx.fillRect(0, 0, w, h);
    const step = Math.max(6, size / 34), radius = step * .26;
    for (let y = step / 2; y < h; y += step) {
      for (let x = (Math.round(y / step) % 2) * step / 2; x < w; x += step) {
        let lightLevel = 0;
        for (const [sx, sy, reach, strength] of sources) {
          const dx = (x - sx * w) / (size * reach), dy = (y - sy * h) / (size * reach);
          lightLevel += Math.exp(-(dx * dx + dy * dy) * 2) * strength;
        }
        lightLevel += rippleBoost(f, x, y) * .8;
        if (lightLevel < .03) { ctx.fillStyle = light ? 'rgba(0, 0, 0, .1)' : 'rgba(255, 255, 255, .035)'; }
        else ctx.fillStyle = rgba(rgb, Math.min(1, lightLevel) * (light ? .85 : 1), lightLevel * 60);
        ctx.beginPath(); ctx.arc(x, y, radius * (light ? 1 : .9 + Math.min(.4, lightLevel * .3)), 0, Math.PI * 2); ctx.fill();
      }
    }
    const vignette = ctx.createRadialGradient(w / 2, h / 2, size * .3, w / 2, h / 2, Math.hypot(w, h) * .6);
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)'); vignette.addColorStop(1, light ? 'rgba(230, 232, 233, .7)' : 'rgba(0, 0, 0, .75)');
    ctx.fillStyle = vignette; ctx.fillRect(0, 0, w, h);
  };
}

const scenes: Partial<Record<BackgroundKind, () => Scene>> = { fusion, metal, era, failure, 'the-end': theEnd, seriesous };

export function ReactiveBackground({ kind, motion }: { kind: BackgroundKind; motion: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current, ctx = canvas?.getContext('2d'), make = scenes[kind];
    if (!canvas || !ctx || !make) return;
    const scene = make();
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const animate = motion && !reduced;
    const pointer = { x: .5, y: .5, tx: .5, ty: .5 };
    const frame: Frame = { ctx, w: 1, h: 1, size: 1, scale: 1, time: animate ? 0 : 8, dt: 0, px: .5, py: .5, energy: .35, ripples: [], rgb: accentRgb(), light: document.documentElement.dataset.theme === 'light', animate, kicks: 0 };
    let last = performance.now(), handle = 0, pending = false;
    function resize() {
      frame.scale = Math.min(window.devicePixelRatio || 1, 1.5) * .75;
      frame.w = canvas!.width = Math.max(1, Math.round(window.innerWidth * frame.scale));
      frame.h = canvas!.height = Math.max(1, Math.round(window.innerHeight * frame.scale));
      frame.size = Math.min(frame.w, frame.h);
      request();
    }
    function step(now: number) {
      handle = 0;
      if (animate && now - last < FRAME_MS) { handle = requestAnimationFrame(step); return; }
      const dt = Math.min(.1, (now - last) / 1000); last = now;
      if (animate) {
        frame.time += dt; frame.dt = dt;
        pointer.x += (pointer.tx - pointer.x) * .08; pointer.y += (pointer.ty - pointer.y) * .08;
        for (const ripple of frame.ripples) ripple.age += dt * .7;
        while (frame.ripples.length && frame.ripples[0].age >= 1) frame.ripples.shift();
        frame.energy += (.35 - frame.energy) * Math.min(1, dt * 1.5);
      } else { frame.dt = 0; frame.ripples.length = 0; pointer.x = pointer.tx; pointer.y = pointer.ty; }
      frame.px = pointer.x; frame.py = pointer.y;
      ctx!.save(); ctx!.globalCompositeOperation = 'source-over'; ctx!.globalAlpha = 1;
      scene(frame);
      ctx!.restore();
      pending = false;
      if (animate && !document.hidden) handle = requestAnimationFrame(step);
    }
    function request() { if (pending || handle) return; pending = true; handle = requestAnimationFrame(step); }
    function kick(strength: number, x = pointer.tx, y = pointer.ty, count = false) {
      frame.energy = Math.min(1.4, frame.energy + strength * .5);
      if (count) frame.kicks += 1;
      if (animate) { frame.ripples.push({ x, y, age: 0, strength }); if (frame.ripples.length > 8) frame.ripples.shift(); }
      request();
    }
    const onMove = (event: PointerEvent) => { pointer.tx = event.clientX / window.innerWidth; pointer.ty = event.clientY / window.innerHeight; frame.energy = Math.min(1.4, frame.energy + .01); request(); };
    const onDown = (event: PointerEvent) => kick(1, event.clientX / window.innerWidth, event.clientY / window.innerHeight, true);
    const onKey = (event: KeyboardEvent) => kick(.6, .5, .5, ['Enter', ' ', 'Tab', 'ArrowLeft', 'ArrowRight'].includes(event.key));
    const onWheel = () => kick(.25, .5, .5);
    const onFocus = (event: FocusEvent) => {
      const box = event.target instanceof Element ? event.target.getBoundingClientRect() : undefined;
      if (box?.width) kick(.45, (box.left + box.width / 2) / window.innerWidth, (box.top + box.height / 2) / window.innerHeight);
    };
    const onTheme = () => { frame.rgb = accentRgb(); frame.light = document.documentElement.dataset.theme === 'light'; request(); };
    const onVisible = () => { if (!document.hidden) { last = performance.now(); request(); } };
    const observer = new MutationObserver(onTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] });
    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('keydown', onKey);
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('focusin', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelAnimationFrame(handle); observer.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('focusin', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [kind, motion]);
  return <canvas ref={canvasRef} className="fusion-canvas" />;
}
