// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

async function flush() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

async function boot(prompts = 1) {
  vi.resetModules();
  // Play the hand-made dinosaur list only, so each prompt in the round is a known one.
  vi.doMock('../src/data/catalog', async () => {
    const { dinosaurs } = await import('../src/data/dinosaurs');
    const ids = Array.from({ length: prompts }, (_, i) => (i === 0 ? 'dinosaurs' : `dinosaurs${i + 1}`));
    return { availableIds: () => ids, loadCategory: async () => dinosaurs };
  });
  document.body.innerHTML = '<main id="app"></main>';
  await import('../src/main');
  return document.querySelector<HTMLElement>('#app')!;
}

async function play(app: HTMLElement) {
  app.querySelector<HTMLButtonElement>('#play')!.click();
  await flush();
}

function answer(app: HTMLElement, text: string) {
  const input = app.querySelector<HTMLInputElement>('#guess')!;
  input.value = text;
  app.querySelector<HTMLFormElement>('#form')!.dispatchEvent(new Event('submit', { cancelable: true }));
}

const text = (app: HTMLElement, sel: string) => app.querySelector(sel)?.textContent ?? '';

describe('game screens', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('plays a prompt from start to finish', async () => {
    const app = await boot();
    expect(text(app, 'h1')).toBe('Updraft');
    await play(app);
    expect(text(app, '.prompt')).toBe('Name a dinosaur');
    expect(text(app, '#timer')).toBe('30');
    expect(text(app, '#altitude')).toBe('0 ft');

    answer(app, 'stegasaurus');
    expect(text(app, '#feedback')).toContain('Stegosaurus');
    expect(text(app, '#altitude')).toBe('100 ft');

    answer(app, 'Nigersaurus');
    expect(text(app, '#altitude')).toBe('600 ft');

    answer(app, 'Nigersaurus');
    expect(text(app, '#feedback')).toContain('already said');
    expect(app.querySelectorAll('#chips li')).toHaveLength(2);

    vi.advanceTimersByTime(30_000);
    expect(text(app, '#between')).toContain('Time!');
    expect(text(app, '#between')).toContain('Nigersaurus');

    vi.advanceTimersByTime(2_000);
    expect(text(app, '.final')).toBe('You reached 600 ft');
    expect(text(app, '.share-preview')).toBe('🎈 Updraft: 600 ft\n▆');
    expect(text(app, '.share-preview')).not.toContain('Nigersaurus');
    expect(text(app, '.results')).toContain('Nigersaurus');
  });

  it('shows the time as 15 blocks that go out one at a time', async () => {
    const app = await boot();
    await play(app);
    const lit = () => app.querySelectorAll('#timebar .seg:not(.off)').length;
    expect(app.querySelectorAll('#timebar .seg')).toHaveLength(15);
    expect(lit()).toBe(15);
    vi.advanceTimersByTime(2_000);
    expect(lit()).toBe(14);
    vi.advanceTimersByTime(20_000);
    expect(lit()).toBe(4);
    expect(app.querySelector('#timebar')!.classList.contains('low')).toBe(false);
    vi.advanceTimersByTime(4_000);
    expect(lit()).toBe(2);
    expect(app.querySelector('#timebar')!.classList.contains('low')).toBe(true);
  });

  it('adds 5 s for an unknown answer, up to 10 s', async () => {
    const app = await boot();
    await play(app);
    vi.advanceTimersByTime(10_000);
    expect(text(app, '#timer')).toBe('20');
    answer(app, 'Godzilla');
    expect(text(app, '#feedback')).toContain('Not recognized');
    expect(text(app, '#timer')).toBe('25');
    answer(app, 'Mothra');
    answer(app, 'Rodan');
    expect(text(app, '#timer')).toBe('30');
    expect(text(app, '#feedback')).not.toContain('+');
  });

  it('skips with no climb', async () => {
    const app = await boot();
    await play(app);
    answer(app, 'Godzilla');
    app.querySelector<HTMLButtonElement>('#skip')!.click();
    expect(text(app, '#between')).toContain('Skipped');
    expect(text(app, '#altitude')).toBe('0 ft');
    vi.advanceTimersByTime(2_000);
    expect(text(app, '.results')).toContain('Skipped');
  });

  it('shows Skip until an answer counts, then Fast-fwd in its place', async () => {
    const app = await boot(2);
    await play(app);
    const shown = (id: string) => !app.querySelector<HTMLButtonElement>(id)!.hidden;
    expect(shown('#skip')).toBe(true);
    expect(shown('#ffwd')).toBe(false);
    answer(app, 'Godzilla');
    answer(app, 'Stegosaurus');
    answer(app, 'Stegosaurus');
    expect(shown('#skip')).toBe(false);
    expect(shown('#ffwd')).toBe(true);
    answer(app, 'Mothra');
    expect(shown('#ffwd')).toBe(true);
    // The next question starts with Skip again.
    app.querySelector<HTMLButtonElement>('#ffwd')!.click();
    vi.advanceTimersByTime(2_000);
    expect(text(app, '.count')).toContain('2 of 2');
    expect(shown('#skip')).toBe(true);
    expect(shown('#ffwd')).toBe(false);
  });

  it('fast-forwards: scores the best answer now, without waiting', async () => {
    const app = await boot();
    await play(app);
    answer(app, 'Nigersaurus');
    expect(text(app, '#altitude')).toBe('600 ft');
    vi.advanceTimersByTime(3_000);
    app.querySelector<HTMLButtonElement>('#ffwd')!.click();
    expect(text(app, '#between')).toContain('Locked in!');
    expect(text(app, '#between')).toContain('Nigersaurus');
    expect(text(app, '#timer')).toBe('0');
    expect(text(app, '#altitude')).toBe('600 ft');
    expect(app.querySelectorAll('#timebar .seg:not(.off)')).toHaveLength(0);
    expect(app.querySelector<HTMLInputElement>('#guess')!.disabled).toBe(true);
    vi.advanceTimersByTime(2_000);
    expect(text(app, '.final')).toBe('You reached 600 ft');
  });

  it('hides the mic where the browser has no speech recognition', async () => {
    const app = await boot();
    await play(app);
    expect(app.querySelector('#mic')).toBeNull();
  });

  it('fills the answer box by voice and waits for Go', async () => {
    const made: Array<{ onresult: ((e: unknown) => void) | null; onend: (() => void) | null; aborted: boolean }> = [];
    class FakeRecognition {
      lang = '';
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      aborted = false;
      constructor() {
        made.push(this);
      }
      start() {}
      stop() {
        this.onend?.();
      }
      abort() {
        this.aborted = true;
        this.onend?.();
      }
    }
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
    try {
      const app = await boot();
      await play(app);
      const mic = app.querySelector<HTMLButtonElement>('#mic')!;
      expect(mic.getAttribute('aria-pressed')).toBe('false');
      mic.click();
      expect(app.querySelector('#mic')!.getAttribute('aria-pressed')).toBe('true');
      expect(app.querySelector<HTMLInputElement>('#guess')!.placeholder).toBe('Listening…');

      const heard = (t: string) =>
        made[0].onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal: true })] });
      heard('Nigersaurus.');
      made[0].onend?.();
      expect(app.querySelector<HTMLInputElement>('#guess')!.value).toBe('Nigersaurus');
      expect(app.querySelector('#mic')!.getAttribute('aria-pressed')).toBe('false');
      // Nothing is scored until the player sends it.
      expect(text(app, '#altitude')).toBe('0 ft');
      app.querySelector<HTMLFormElement>('#form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      expect(text(app, '#altitude')).toBe('600 ft');

      // Listening stops when the prompt ends.
      app.querySelector<HTMLButtonElement>('#mic')!.click();
      app.querySelector<HTMLButtonElement>('#ffwd')!.click();
      expect(made[1].aborted).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shows the hint once, then removes the button', async () => {
    const app = await boot();
    await play(app);
    app.querySelector<HTMLButtonElement>('#hint')!.click();
    expect(text(app, '#hinttext')).toContain('Hint:');
    expect(app.querySelector('#hint')).toBeNull();
    answer(app, 'Irritator');
    expect(text(app, '#altitude')).toBe('700 ft');
  });

  it('changes the sky as the balloon climbs', async () => {
    const app = await boot();
    await play(app);
    expect(text(app, '#band')).toBe('Fields');
    expect(app.querySelector<HTMLElement>('.play-sky')!.dataset.band).toBe('fields');
    answer(app, 'Eoraptor');
    // One prompt round: 700 ft of a 700 ft maximum is the top of the sky.
    expect(text(app, '#band')).toBe('Space');
    expect(app.querySelector<HTMLElement>('.layer-space')!.style.opacity).toBe('1');
  });

  it('toggles the sound button', async () => {
    const app = await boot();
    const btn = () => app.querySelector<HTMLButtonElement>('#sound')!;
    expect(btn().getAttribute('aria-pressed')).toBe('false');
    btn().click();
    expect(btn().getAttribute('aria-pressed')).toBe('true');
    btn().click();
    expect(btn().getAttribute('aria-pressed')).toBe('false');
  });

  it('shows how to play', async () => {
    const app = await boot();
    const box = app.querySelector<HTMLElement>('#howto')!;
    expect(box.hidden).toBe(true);
    app.querySelector<HTMLButtonElement>('#how')!.click();
    expect(app.querySelector<HTMLElement>('#howto')!.hidden).toBe(false);
  });

  it('keeps "Suggest it" small, with no Send while reports are off', async () => {
    vi.doMock('../src/report', async (importOriginal) => ({
      ...(await importOriginal<typeof import('../src/report')>()),
      reportsOn: () => false,
    }));
    try {
      const app = await boot();
      await play(app);
      answer(app, 'Fakeosaurus');
      vi.advanceTimersByTime(40_000);
      const open = app.querySelector<HTMLButtonElement>('#report-open')!;
      expect(open.textContent).toBe("Niche answer didn't count? Suggest it");
      const panel = app.querySelector<HTMLElement>('#report-panel')!;
      expect(panel.hidden).toBe(true);
      open.click();
      expect(panel.hidden).toBe(false);
      expect(open.getAttribute('aria-expanded')).toBe('true');
      expect(text(app, '.report-list')).toContain('Fakeosaurus');
      expect(text(app, '.report-list')).toContain('Name a dinosaur');
      expect(app.querySelector('#report-send')).toBeNull();
      expect(text(app, '#report-panel')).toContain("Sending isn't switched on yet.");
    } finally {
      vi.doUnmock('../src/report');
    }
  });

  it('sends the ticked answers and a typed one once reports are on', async () => {
    const sendReports = vi.fn(async () => true);
    vi.doMock('../src/report', async (importOriginal) => ({
      ...(await importOriginal<typeof import('../src/report')>()),
      reportsOn: () => true,
      sendReports,
    }));
    try {
      const app = await boot();
      await play(app);
      answer(app, 'Fakeosaurus');
      answer(app, 'Bigtoothosaurus');
      vi.advanceTimersByTime(45_000);
      app.querySelector<HTMLButtonElement>('#report-open')!.click();
      const send = app.querySelector<HTMLButtonElement>('#report-send')!;
      expect(send.disabled).toBe(true);
      const boxes = app.querySelectorAll<HTMLInputElement>('.report-list input');
      expect(boxes).toHaveLength(2);
      boxes[1].checked = true;
      boxes[1].dispatchEvent(new Event('input', { bubbles: true }));
      expect(send.disabled).toBe(false);
      const other = app.querySelector<HTMLInputElement>('#report-text')!;
      other.value = '  Dreadnoughtus ';
      other.dispatchEvent(new Event('input', { bubbles: true }));
      send.click();
      await flush();
      expect(sendReports).toHaveBeenCalledWith([
        { prompt: 'Name a dinosaur', answer: 'Bigtoothosaurus' },
        { prompt: 'Name a dinosaur', answer: 'Dreadnoughtus' },
      ]);
      expect(text(app, '#report-panel')).toContain('Thanks!');
    } finally {
      vi.doUnmock('../src/report');
    }
  });

  it('shows typed text as text, never as markup', async () => {
    const app = await boot();
    await play(app);
    answer(app, '<img src=x onerror=alert(1)>');
    expect(app.querySelector('#feedback img')).toBeNull();
  });
});
