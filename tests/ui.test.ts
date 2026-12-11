// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

async function flush() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

async function boot() {
  vi.resetModules();
  // Play the hand-made dinosaur list only, so the round is one known prompt.
  vi.doMock('../src/data/catalog', async () => {
    const { dinosaurs } = await import('../src/data/dinosaurs');
    return { availableIds: () => ['dinosaurs'], loadCategory: async () => dinosaurs };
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
    answer(app, 'Eoraptor');
    expect(text(app, '#altitude')).toBe('700 ft');
    app.querySelector<HTMLButtonElement>('#skip')!.click();
    expect(text(app, '#between')).toContain('Skipped');
    expect(text(app, '#altitude')).toBe('0 ft');
    vi.advanceTimersByTime(2_000);
    expect(text(app, '.results')).toContain('Skipped');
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

  it('shows typed text as text, never as markup', async () => {
    const app = await boot();
    await play(app);
    answer(app, '<img src=x onerror=alert(1)>');
    expect(app.querySelector('#feedback img')).toBeNull();
  });
});
