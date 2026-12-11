/**
 * Altitude skies: the backdrop changes as the balloon climbs, from fields to
 * space. Each band is a layer; layers above the current one fade in smoothly.
 */
export const SKY_BANDS = [
  { id: 'fields', label: 'Fields' },
  { id: 'low', label: 'Low clouds' },
  { id: 'high', label: 'High sky' },
  { id: 'sunset', label: 'Sunset' },
  { id: 'strato', label: 'Stratosphere' },
  { id: 'space', label: 'Space' },
] as const;

export type SkyBand = (typeof SKY_BANDS)[number];

const TOP = SKY_BANDS.length - 1;

/** Space is reached a little before the maximum, so a great round gets there. */
const SPACE_AT = 0.85;

/** How far up the bands the balloon is: 0 at the ground, 5 in space. */
export function skyProgress(altitude: number, maxAltitude: number): number {
  if (maxAltitude <= 0) return 0;
  return Math.max(0, Math.min(TOP, (TOP * altitude) / (maxAltitude * SPACE_AT)));
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** Opacity of each layer, bottom (fields) first. The fields layer is always fully drawn. */
export function layerOpacities(progress: number): number[] {
  return SKY_BANDS.map((_, i) => (i === 0 ? 1 : clamp01(progress - i + 1)));
}

/** The band the balloon is mostly in. */
export function bandAt(progress: number): SkyBand {
  return SKY_BANDS[Math.min(TOP, Math.max(0, Math.round(progress)))];
}

/** Markup for the stacked sky layers. */
export function skyLayers(): string {
  return SKY_BANDS.map((b) => `<div class="layer layer-${b.id}"></div>`).join('');
}

/**
 * Applies a progress value to a sky element: fades the layers, and the scenery
 * (hills sink, clouds thin out, stars come out) through the --p variable.
 */
export function applySky(sky: HTMLElement, progress: number): void {
  const ops = layerOpacities(progress);
  sky.querySelectorAll<HTMLElement>('.layer').forEach((el, i) => {
    el.style.opacity = String(ops[i] ?? 0);
  });
  sky.style.setProperty('--p', progress.toFixed(3));
  sky.dataset.band = bandAt(progress).id;
}
