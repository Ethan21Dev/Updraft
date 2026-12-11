import '@fontsource/pixelify-sans/400.css';
import '@fontsource/pixelify-sans/700.css';
import '@fontsource/silkscreen/400.css';
import '@fontsource/silkscreen/700.css';
import './style.css';
import { balloonSvg, cloudSvg, hillsSvg, sunSvg } from './balloon';
import { availableIds, loadCategory } from './data/catalog';
import { HINTS } from './data/hints';
import { FEET_PER_RANK, MAX_RANK, Round, pickPrompts, type GuessResult, type PromptResult } from './ranking';
import { Countdown, PROMPT_SECONDS } from './timer';
import { copyText, feet, shareText } from './share';

/** How long the "Time!" card shows between prompts. */
const BETWEEN_MS = 1800;

const app = document.querySelector<HTMLElement>('#app')!;
let round: Round | null = null;
let countdown: Countdown | null = null;
let pending: ReturnType<typeof setTimeout> | null = null;

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function rankDots(rank: number): string {
  let dots = '';
  for (let i = 1; i <= MAX_RANK; i++) dots += `<span class="dot${i <= rank ? ' on' : ''}"></span>`;
  return `<span class="dots" aria-label="Rank ${rank} of ${MAX_RANK}">${dots}</span>`;
}

/** Pixel sun, drifting clouds and hills shared by every sky. */
function scenery(clouds = 3): string {
  let html = `<div class="sun">${sunSvg}</div>`;
  for (let i = 1; i <= clouds; i++) html += `<div class="cloud c${i}">${cloudSvg}</div>`;
  return html;
}

function clearPending(): void {
  if (pending !== null) clearTimeout(pending);
  pending = null;
}

function showStart(): void {
  countdown?.stop();
  clearPending();
  app.innerHTML = `
    <section class="screen start">
      <div class="sky start-sky">
        ${scenery()}
        <div class="title-block">
          <h1 class="title">Updraft</h1>
          <p class="tagline">Go niche. Float higher.</p>
        </div>
        <div class="balloon idle">${balloonSvg}</div>
        <div class="hills">${hillsSvg}</div>
      </div>
      <div class="panel">
        <p class="lede">Name the most niche answer you can. The more obscure it is, the higher your balloon floats.</p>
        <ul class="facts">
          <li><strong>7</strong>prompts</li>
          <li><strong>30s</strong>each</li>
          <li><strong>1</strong>hint</li>
        </ul>
        <button class="primary big" id="play">Play</button>
      </div>
    </section>`;
  app.querySelector('#play')!.addEventListener('click', () => void startRound());
}

async function startRound(): Promise<void> {
  countdown?.stop();
  clearPending();
  app.innerHTML = `<section class="screen loading"><p class="lede">Filling the balloon…</p></section>`;
  try {
    const ids = pickPrompts(availableIds());
    const categories = await Promise.all(ids.map((id) => loadCategory(id)));
    round = new Round(categories, HINTS);
  } catch {
    app.innerHTML = `
      <section class="screen loading">
        <p class="lede">Couldn't load the prompts. Check your connection and try again.</p>
        <button class="primary" id="retry">Try again</button>
      </section>`;
    app.querySelector('#retry')!.addEventListener('click', () => void startRound());
    return;
  }
  showPrompt();
}

function maxAltitude(): number {
  return round!.categories.length * MAX_RANK * FEET_PER_RANK;
}

function showPrompt(): void {
  const r = round!;
  const p = r.prompt!;
  app.innerHTML = `
    <section class="screen play">
      <header class="bar">
        <span class="count">${r.promptNumber} of ${r.categories.length}</span>
        <span class="timer" id="timer" role="timer" aria-live="off">${PROMPT_SECONDS}</span>
      </header>
      <div class="timebar"><div class="fill" id="timefill"></div></div>
      <h2 class="prompt">${escapeHtml(p.category.prompt)}</h2>
      <div class="sky play-sky">
        ${scenery()}
        <div class="altitude" id="altitude">${feet(r.altitude)}</div>
        <div class="balloon" id="balloon">${balloonSvg}</div>
        <div class="hills">${hillsSvg}</div>
        <div class="between" id="between" hidden></div>
      </div>
      <p class="feedback" id="feedback" aria-live="polite">Unlimited answers. Your most niche one counts.</p>
      <p class="hint-text" id="hinttext" hidden></p>
      <form class="answer" id="form" autocomplete="off">
        <input id="guess" type="text" inputmode="text" enterkeyhint="send" autocapitalize="words"
               spellcheck="false" placeholder="Type an answer" aria-label="Your answer" maxlength="60" />
        <button class="primary" type="submit">Go</button>
      </form>
      <div class="actions">
        ${r.canHint ? '<button class="ghost" id="hint" type="button">Hint (1 per round)</button>' : ''}
        <button class="ghost" id="skip" type="button">Skip, no climb</button>
      </div>
      <ul class="chips" id="chips"></ul>
    </section>`;

  const form = app.querySelector<HTMLFormElement>('#form')!;
  const input = app.querySelector<HTMLInputElement>('#guess')!;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!round || round.prompt !== p) return;
    handleGuess(p.guess(input.value));
    input.value = '';
    input.focus();
  });
  app.querySelector('#hint')?.addEventListener('click', () => {
    const hint = round!.useHint();
    if (!hint) return;
    const el = app.querySelector<HTMLElement>('#hinttext')!;
    el.textContent = `Hint: ${hint.clue}`;
    el.hidden = false;
    app.querySelector('#hint')?.remove();
    input.focus();
  });
  app.querySelector('#skip')!.addEventListener('click', () => endPrompt(true));
  input.focus();
  updateBalloon();

  const timerEl = app.querySelector<HTMLElement>('#timer')!;
  const fillEl = app.querySelector<HTMLElement>('#timefill')!;
  countdown?.stop();
  countdown = new Countdown(PROMPT_SECONDS * 1000, {
    tickMs: 100,
    onTick: (s, ms) => {
      timerEl.textContent = String(s);
      timerEl.classList.toggle('low', s <= 5);
      fillEl.style.transform = `scaleX(${Math.min(1, ms / (PROMPT_SECONDS * 1000))})`;
    },
    onExpire: () => endPrompt(false),
  });
  countdown.start();
}

