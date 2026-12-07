import './style.css';
import { balloonSvg } from './balloon';
import { dinosaurs } from './data/dinosaurs';
import { FEET_PER_RANK, MAX_RANK, Round, type GuessResult } from './ranking';
import { Countdown, PROMPT_SECONDS } from './timer';
import type { Category } from './types';

/** M1 plays the one hand-made category. M3 grows this to 7 of 12 categories. */
const ROUND_CATEGORIES: Category[] = [dinosaurs];

const app = document.querySelector<HTMLElement>('#app')!;
let round: Round | null = null;
let countdown: Countdown | null = null;

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const feet = (n: number) => `${n.toLocaleString('en-US')} ft`;

function rankDots(rank: number): string {
  let dots = '';
  for (let i = 1; i <= MAX_RANK; i++) dots += `<span class="dot${i <= rank ? ' on' : ''}"></span>`;
  return `<span class="dots" aria-label="Rank ${rank} of ${MAX_RANK}">${dots}</span>`;
}

function showStart(): void {
  countdown?.stop();
  app.innerHTML = `
    <section class="screen start">
      <div class="sky">
        <div class="cloud c1"></div><div class="cloud c2"></div>
        <div class="balloon idle">${balloonSvg}</div>
      </div>
      <div class="panel">
        <h1>Updraft</h1>
        <p class="lede">Name the most niche answer you can. The more obscure it is, the higher your balloon floats.</p>
        <button class="primary" id="play">Play</button>
      </div>
    </section>`;
  app.querySelector('#play')!.addEventListener('click', startRound);
}

function startRound(): void {
  round = new Round(ROUND_CATEGORIES);
  showPrompt();
}

function maxAltitude(): number {
  return ROUND_CATEGORIES.length * MAX_RANK * FEET_PER_RANK;
}

function showPrompt(): void {
  const r = round!;
  const p = r.prompt!;
  app.innerHTML = `
    <section class="screen play">
      <header class="bar">
        <span class="count">Prompt ${r.promptNumber} of ${r.categories.length}</span>
        <span class="timer" id="timer" role="timer" aria-live="off">${PROMPT_SECONDS}</span>
      </header>
      <div class="timebar"><div class="fill" id="timefill"></div></div>
      <h2 class="prompt">${escapeHtml(p.category.prompt)}</h2>
      <div class="sky play-sky">
        <div class="cloud c1"></div><div class="cloud c2"></div><div class="cloud c3"></div>
        <div class="altitude" id="altitude">${feet(r.altitude)}</div>
        <div class="balloon" id="balloon">${balloonSvg}</div>
        <div class="ground"></div>
      </div>
      <p class="feedback" id="feedback" aria-live="polite">Unlimited answers. Your most niche one counts.</p>
      <form class="answer" id="form" autocomplete="off">
        <input id="guess" type="text" inputmode="text" enterkeyhint="send" autocapitalize="words"
               spellcheck="false" placeholder="Type an answer" aria-label="Your answer" maxlength="60" />
        <button class="primary" type="submit">Go</button>
      </form>
      <ul class="chips" id="chips"></ul>
    </section>`;

  const form = app.querySelector<HTMLFormElement>('#form')!;
  const input = app.querySelector<HTMLInputElement>('#guess')!;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    handleGuess(p.guess(input.value));
    input.value = '';
    input.focus();
  });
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
      fillEl.style.transform = `scaleX(${ms / (PROMPT_SECONDS * 1000)})`;
    },
    onExpire: endPrompt,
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
      fb.textContent = 'Not recognized, try again.';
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
  // Restart the little shake/pop animation.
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

function endPrompt(): void {
  round!.finishPrompt();
  if (round!.isOver) showRoundOver();
  else showPrompt();
}

/** Bare-bones finish so a round can be replayed. M4 builds the full end screen and Share. */
function showRoundOver(): void {
  countdown?.stop();
  const r = round!;
  const rows = r.results
    .map((res) =>
      res.best
        ? `<li><span>${escapeHtml(res.prompt)}</span><span>${escapeHtml(res.best.name)} ${rankDots(res.best.rank)}</span></li>`
        : `<li><span>${escapeHtml(res.prompt)}</span><span class="none">No answer</span></li>`,
    )
    .join('');
  app.innerHTML = `
    <section class="screen over">
      <div class="sky">
        <div class="cloud c1"></div><div class="cloud c2"></div>
        <div class="balloon idle">${balloonSvg}</div>
      </div>
      <div class="panel">
        <p class="lede">Time! You reached</p>
        <h1 class="final">${feet(r.altitude)}</h1>
        <ul class="results">${rows}</ul>
        <button class="primary" id="again">Play again</button>
      </div>
    </section>`;
  app.querySelector('#again')!.addEventListener('click', startRound);
}

showStart();
