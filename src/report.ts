/**
 * "Niche answer not count? Suggest it": players send answers the lists refused,
 * to be checked by hand and added later.
 *
 * Where reports go is this one setting: a Google Form's pre-filled link. In the
 * form, choose "Get pre-filled link", type PROMPT in the question field and
 * ANSWER in the answer field, then copy the link here. Each suggestion is sent
 * as one form response; nobody needs an account. Left empty, reports are off:
 * the panel still opens, but there is no Send button.
 *
 * Set Dec 18 to Ethan's "Updraft suggestions" form (Answer and Prompt, both
 * short answers); responses land in his Sheet.
 */
export const REPORT_URL =
  'https://docs.google.com/forms/d/e/1FAIpQLSdEYQj8QOmtRotwT_pHCzKgvIXP48w92hCEQ6NYEEGu93VvgA/viewform?usp=pp_url&entry.729948168=ANSWER&entry.858356733=PROMPT';

export interface Suggestion {
  prompt: string;
  answer: string;
}

/** At most this many suggestions go out per round, and so many characters each. */
export const MAX_SUGGESTIONS = 20;
export const MAX_ANSWER_CHARS = 80;

/** Tidy what the player typed: one line, no runs of spaces, not too long. */
export function cleanSuggestion(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, MAX_ANSWER_CHARS);
}

/**
 * The form-response addresses to post, one per suggestion. Returns [] when the
 * link isn't a usable https form link with an ANSWER field, so nothing is sent.
 */
export function reportRequests(link: string, items: readonly Suggestion[]): string[] {
  let base: URL;
  try {
    base = new URL(link);
  } catch {
    return [];
  }
  if (base.protocol !== 'https:') return [];
  const fields = [...base.searchParams.entries()];
  const answerField = fields.find(([, v]) => v === 'ANSWER')?.[0];
  const promptField = fields.find(([, v]) => v === 'PROMPT')?.[0];
  if (!answerField) return [];
  base.pathname = base.pathname.replace(/\/viewform$/, '/formResponse');
  base.searchParams.delete('usp');
  return items
    .map((s) => ({ prompt: cleanSuggestion(s.prompt), answer: cleanSuggestion(s.answer) }))
    .filter((s) => s.answer)
    .slice(0, MAX_SUGGESTIONS)
    .map((s) => {
      const url = new URL(base);
      if (promptField) url.searchParams.set(promptField, s.prompt);
      url.searchParams.set(answerField, s.answer);
      return url.toString();
    });
}

/** True when a destination is set, so the Send button shows. */
export function reportsOn(link: string = REPORT_URL): boolean {
  return reportRequests(link, [{ prompt: 'x', answer: 'x' }]).length > 0;
}

type Post = (url: string, init: RequestInit) => Promise<unknown>;

/**
 * Send the suggestions. Forms on another site can't be read back from a page
 * (no-cors), so true means every request went out, not that each was stored.
 */
export async function sendReports(
  items: readonly Suggestion[],
  link: string = REPORT_URL,
  post: Post = (url, init) => fetch(url, init),
): Promise<boolean> {
  const urls = reportRequests(link, items);
  if (urls.length === 0) return false;
  try {
    await Promise.all(urls.map((url) => post(url, { method: 'POST', mode: 'no-cors' })));
    return true;
  } catch {
    return false;
  }
}
