// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

async function boot() {
  vi.resetModules();
  document.body.innerHTML = '<main id="app"></main>';
  await import('../src/main');
  return document.querySelector<HTMLElement>('#app')!;
}

function answer(app: HTMLElement, text: string) {
  const input = app.querySelector<HTMLInputElement>('#guess')!;
  input.value = text;
  app.querySelector<HTMLFormElement>('#form')!.dispatchEvent(new Event('submit', { cancelable: true }));
}

describe('game screens', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('plays a prompt from start to finish', async () => {
    const app = await boot();
    expect(app.querySelector('h1')?.textContent).toBe('Updraft');

    app.querySelector<HTMLButtonElement>('#play')!.click();
    expect(app.querySelector('.prompt')?.textContent).toBe('Name a dinosaur');
    expect(app.querySelector('#timer')?.textContent).toBe('30');
    expect(app.querySelector('#altitude')?.textContent).toBe('0 ft');

    answer(app, 'Godzilla');
    expect(app.querySelector('#feedback')?.textContent).toContain('Not recognized');

    answer(app, 'stegasaurus');
    expect(app.querySelector('#feedback')?.textContent).toContain('Stegosaurus');
    expect(app.querySelector('#altitude')?.textContent).toBe('100 ft');

    answer(app, 'Nigersaurus');
    expect(app.querySelector('#altitude')?.textContent).toBe('600 ft');
    expect(app.querySelector<HTMLElement>('#balloon')!.style.getPropertyValue('--lift')).toBe(String(600 / 700));

    answer(app, 'Nigersaurus');
    expect(app.querySelector('#feedback')?.textContent).toContain('already said');
    expect(app.querySelectorAll('#chips li')).toHaveLength(2);

    vi.advanceTimersByTime(25_000);
    expect(app.querySelector('#timer')?.textContent).toBe('5');

    vi.advanceTimersByTime(5_000);
    expect(app.querySelector('.final')?.textContent).toBe('600 ft');
    expect(app.querySelector('.results')?.textContent).toContain('Nigersaurus');

    app.querySelector<HTMLButtonElement>('#again')!.click();
    expect(app.querySelector('#altitude')?.textContent).toBe('0 ft');
  });

  it('shows typed text as text, never as markup', async () => {
    const app = await boot();
    app.querySelector<HTMLButtonElement>('#play')!.click();
    answer(app, '<img src=x onerror=alert(1)>');
    expect(app.querySelector('#feedback img')).toBeNull();
  });
});
