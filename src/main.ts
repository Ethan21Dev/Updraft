import '@fontsource/pixelify-sans/400.css';
import '@fontsource/pixelify-sans/700.css';
import '@fontsource/silkscreen/400.css';
import '@fontsource/silkscreen/700.css';
import './style.css';
import { balloonSvg, cloudSvg, hillsSvg, micOnSvg, micSvg, moonSvg, speakerOffSvg, speakerOnSvg, starsSvg, sunSvg } from './balloon';
import { applySky, bandAt, skyLayers, skyProgress } from './sky';
import { isMuted, setMuted, sounds, unlockSound } from './sound';
import { availableIds, loadCategory, type CategoryId } from './data/catalog';
import { HINTS } from './data/hints';
import { FEET_PER_RANK, MAX_RANK, PROMPTS_PER_ROUND, PromptDeck, Round, type GuessResult, type PromptScore, type PromptResult } from './ranking';
import { blocksLeft, Countdown, PROMPT_SECONDS, TIME_BLOCKS } from './timer';
import { copyText, feet, shareText } from './share';
import { Dictation, recognizerClass, type DictationError } from './speech';
import { cleanSuggestion, reportsOn, sendReports, type Suggestion } from './report';

/** How long the "Time!" card shows between prompts. */
const BETWEEN_MS = 1800;

const app = document.querySelector<HTMLElement>('#app')!;
let round: Round | null = null;
let countdown: Countdown | null = null;
let pending: ReturnType<typeof setTimeout> | null = null;
let dictation: Dictation | null = null;

/** How a prompt ended: the clock ran out, the player skipped, or fast-forwarded. */
type PromptEnd = 'time' | 'skip' | 'fastforward';

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function rankDots(rank: number): string {
  let dots = '';
  for (let i = 1; i <= MAX_RANK; i++) dots += `<span class="dot${i <= rank ? ' on' : ''}"></span>`;
  return `<span class="dots" aria-label="Rank ${rank} of ${MAX_RANK}">${dots}</span>`;
}

/** Altitude layers, pixel sun and moon, stars and drifting clouds shared by every sky. */
function scenery(clouds = 3): string {
  let html = skyLayers();
  html += `<div class="stars">${starsSvg}</div><div class="moon">${moonSvg}</div><div class="sun">${sunSvg}</div>`;
  for (let i = 1; i <= clouds; i++) html += `<div class="cloud c${i}">${cloudSvg}</div>`;
  return html;
}

/** The square sound button, top right on every screen. */
function soundButton(): string {
  const muted = isMuted();
  return `<button class="icon-btn" id="sound" type="button" aria-pressed="${muted}" aria-label="${muted ? 'Sound off' : 'Sound on'}">${muted ? speakerOffSvg : speakerOnSvg}</button>`;
}

function wireSoundButton(): void {
  const btn = app.querySelector<HTMLButtonElement>('#sound');
  btn?.addEventListener('click', () => {
    setMuted(!isMuted());
    unlockSound();
    btn.outerHTML = soundButton();
    wireSoundButton();
  });
}

const MAX_FEET = PROMPTS_PER_ROUND * MAX_RANK * FEET_PER_RANK;

function stopDictation(): void {
  dictation?.cancel();
  dictation = null;
}

function clearPending(): void {
  if (pending !== null) clearTimeout(pending);
  pending = null;
}

function showStart(): void {
  countdown?.stop();
  stopDictation();
  clearPending();
  app.innerHTML = `
    <section class="screen start">
      <div class="scene">
        <div class="sky start-sky">${scenery()}
          <div class="balloon idle">${balloonSvg}</div>
          <div class="hills">${hillsSvg}</div>
        </div>
        <div class="topbar">
          <div class="stat-panel">
            <span class="stat" title="Highest possible climb"><span class="stat-icon">${balloonSvg}</span><span class="stat-dim">Top</span><strong>${feet(MAX_FEET)}</strong></span>
          </div>
          ${soundButton()}
        </div>
        <div class="title-block">
          <h1 class="title">Updraft</h1>
          <p class="subtitle">Go niche</p>
          <p class="tagline">Float higher</p>
        </div>
      </div>
      <div class="menu">
        <button class="primary big" id="play"><span aria-hidden="true">▲</span> Lift off <span aria-hidden="true">▲</span></button>
        <button class="menu-btn" id="how" type="button" aria-expanded="false">How to play</button>
        <div class="howto" id="howto" hidden>
          <p>Each prompt names a category. You have 30 seconds to name as many answers as you like.</p>
          <p>Your most niche answer counts: rank 1 is the obvious pick, rank 7 the deep cut. Every rank is 100 ft of climb.</p>
          <p>A wrong answer adds 5 seconds, up to 10. One hint per round. Skip if you're stuck.</p>
          <p>Happy with your answer? Fast-fwd scores it now. Tap the mic to say an answer, then Go.</p>
        </div>
        <p class="footnote">${PROMPTS_PER_ROUND} prompts <span class="sep">■</span> ${PROMPT_SECONDS} s each</p>
      </div>
    </section>`;
  app.querySelector('#play')!.addEventListener('click', () => {
    unlockSound();
    void startRound();
  });
  const how = app.querySelector<HTMLButtonElement>('#how')!;
  how.addEventListener('click', () => {
    const box = app.querySelector<HTMLElement>('#howto')!;
    box.hidden = !box.hidden;
    how.setAttribute('aria-expanded', String(!box.hidden));
  });
  wireSoundButton();
  applySky(app.querySelector<HTMLElement>('.start-sky')!, 0);
}

