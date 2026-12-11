import { describe, expect, it } from 'vitest';
import { pixelSvg } from '../src/pixel';
import { balloonRows, balloonSvg, cloudSvg, hillsSvg, sunSvg } from '../src/balloon';

describe('pixel art', () => {
  it('merges runs of one colour into a single rect and skips blanks', () => {
    const svg = pixelSvg(['AAB.', '..BB'], { A: '#111', B: '#222' });
    expect(svg).toContain('viewBox="0 0 4 2"');
    expect(svg.match(/<rect/g)).toHaveLength(3);
    expect(svg).toContain('<rect x="0" y="0" width="2" height="1" fill="#111"/>');
    expect(svg).toContain('crispEdges');
  });

  it('draws a symmetric balloon outline on an even grid', () => {
    const rows = balloonRows();
    expect(new Set(rows.map((r) => r.length))).toEqual(new Set([21]));
    for (const row of rows) {
      const outline = row.replace(/[^K]/g, '.');
      expect(outline).toBe([...outline].reverse().join(''));
    }
  });

  it('only uses colours from its palette', () => {
    for (const svg of [balloonSvg, cloudSvg, sunSvg, hillsSvg]) {
      expect(svg).not.toContain('undefined');
      expect(svg.startsWith('<svg')).toBe(true);
    }
  });
});
