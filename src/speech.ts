/**
 * Voice answers through the browser's own speech recognition
 * (SpeechRecognition, or webkitSpeechRecognition on iPhone Safari).
 * Nothing is recorded or sent by the game itself; the browser does the listening.
 */

interface RecognitionAlternative {
  transcript: string;
}
interface RecognitionResult {
  readonly length: number;
  readonly isFinal: boolean;
  [index: number]: RecognitionAlternative;
}
interface RecognitionEvent {
  readonly resultIndex: number;
  readonly results: { readonly length: number; [index: number]: RecognitionResult };
}

/** The part of the browser's recognizer that the game uses. */
export interface Recognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type RecognizerClass = new () => Recognizer;

/** The browser's recognizer class, or null where there is none. */
export function recognizerClass(win: unknown = globalThis): RecognizerClass | null {
  const w = win as { SpeechRecognition?: RecognizerClass; webkitSpeechRecognition?: RecognizerClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Tidy what was heard into an answer: no end punctuation, single spaces. */
export function cleanTranscript(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.,!?;:]+$/u, '')
    .trim();
}

export type DictationError = 'blocked' | 'no-speech' | 'failed';

export interface DictationHandlers {
  /** What has been heard so far (updates while the player speaks). */
  onText: (text: string) => void;
  /** Listening started (true) or stopped (false). */
  onListening: (listening: boolean) => void;
  onError?: (error: DictationError) => void;
}

/**
 * One tap starts listening for a single answer; the words fill the answer box
 * and listening stops by itself after a pause. It never submits the answer.
 */
export class Dictation {
  private recognizer: Recognizer | null = null;

  constructor(
    private readonly Recognition: RecognizerClass,
    private readonly handlers: DictationHandlers,
    private readonly lang = 'en-US',
  ) {}

  get listening(): boolean {
    return this.recognizer !== null;
  }

  toggle(): void {
    if (this.listening) this.stop();
    else this.start();
  }

  start(): void {
    if (this.recognizer) return;
    const rec = new this.Recognition();
    rec.lang = this.lang;
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      let heard = '';
      for (let i = 0; i < event.results.length; i++) heard += event.results[i][0]?.transcript ?? '';
      const text = cleanTranscript(heard);
      if (text) this.handlers.onText(text);
    };
    rec.onerror = (event) => {
      if (event.error === 'aborted') return;
      const error: DictationError =
        event.error === 'not-allowed' || event.error === 'service-not-allowed'
          ? 'blocked'
          : event.error === 'no-speech'
            ? 'no-speech'
            : 'failed';
      this.handlers.onError?.(error);
    };
    rec.onend = () => {
      if (this.recognizer !== rec) return;
      this.recognizer = null;
      this.handlers.onListening(false);
    };
    this.recognizer = rec;
    try {
      rec.start();
    } catch {
      this.recognizer = null;
      this.handlers.onError?.('failed');
      return;
    }
    this.handlers.onListening(true);
  }

  /** Stop listening and keep what was heard. */
  stop(): void {
    const rec = this.recognizer;
    if (!rec) return;
    this.recognizer = null;
    rec.stop();
    this.handlers.onListening(false);
  }

  /** Stop listening and drop anything still on its way (prompt ended). */
  cancel(): void {
    const rec = this.recognizer;
    if (!rec) return;
    this.recognizer = null;
    rec.onresult = null;
    rec.abort();
    this.handlers.onListening(false);
  }
}
