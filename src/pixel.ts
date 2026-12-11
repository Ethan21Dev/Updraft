/**
 * Tiny pixel-art helper: turns a grid of characters into a crisp SVG.
 * Each character is one pixel; '.' or ' ' is transparent. Runs of the same
 * colour on a row become one <rect>, which keeps the markup small.
 */
export type Palette = Record<string, string>;

export function pixelSvg(rows: string[], palette: Palette, attrs = ''): string {
  const width = Math.max(...rows.map((r) => r.length));
  const height = rows.length;
  let rects = '';
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      let end = x + 1;
      while (end < row.length && row[end] === ch) end++;
      const fill = palette[ch];
      if (fill) rects += `<rect x="${x}" y="${y}" width="${end - x}" height="1" fill="${fill}"/>`;
      x = end;
    }
  });
  return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" aria-hidden="true"${attrs ? ' ' + attrs : ''}>${rects}</svg>`;
}
