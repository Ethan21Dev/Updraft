import type { PromptResult } from './ranking';

/** Where people can play. Filled in once the game is live (M4 deploy). */
export const PLAY_URL = '';

/** One bar per prompt, taller for a more niche best answer; a dot for no climb. */
const BARS = ['·', '▁', '▂', '▃', '▄', '▅', '▆', '▇'];

/** Feet with a thousands comma, e.g. 4,200 ft. */
export const feet = (n: number) => `${n.toLocaleString('en-US')} ft`;

/**
 * A spoiler-free result to paste anywhere: the altitude and a little skyline of
 * ranks, with no answers in it.
 */
export function shareText(results: readonly PromptResult[], altitude: number, url = PLAY_URL): string {
  const bars = results.map((r) => BARS[r.best ? r.best.rank : 0]).join('');
  const lines = [`🎈 Updraft: ${feet(altitude)}`, bars];
  if (url) lines.push(url);
  return lines.join('\n');
}

/** Copy text, falling back to a hidden textarea where the Clipboard API is missing or refused. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the older way
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}
