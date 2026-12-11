import { describe, expect, it } from 'vitest';
import { SKY_BANDS, bandAt, layerOpacities, skyProgress } from '../src/sky';

describe('altitude skies', () => {
  const max = 4900;

  it('starts in the fields and reaches space before the very top', () => {
    expect(skyProgress(0, max)).toBe(0);
    expect(bandAt(skyProgress(0, max)).id).toBe('fields');
    expect(bandAt(skyProgress(4200, max)).id).toBe('space');
    expect(skyProgress(4900, max)).toBe(SKY_BANDS.length - 1);
    expect(skyProgress(10_000, max)).toBe(SKY_BANDS.length - 1);
  });

  it('climbs through every band in order', () => {
    const seen: string[] = [];
    for (let alt = 0; alt <= max; alt += 100) {
      const id = bandAt(skyProgress(alt, max)).id;
      if (seen.at(-1) !== id) seen.push(id);
    }
    expect(seen).toEqual(SKY_BANDS.map((b) => b.id));
  });

  it('fades the next layer in smoothly', () => {
    expect(layerOpacities(0)).toEqual([1, 0, 0, 0, 0, 0]);
    expect(layerOpacities(1.5)).toEqual([1, 1, 0.5, 0, 0, 0]);
    expect(layerOpacities(5)).toEqual([1, 1, 1, 1, 1, 1]);
  });
});