// Prompts come round in a shuffled order, so a new round brings new ones.
let deck: PromptDeck<CategoryId> | undefined;

async function startRound(): Promise<void> {
  countdown?.stop();
  stopDictation();
  clearPending();
  app.innerHTML = `<section class="screen loading"><p class="lede">Filling the balloon…</p></section>`;
  try {
    deck ??= new PromptDeck(availableIds());
    const ids = deck.deal();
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
  stopDictation();
  const canSpeak = recognizerClass() !== null;
  app.innerHTML = `
    <section class="screen play">
      <div class="topbar">
        <div class="stat-panel">
          <span class="stat"><span class="stat-icon">${balloonSvg}</span><strong id="altitude">${feet(r.altitude)}</strong></span>
        </div>
        <div class="top-right">
          <span class="timer" id="timer" role="timer" aria-live="off">${PROMPT_SECONDS}</span>
          ${soundButton()}
        </div>
      </div>
      <div class="timebar" id="timebar" aria-hidden="true">${'<span class="seg"></span>'.repeat(TIME_BLOCKS)}</div>
      <p class="count">Prompt ${r.promptNumber} of ${r.categories.length}</p>
      <h2 class="prompt">${escapeHtml(p.category.prompt)}</h2>
      <div class="sky play-sky">
        ${scenery()}
        <span class="band-label" id="band">${bandAt(0).label}</span>
        <div class="balloon" id="balloon">${balloonSvg}</div>
        <div class="hills">${hillsSvg}</div>
        <div class="between" id="between" hidden></div>
      </div>
      <p class="feedback" id="feedback" aria-live="polite">Unlimited answers. Your most niche one counts.</p>
      <p class="hint-text" id="hinttext" hidden></p>
      <form class="answer" id="form" autocomplete="off">
        <input id="guess" type="text" inputmode="text" enterkeyhint="send" autocapitalize="words"
               spellcheck="false" placeholder="Type an answer" aria-label="Your answer" maxlength="60" />
        ${canSpeak ? `<button class="icon-btn mic" id="mic" type="button" aria-pressed="false" aria-label="Say an answer">${micSvg}</button>` : ''}
        <button class="primary" type="submit">Go</button>
      </form>
      <div class="actions">
        ${r.canHint ? '<button class="menu-btn" id="hint" type="button">Hint <span class="tag">1 left</span></button>' : ''}
        <button class="menu-btn" id="ffwd" type="button" hidden>Fast-fwd <span class="tag">score now</span></button>
        <button class="menu-btn" id="skip" type="button">Skip <span class="tag">no climb</span></button>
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
  app.querySelector('#skip')!.addEventListener('click', () => endPrompt('skip'));
  app.querySelector('#ffwd')!.addEventListener('click', () => endPrompt('fastforward'));
  wireMic(input, p);
  input.focus();
  wireSoundButton();
  updateBalloon(true);

  const timerEl = app.querySelector<HTMLElement>('#timer')!;
  const barEl = app.querySelector<HTMLElement>('#timebar')!;
  const segs = Array.from(barEl.children);
  countdown?.stop();
  countdown = new Countdown(PROMPT_SECONDS * 1000, {
    tickMs: 100,
    onTick: (s, ms) => {
      if (timerEl.textContent !== String(s) && s <= 5 && s > 0) sounds.tick();
      timerEl.textContent = String(s);
      timerEl.classList.toggle('low', s <= 5);
      showBlocks(barEl, segs, blocksLeft(ms), s <= 5);
    },
    onExpire: () => endPrompt('time'),
  });
  countdown.start();
}

/** Light the first `lit` blocks of the time bar; the rest have gone out. */
function showBlocks(bar: HTMLElement, segs: Element[], lit: number, low: boolean): void {
  segs.forEach((seg, i) => seg.classList.toggle('off', i >= lit));
  bar.classList.toggle('low', low);
}

/** Skip holds the spot until an answer counts; then Fast-fwd takes its place. */
function showFastForward(): void {
  const skip = app.querySelector<HTMLButtonElement>('#skip');
  const ffwd = app.querySelector<HTMLButtonElement>('#ffwd');
  if (!skip || !ffwd || !ffwd.hidden) return;
  skip.hidden = true;
  ffwd.hidden = false;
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
      sounds.wrong();
      break;
    case 'duplicate':
      fb.classList.add('meh');
      fb.textContent = `You already said ${result.answer.name}.`;
      break;
    case 'accepted': {
      fb.classList.add(result.newBest ? 'good' : 'ok');
      if (result.newBest) sounds.accepted(result.rank);
      else sounds.notHigher();
      const tail = result.newBest ? `Climbing to ${feet(round!.altitude)}!` : 'Not higher than your best.';
      fb.innerHTML = `<strong>${escapeHtml(result.answer.name)}</strong> ${rankDots(result.rank)} rank ${result.rank}. ${tail}`;
      const chip = document.createElement('li');
      chip.className = `chip r${result.rank}`;
      chip.textContent = `${result.answer.name} · ${result.rank}`;
      app.querySelector('#chips')!.prepend(chip);
      showFastForward();
      updateBalloon();
      break;
    }
  }
  // Restart the little pop/shake animation.
  void fb.offsetWidth;
  fb.classList.add('flash');
}

function updateBalloon(instant = false): void {
  const alt = round!.altitude;
  const lift = Math.min(1, alt / maxAltitude());
  app.querySelector<HTMLElement>('#balloon')?.style.setProperty('--lift', String(lift));
  const altEl = app.querySelector<HTMLElement>('#altitude');
  if (altEl) altEl.textContent = feet(alt);
  const sky = app.querySelector<HTMLElement>('.play-sky');
  if (sky) {
    const progress = skyProgress(alt, maxAltitude());
    if (instant) sky.classList.add('instant');
    applySky(sky, progress);
    if (instant) {
      void sky.offsetWidth;
      sky.classList.remove('instant');
    }
    const band = app.querySelector<HTMLElement>('#band');
    if (band) band.textContent = bandAt(progress).label;
  }
}

const DICTATION_ERRORS: Record<DictationError, string> = {
  blocked: 'The mic is blocked. Allow it in your browser settings, or type instead.',
  'no-speech': "Didn't catch that. Tap the mic and try again.",
  failed: "Voice didn't work just now. Type your answer instead.",
};

/** The mic button: speak an answer into the box, then tap Go to send it. */
function wireMic(input: HTMLInputElement, p: PromptScore): void {
  const btn = app.querySelector<HTMLButtonElement>('#mic');
  const Recognition = recognizerClass();
  if (!btn || !Recognition) return;
  const setListening = (on: boolean) => {
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', on ? 'Stop listening' : 'Say an answer');
    btn.classList.toggle('listening', on);
    btn.innerHTML = on ? micOnSvg : micSvg;
    input.placeholder = on ? 'Listening…' : 'Type an answer';
  };
  dictation = new Dictation(Recognition, {
    onText: (heard) => {
      if (round?.prompt === p) input.value = heard;
    },
    onListening: setListening,
    onError: (error) => {
      const fb = app.querySelector<HTMLElement>('#feedback');
      if (!fb || round?.prompt !== p) return;
      fb.className = 'feedback meh';
      fb.textContent = DICTATION_ERRORS[error];
    },
  });
  btn.addEventListener('click', () => {
    if (round?.prompt !== p || pending !== null) return;
    unlockSound();
    dictation?.toggle();
  });
}

function endPrompt(how: PromptEnd): void {
  if (!round || round.isOver || pending !== null) return;
  countdown?.stop();
  stopDictation();
  const skipped = how === 'skip';
  const result = skipped ? round.skip() : round.finishPrompt();
  updateBalloon();
  app.querySelector<HTMLInputElement>('#guess')?.setAttribute('disabled', '');
  app.querySelectorAll<HTMLButtonElement>('.actions button, .answer button').forEach((b) => (b.disabled = true));
  if (how === 'fastforward') {
    const timerEl = app.querySelector<HTMLElement>('#timer');
    if (timerEl) timerEl.textContent = '0';
    const barEl = app.querySelector<HTMLElement>('#timebar');
    if (barEl) showBlocks(barEl, Array.from(barEl.children), 0, true);
  }
  if (!skipped) sounds.timeUp();
  showBetween(result, how);
  pending = setTimeout(next, BETWEEN_MS);
}

function showBetween(result: PromptResult, how: PromptEnd): void {
  const el = app.querySelector<HTMLElement>('#between');
  if (!el) return;
  const title = how === 'skip' ? 'Skipped' : how === 'fastforward' ? 'Locked in!' : 'Time!';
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
  stopDictation();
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
      <div class="topbar">
        <div class="stat-panel">
          <span class="stat"><span class="stat-icon">${balloonSvg}</span><strong>${feet(r.altitude)}</strong></span>
        </div>
        ${soundButton()}
      </div>
      <div class="sky end-sky">
        ${scenery(2)}
        <span class="band-label">${bandAt(skyProgress(r.altitude, maxAltitude())).label}</span>
        <div class="balloon idle">${balloonSvg}</div>
        <div class="hills">${hillsSvg}</div>
      </div>
      <div class="panel">
        <h1 class="final">You reached <span class="nowrap">${feet(r.altitude)}</span></h1>
        <ul class="results">${rows}</ul>
        <pre class="share-preview" aria-label="Your result to share">${escapeHtml(text)}</pre>
        <div class="end-actions">
          <button class="primary big" id="share">Share</button>
          <button class="menu-btn" id="again">Play again</button>
        </div>
        <p class="feedback" id="copied" aria-live="polite"></p>
        ${reportHtml(r.results)}
      </div>
    </section>`;
  wireSoundButton();
  wireReport(r.results);
  applySky(app.querySelector<HTMLElement>('.end-sky')!, skyProgress(r.altitude, maxAltitude()));
  sounds.roundOver();
  app.querySelector('#again')!.addEventListener('click', () => void startRound());
  app.querySelector('#share')!.addEventListener('click', async () => {
    const ok = await copyText(text);
    const el = app.querySelector<HTMLElement>('#copied');
    if (el) el.textContent = ok ? 'Copied! Paste it anywhere.' : 'Copy didn\'t work here. Select the result above to copy it.';
  });
}

/** Answers this round refused, with the prompt each was typed for. */
function refusedAnswers(results: readonly PromptResult[]): Suggestion[] {
  return results.flatMap((res) => res.refused.map((answer) => ({ prompt: res.prompt, answer })));
}

/** The small "Suggest it" link at the foot of the end screen, and its panel. */
function reportHtml(results: readonly PromptResult[]): string {
  const refused = refusedAnswers(results);
  const items = refused
    .map(
      (s, i) =>
        `<li><label><input type="checkbox" data-i="${i}"><span><strong>${escapeHtml(s.answer)}</strong> <span class="report-for">${escapeHtml(s.prompt)}</span></span></label></li>`,
    )
    .join('');
  const prompts = results.map((res, i) => `<option value="${i}">${escapeHtml(res.prompt)}</option>`).join('');
  return `
    <div class="report">
      <button class="report-link" id="report-open" aria-expanded="false" aria-controls="report-panel">Niche answer didn't count? Suggest it</button>
      <div class="report-panel" id="report-panel" hidden>
        <p class="report-title">Answers to add</p>
        ${refused.length ? `<ul class="report-list">${items}</ul>` : '<p class="report-note">No refused answers this round.</p>'}
        <label class="report-other">Another answer
          <input id="report-text" maxlength="80" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Type it here">
        </label>
        <select id="report-prompt" aria-label="Which question it was for">${prompts}</select>
        ${reportsOn() ? '<button class="menu-btn report-send" id="report-send" disabled>Send</button>' : '<p class="report-note">Sending isn&#39;t switched on yet.</p>'}
        <p class="report-note" id="report-done" aria-live="polite"></p>
      </div>
    </div>`;
}

function wireReport(results: readonly PromptResult[]): void {
  const open = app.querySelector<HTMLButtonElement>('#report-open');
  const panel = app.querySelector<HTMLElement>('#report-panel');
  if (!open || !panel) return;
  open.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    open.setAttribute('aria-expanded', String(!panel.hidden));
  });
  const send = panel.querySelector<HTMLButtonElement>('#report-send');
  if (!send) return;
  const refused = refusedAnswers(results);
  const text = panel.querySelector<HTMLInputElement>('#report-text')!;
  const which = panel.querySelector<HTMLSelectElement>('#report-prompt')!;
  const chosen = (): Suggestion[] => {
    const picked = [...panel.querySelectorAll<HTMLInputElement>('.report-list input:checked')].map((box) => refused[Number(box.dataset.i)]);
    const other = cleanSuggestion(text.value);
    if (other) picked.push({ prompt: results[Number(which.value)]?.prompt ?? '', answer: other });
    return picked;
  };
  panel.addEventListener('input', () => {
    send.disabled = chosen().length === 0;
  });
  send.addEventListener('click', async () => {
    const items = chosen();
    if (items.length === 0) return;
    send.disabled = true;
    const done = panel.querySelector<HTMLElement>('#report-done')!;
    done.textContent = 'Sending…';
    if (await sendReports(items)) {
      panel.innerHTML = `<p class="report-note">Thanks! ${items.length === 1 ? 'It goes' : 'They go'} on the list to check.</p>`;
    } else {
      done.textContent = "Couldn't send just now. Try again in a bit.";
      send.disabled = false;
    }
  });
}

showStart();
