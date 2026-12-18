import { describe, expect, it, vi } from 'vitest';
import { cleanSuggestion, MAX_SUGGESTIONS, REPORT_URL, reportRequests, reportsOn, sendReports } from '../src/report';

const FORM = 'https://docs.google.com/forms/d/e/abc123/viewform?usp=pp_url&entry.111=PROMPT&entry.222=ANSWER';

describe('suggest-it reports', () => {
  it("sends to Ethan's form: Answer and Prompt fields, posted to formResponse", () => {
    expect(reportsOn()).toBe(true);
    expect(reportsOn('')).toBe(false);
    const [url] = reportRequests(REPORT_URL, [{ prompt: 'Name a dinosaur', answer: 'Dreadnoughtus' }]);
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe(
      'https://docs.google.com/forms/d/e/1FAIpQLSdEYQj8QOmtRotwT_pHCzKgvIXP48w92hCEQ6NYEEGu93VvgA/formResponse',
    );
    expect(u.searchParams.get('entry.729948168')).toBe('Dreadnoughtus');
    expect(u.searchParams.get('entry.858356733')).toBe('Name a dinosaur');
    expect([...u.searchParams.keys()].sort()).toEqual(['entry.729948168', 'entry.858356733']);
  });

  it('posts each suggestion to the form in the background, without reading the reply', async () => {
    const post = vi.fn(async () => undefined);
    const ok = await sendReports([{ prompt: 'Name a bird', answer: 'Kea' }], REPORT_URL, post);
    expect(ok).toBe(true);
    expect(post).toHaveBeenCalledTimes(1);
    const [url, init] = post.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/formResponse?');
    expect(url).toContain('entry.729948168=Kea');
    expect(url).toContain('entry.858356733=Name+a+bird');
    expect(init).toEqual({ method: 'POST', mode: 'no-cors' });
  });

  it('turns a pre-filled form link into one response per suggestion', () => {
    const urls = reportRequests(FORM, [
      { prompt: 'Name a bird', answer: 'Tufted titmouse' },
      { prompt: 'Name a band', answer: 'Mother Mother' },
    ]);
    expect(urls).toHaveLength(2);
    const first = new URL(urls[0]);
    expect(first.origin + first.pathname).toBe('https://docs.google.com/forms/d/e/abc123/formResponse');
    expect(first.searchParams.get('entry.111')).toBe('Name a bird');
    expect(first.searchParams.get('entry.222')).toBe('Tufted titmouse');
    expect(first.searchParams.has('usp')).toBe(false);
  });

  it('works without a prompt field', () => {
    const urls = reportRequests('https://example.com/form?entry.9=ANSWER', [{ prompt: 'Name a bird', answer: 'Kea' }]);
    expect(new URL(urls[0]).searchParams.get('entry.9')).toBe('Kea');
  });

  it('refuses links it cannot use', () => {
    const item = [{ prompt: 'p', answer: 'a' }];
    expect(reportRequests('', item)).toEqual([]);
    expect(reportRequests('not a link', item)).toEqual([]);
    expect(reportRequests('http://docs.google.com/forms/x/viewform?entry.1=ANSWER', item)).toEqual([]);
    expect(reportRequests('https://docs.google.com/forms/x/viewform?entry.1=PROMPT', item)).toEqual([]);
    expect(reportsOn(FORM)).toBe(true);
  });

  it('tidies and caps what goes out', () => {
    expect(cleanSuggestion('  Mother \n  Mother  ')).toBe('Mother Mother');
    expect(cleanSuggestion('x'.repeat(200))).toHaveLength(80);
    const many = Array.from({ length: 30 }, (_, i) => ({ prompt: 'p', answer: `a${i}` }));
    expect(reportRequests(FORM, many)).toHaveLength(MAX_SUGGESTIONS);
    expect(reportRequests(FORM, [{ prompt: 'p', answer: '   ' }])).toEqual([]);
  });

  it('posts each response without reading it back', async () => {
    const post = vi.fn(async () => undefined);
    expect(await sendReports([{ prompt: 'p', answer: 'a' }], FORM, post)).toBe(true);
    expect(post).toHaveBeenCalledWith(expect.stringContaining('/formResponse?'), { method: 'POST', mode: 'no-cors' });
    expect(await sendReports([{ prompt: 'p', answer: 'a' }], '', post)).toBe(false);
    const failing = vi.fn(async () => {
      throw new Error('offline');
    });
    expect(await sendReports([{ prompt: 'p', answer: 'a' }], FORM, failing)).toBe(false);
  });
});
