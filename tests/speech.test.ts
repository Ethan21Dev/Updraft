import { describe, expect, it, vi } from 'vitest';
import { cleanTranscript, Dictation, recognizerClass, type Recognizer } from '../src/speech';

/** A stand-in for the browser's recognizer that the test drives by hand. */
class FakeRecognizer implements Recognizer {
  static last: FakeRecognizer | null = null;
  lang = '';
  continuous = true;
  interimResults = false;
  maxAlternatives = 0;
  onresult: Recognizer['onresult'] = null;
  onerror: Recognizer['onerror'] = null;
  onend: Recognizer['onend'] = null;
  started = false;
  stopped = false;
  aborted = false;
  constructor() {
    FakeRecognizer.last = this;
  }
  start() {
    this.started = true;
  }
  stop() {
    this.stopped = true;
    this.onend?.();
  }
  abort() {
    this.aborted = true;
    this.onend?.();
  }
  hear(...parts: Array<[string, boolean]>) {
    const results = parts.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal }));
    this.onresult?.({ resultIndex: 0, results });
  }
}

function setup() {
  const onText = vi.fn();
  const onListening = vi.fn();
  const onError = vi.fn();
  const d = new Dictation(FakeRecognizer, { onText, onListening, onError });
  return { d, onText, onListening, onError };
}

describe('speech support', () => {
  it('finds the standard or the webkit recognizer, or none', () => {
    expect(recognizerClass({})).toBeNull();
    expect(recognizerClass({ webkitSpeechRecognition: FakeRecognizer })).toBe(FakeRecognizer);
    expect(recognizerClass({ SpeechRecognition: FakeRecognizer, webkitSpeechRecognition: Object })).toBe(FakeRecognizer);
  });

  it('tidies what was heard into an answer', () => {
    expect(cleanTranscript('  Rio de   Janeiro. ')).toBe('Rio de Janeiro');
    expect(cleanTranscript('Brazil!?')).toBe('Brazil');
    expect(cleanTranscript('AC/DC')).toBe('AC/DC');
    expect(cleanTranscript('')).toBe('');
  });
});

describe('Dictation', () => {
  it('listens for one answer in English with live text', () => {
    const { d, onListening } = setup();
    d.start();
    const rec = FakeRecognizer.last!;
    expect(rec.started).toBe(true);
    expect(rec.lang).toBe('en-US');
    expect(rec.continuous).toBe(false);
    expect(rec.interimResults).toBe(true);
    expect(d.listening).toBe(true);
    expect(onListening).toHaveBeenLastCalledWith(true);
  });

  it('fills in the words as they are heard, and never sends them', () => {
    const { d, onText } = setup();
    d.start();
    const rec = FakeRecognizer.last!;
    rec.hear(['Sao', false]);
    expect(onText).toHaveBeenLastCalledWith('Sao');
    rec.hear(['Sao Paulo.', true]);
    expect(onText).toHaveBeenLastCalledWith('Sao Paulo');
    rec.hear(['Sao ', true], ['Paulo', false]);
    expect(onText).toHaveBeenLastCalledWith('Sao Paulo');
  });

  it('stops by itself after a pause', () => {
    const { d, onListening } = setup();
    d.start();
    FakeRecognizer.last!.onend?.();
    expect(d.listening).toBe(false);
    expect(onListening).toHaveBeenLastCalledWith(false);
  });

  it('toggles off on a second tap', () => {
    const { d } = setup();
    d.toggle();
    const rec = FakeRecognizer.last!;
    d.toggle();
    expect(rec.stopped).toBe(true);
    expect(d.listening).toBe(false);
  });

  it('drops late words when cancelled', () => {
    const { d, onText } = setup();
    d.start();
    const rec = FakeRecognizer.last!;
    d.cancel();
    expect(rec.aborted).toBe(true);
    rec.hear(['Pele', true]);
    expect(onText).not.toHaveBeenCalled();
  });

  it('reports a blocked mic and silence, but not its own cancel', () => {
    const { d, onError } = setup();
    d.start();
    FakeRecognizer.last!.onerror?.({ error: 'not-allowed' });
    expect(onError).toHaveBeenLastCalledWith('blocked');
    FakeRecognizer.last!.onerror?.({ error: 'no-speech' });
    expect(onError).toHaveBeenLastCalledWith('no-speech');
    FakeRecognizer.last!.onerror?.({ error: 'network' });
    expect(onError).toHaveBeenLastCalledWith('failed');
    onError.mockClear();
    FakeRecognizer.last!.onerror?.({ error: 'aborted' });
    expect(onError).not.toHaveBeenCalled();
  });

  it('copes with a recognizer that refuses to start', () => {
    class Refuses extends FakeRecognizer {
      start() {
        throw new Error('busy');
      }
    }
    const onError = vi.fn();
    const onListening = vi.fn();
    const d = new Dictation(Refuses, { onText: vi.fn(), onListening, onError });
    d.start();
    expect(d.listening).toBe(false);
    expect(onError).toHaveBeenCalledWith('failed');
    expect(onListening).not.toHaveBeenCalled();
  });
});
