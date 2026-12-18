/**
 * Pixel art for Updraft: the hot air balloon, clouds, sun and hills.
 * Original art, drawn for Updraft as character grids (see pixel.ts).
 */
import { pixelSvg, type Palette } from './pixel';

const PALETTE: Palette = {
  K: '#151a36', // outline navy
  R: '#ef5a5a', // coral
  r: '#c43f4a',
  A: '#ffb547', // apricot
  a: '#e08f2c',
  C: '#fff4dc', // cream
  c: '#e9d6b4',
  G: '#3fa56b', // band
  g: '#2b7d4f',
  W: '#ffffff',
  Y: '#ffe066', // flame
  O: '#ff8a3d',
  B: '#b5743f', // basket
  b: '#7c4a25',
};

/** Half-widths of the envelope, row by row, top to bottom. */
const ENVELOPE = [2, 4, 6, 7, 8, 9, 9, 10, 10, 10, 10, 9, 9, 8, 7, 6, 5, 4, 3, 2];
const WIDTH = 21;
const MID = 10;
const BAND_ROW = 14;

/** Builds the balloon's character grid. Exported so tests can check its shape. */
export function balloonRows(): string[] {
  const filled = (x: number, y: number) =>
    y >= 0 && y < ENVELOPE.length && Math.abs(x - MID) <= ENVELOPE[y];
  const rows: string[] = [];
  ENVELOPE.forEach((hw, y) => {
    let row = '';
    for (let x = 0; x < WIDTH; x++) {
      const dx = x - MID;
      if (!filled(x, y)) { row += '.'; continue; }
      const edge = !filled(x - 1, y) || !filled(x + 1, y) || !filled(x, y - 1) || !filled(x, y + 1);
      if (edge) { row += 'K'; continue; }
      if (y >= 3 && y <= 6 && dx === -hw + 2) { row += 'W'; continue; }
      const shade = dx >= hw - 2;
      if (y === BAND_ROW || y === BAND_ROW + 1) { row += shade ? 'g' : 'G'; continue; }
      // Stripes run top to bottom and pinch in with the envelope.
      const band = Math.min(4, Math.floor(((dx / (hw + 0.5)) + 1) * 2.5));
      const colour = ['R', 'A', 'C', 'A', 'R'][band];
      row += shade ? colour.toLowerCase() : colour;
    }
    rows.push(row);
  });
  const pad = (s: string) => {
    const left = Math.floor((WIDTH - s.length) / 2);
    return '.'.repeat(left) + s + '.'.repeat(WIDTH - s.length - left);
  };
  rows.push(
    pad('.K.....K.'),
    pad('K...Y...K'),
    pad('K..YOY..K'),
    pad('KKKKKKKKK'),
    pad('KBBbBbBBK'),
    pad('KbbbbbbbK'),
    pad('KBBbBbBBK'),
    pad('KKKKKKKKK'),
  );
  return rows;
}

export const balloonSvg = pixelSvg(balloonRows(), PALETTE);

const CLOUD = [
  '.....WWWW.......',
  '...WWWWWWWW.WW..',
  '..WWWWWWWWWWWWW.',
  'WWWWWWWWWWWWWWWW',
  '.SSSSSSSSSSSSSS.',
];
export const cloudSvg = pixelSvg(CLOUD, { W: '#ffffff', S: '#cfe2f7' });

const SUN = [
  '...YYYY...',
  '.YYYYYYYY.',
  '.YYLLYYYY.',
  'YYLLYYYYYY',
  'YYLYYYYYYY',
  'YYYYYYYYYY',
  'YYYYYYYYOY',
  '.YYYYYYOO.',
  '.YYYYOOOY.',
  '...YYYY...',
];
export const sunSvg = pixelSvg(SUN, { Y: '#ffd23f', L: '#fff3b0', O: '#f6a623' });

/** Rolling pixel hills for the bottom of the sky. */
function hillRows(): string[] {
  const width = 64;
  const height = 8;
  const tops: number[] = [];
  for (let x = 0; x < width; x++) {
    tops.push(Math.round(3 + 1.6 * Math.sin(x / 5) + 1.2 * Math.sin(x / 2.3 + 1)));
  }
  const rows: string[] = [];
  for (let y = 0; y < height; y++) {
    let row = '';
    for (let x = 0; x < width; x++) {
      const t = Math.max(0, tops[x]);
      row += y < t ? '.' : y === t ? 'L' : y < t + 2 && (x + y) % 3 === 0 ? 'L' : 'D';
    }
    rows.push(row);
  }
  return rows;
}
export const hillsSvg = pixelSvg(hillRows(), { L: '#5cc46f', D: '#2f8f55' }, 'preserveAspectRatio="xMidYMax slice"');

const SPEAKER_ON = [
  '....C......',
  '...CC...C..',
  'CCCCC.C..C.',
  'CCCCC..C.C.',
  'CCCCC..C.C.',
  'CCCCC.C..C.',
  '...CC...C..',
  '....C......',
];
const SPEAKER_OFF = [
  '....C......',
  '...CC......',
  'CCCCC.C...C',
  'CCCCC..C.C.',
  'CCCCC...C..',
  'CCCCC..C.C.',
  '...CC.C...C',
  '....C......',
];
export const speakerOnSvg = pixelSvg(SPEAKER_ON, { C: '#14305a' });
export const speakerOffSvg = pixelSvg(SPEAKER_OFF, { C: '#14305a' });

const MIC = [
  '...CCC...',
  '..CCCCC..',
  '..CCCCC..',
  '..CCCCC..',
  '..CCCCC..',
  'C.CCCCC.C',
  'C..CCC..C',
  '.C.....C.',
  '..CCCCC..',
  '....C....',
  '..CCCCC..',
];
export const micSvg = pixelSvg(MIC, { C: '#14305a' });
export const micOnSvg = pixelSvg(MIC, { C: '#c4245c' });

/** A fixed scatter of pixel stars (seeded, so it looks the same every time). */
function starRows(): string[] {
  const width = 90;
  const height = 60;
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const grid = Array.from({ length: height }, () => Array<string>(width).fill('.'));
  for (let i = 0; i < 70; i++) {
    const x = Math.floor(rand() * width);
    const y = Math.floor(rand() * height);
    grid[y][x] = rand() < 0.25 ? 'Y' : 'W';
  }
  return grid.map((r) => r.join(''));
}
export const starsSvg = pixelSvg(starRows(), { W: '#ffffff', Y: '#ffe9a8' }, 'preserveAspectRatio="xMidYMid slice"');

const MOON = [
  '..CCCC..',
  '.CCCCCC.',
  'CCGCCCCC',
  'CCCCCGCC',
  'CCCCCCCC',
  'CGCCCCCC',
  '.CCCCGC.',
  '..CCCC..',
];
export const moonSvg = pixelSvg(MOON, { C: '#f3efe0', G: '#c9c3ad' });