function handleGuess(result: GuessResult): void {
  const fb = app.querySelector<HTMLElement>('#feedback')!;
  fb.className = 'feedback';
  switch (result.kind) {
    case 'empty':
      return;
    case 'unknown':
      fb.classList.add('bad');
      fb.textContent = result.bonusMs > 0 ? `Not recognized, try again. +${result.bonusMs / 1000} s` : 'Not recognized, try again.';
      if (result.bonusMs > 0) countdown?.addTime(result.bonusMs);
      break;
    case 'duplicate':
      fb.classList.add('meh');
      fb.textContent = `You already said ${result.answer.name}.`;
      break;
    case 'accepted': {
      fb.classList.add(result.newBest ? 'good' : 'ok');
      const tail = result.newBest ? `Climbing to ${feet(round!.altitude)}!` : 'Not higher than your best.';
      fb.innerHTML = `<strong>${escapeHtml(result.answer.name)}</strong> ${rankDots(result.rank)} rank ${result.rank}. ${tail}`;
      const chip = document.createElement('li');
      chip.className = `chip r${result.rank}`;
      chip.textContent = `${result.answer.name} · ${result.rank}`;
      app.querySelector('#chips')!.prepend(chip);
      updateBalloon();
      break;
    }
  }
  // Restart the little pop/shake animation.
  void fb.offsetWidth;
  fb.classList.add('flash');
}

function updateBalloon(): void {
  const alt = round!.altitude;
  const lift = Math.min(1, alt / maxAltitude());
  app.querySelector<HTMLElement>('#balloon')?.style.setProperty('--lift', String(lift));
  const altEl = app.querySelector<HTMLElement>('#altitude');
  if (altEl) altEl.textContent = feet(alt);
}

function endPrompt(skipped: boolean): void {
  if (!round || round.isOver || pending !== null) return;
  countdown?.stop();
  const result = skipped ? round.skip() : round.finishPrompt();
  updateBalloon();
  app.querySelector<HTMLInputElement>('#guess')?.setAttribute('disabled', '');
  app.querySelectorAll<HTMLButtonElement>('.actions button, .answer button').forEach((b) => (b.disabled = true));
  showBetween(result);
  pending = setTimeout(next, BETWEEN_MS);
}

function showBetween(result: PromptResult): void {
  const el = app.querySelector<HTMLElement>('#between');
  if (!el) return;
  const title = result.skipped ? 'Skipped' : 'Time!';
  const body = result.best
    ? `<strong>${escapeHtml(result.best.name)}</strong> ${rankDots(result.best.rank)}<br>+${feet(result.climb)}`
    : 'No climb this time';
  el.innerHTML = `<p class="between-title">${title}</p><p>${body}</p>`;
  el.hidden = false;
  el.addEventListener('click', next, { once: true });
}

function next(): void {
  clearPending();
  if (!round) return;
  if (round.isOver) showRoundOver();
  else showPrompt();
}

function showRoundOver(): void {
  countdown?.stop();
  const r = round!;
  const rows = r.results
    .map((res) => {
      const right = res.best
        ? `<span class="best">${escapeHtml(res.best.name)}</span>${rankDots(res.best.rank)}<span class="climb">+${res.climb}</span>`
        : `<span class="none">${res.skipped ? 'Skipped' : 'No answer'}</span>`;
      return `<li><span class="q">${escapeHtml(res.prompt)}</span><span class="a">${right}</span></li>`;
    })
    .join('');
  const text = shareText(r.results, r.altitude);
  app.innerHTML = `
    <section class="screen over">
      <div class="sky end-sky">
        ${scenery(2)}
        <div class="balloon idle">${balloonSvg}</div>
      </div>
      <div class="panel">
        <h1 class="final">You reached ${feet(r.altitude)}</h1>
        <ul class="results">${rows}</ul>
        <pre class="share-preview" aria-label="Your result to share">${escapeHtml(text)}</pre>
        <div class="end-actions">
          <button class="primary" id="share">Share</button>
          <button class="ghost" id="again">Play again</button>
        </div>
        <p class="feedback" id="copied" aria-live="polite"></p>
      </div>
    </section>`;
  app.querySelector('#again')!.addEventListener('click', () => void startRound());
  app.querySelector('#share')!.addEventListener('click', async () => {
    const ok = await copyText(text);
    const el = app.querySelector<HTMLElement>('#copied');
    if (el) el.textContent = ok ? 'Copied! Paste it anywhere.' : 'Copy didn\'t work here. Select the result above to copy it.';
  });
}

showStart();
