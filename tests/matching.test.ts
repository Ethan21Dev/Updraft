import { describe, expect, it } from 'vitest';
import {
  AnswerMatcher,
  allowedTypos,
  editDistance,
  normalize,
  sharedSuffixLength,
  typoBudget,
} from '../src/matching';
import { dinosaurs } from '../src/data/dinosaurs';
import type { Answer } from '../src/types';

const matcher = AnswerMatcher.forCategory(dinosaurs);
const nameOf = (input: string) => matcher.match(input)?.answer.name ?? null;

describe('normalize', () => {
  it('ignores case, spacing, punctuation and accents', () => {
    expect(normalize('  T-Rex ')).toBe('trex');
    expect(normalize('t. rex')).toBe('trex');
    expect(normalize('Beyoncé')).toBe('beyonce');
    expect(normalize("Guns N' Roses")).toBe('gunsnroses');
  });

  it('reads + and # so C++ and C# stay apart from C', () => {
    expect(normalize('C++')).toBe(normalize('C plus plus'));
    expect(normalize('C#')).toBe(normalize('C Sharp'));
    expect(normalize('C++')).not.toBe(normalize('C'));
  });

  it('reads & as "and" and drops a leading "the"', () => {
    expect(normalize('The Beatles')).toBe('beatles');
    expect(normalize('Simon & Garfunkel')).toBe(normalize('Simon and Garfunkel'));
  });

  it('returns an empty key for blank or symbol-only input', () => {
    expect(normalize('   ')).toBe('');
    expect(normalize('!!!')).toBe('');
  });
});

describe('editDistance', () => {
  it('counts inserts, deletes and substitutions', () => {
    expect(editDistance('kitten', 'sitting')).toBe(3);
    expect(editDistance('abc', 'abc')).toBe(0);
    expect(editDistance('', 'abc')).toBe(3);
  });

  it('counts a swap of neighbouring letters as one typo', () => {
    expect(editDistance('stegosaurus', 'stegosuarus')).toBe(1);
  });

  it('stops early past the limit', () => {
    expect(editDistance('a', 'abcdefgh', 2)).toBe(3);
    expect(editDistance('abcdef', 'uvwxyz', 1)).toBe(2);
  });
});

describe('allowedTypos', () => {
  it('allows more typos for longer names and none for very short ones', () => {
    expect(allowedTypos(2)).toBe(0);
    expect(allowedTypos(3)).toBe(0);
    expect(allowedTypos(5)).toBe(1);
    expect(allowedTypos(8)).toBe(2);
    expect(allowedTypos(15)).toBe(3);
  });
});

describe('typoBudget', () => {
  it('finds the shared ending of two keys', () => {
    expect(sharedSuffixLength('mosasaurus', 'maiasaurus')).toBe(7);
    expect(sharedSuffixLength('abc', 'xyz')).toBe(0);
  });

  it('ignores a shared suffix when deciding how many typos to allow', () => {
    // Only "mos" vs "mai" really differs, too short to allow any typo.
    expect(typoBudget('mosasaurus', 'maiasaurus')).toBe(0);
    expect(typoBudget('saurus', 'nigersaurus')).toBe(0);
    expect(typoBudget('iguanadon', 'iguanodon')).toBe(2);
  });
});

describe('AnswerMatcher', () => {
  it('matches exact names regardless of case and spacing', () => {
    expect(nameOf('triceratops')).toBe('Triceratops');
    expect(nameOf('  STEGOSAURUS  ')).toBe('Stegosaurus');
  });

  it('matches aliases', () => {
    expect(nameOf('T. rex')).toBe('Tyrannosaurus');
    expect(nameOf('trex')).toBe('Tyrannosaurus');
    expect(nameOf('Tyrannosaurus Rex')).toBe('Tyrannosaurus');
    expect(nameOf('Pinocchio rex')).toBe('Qianzhousaurus');
    expect(nameOf('yi qi')).toBe('Yi');
  });

  it('marks exact and fuzzy matches', () => {
    expect(matcher.match('Iguanodon')).toMatchObject({ exact: true, distance: 0 });
    expect(matcher.match('Iguanadon')).toMatchObject({ exact: false, distance: 1 });
  });

  it('forgives common misspellings', () => {
    expect(nameOf('Iguanadon')).toBe('Iguanodon');
    expect(nameOf('Stegasaurus')).toBe('Stegosaurus');
    expect(nameOf('Velociraptur')).toBe('Velociraptor');
    expect(nameOf('Pachycephalasaurus')).toBe('Pachycephalosaurus');
    expect(nameOf('Archeopteryx')).toBe('Archaeopteryx');
    expect(nameOf('spinosaur')).toBe('Spinosaurus');
    expect(nameOf('Brachiosaur')).toBe('Brachiosaurus');
  });

  it('rejects things that are not on the list', () => {
    expect(nameOf('Pteranodon')).toBeNull();
    expect(nameOf('Pterodactyl')).toBeNull();
    expect(nameOf('Mosasaurus')).toBeNull();
    expect(nameOf('Plesiosaurus')).toBeNull();
    expect(nameOf('Dimetrodon')).toBeNull();
    expect(nameOf('Godzilla')).toBeNull();
    expect(nameOf('')).toBeNull();
    expect(nameOf('saurus')).toBeNull();
  });

  it('needs very short names spelled exactly', () => {
    expect(nameOf('Yi')).toBe('Yi');
    expect(nameOf('Yo')).toBeNull();
    expect(nameOf('rex')).toBeNull();
  });

  it('picks the closest name when a typo is near two answers', () => {
    // One typo from Pentaceratops, more from Protoceratops.
    expect(nameOf('Pentaceretops')).toBe('Pentaceratops');
    expect(nameOf('Protoceretops')).toBe('Protoceratops');
  });

  it('prefers the better known answer when two are equally close', () => {
    const answers: Answer[] = [
      { name: 'Abcdefgh', aliases: [], rank: 6 },
      { name: 'Abcdefgx', aliases: [], rank: 2 },
    ];
    const m = new AnswerMatcher(answers);
    expect(m.match('Abcdefgz')?.answer.name).toBe('Abcdefgx');
  });

  it('gives a deep-tail name one typo fewer than the ranked list', () => {
    const answers: Answer[] = [{ name: 'Stephen Carey', aliases: [], rank: 7 }];
    const ranked = new AnswerMatcher(answers);
    const deep = new AnswerMatcher(answers, [], 0);
    expect(deep.match('Stephen Carey')?.answer.name).toBe('Stephen Carey');
    expect(deep.match('Stephen Carrey')?.answer.name).toBe('Stephen Carey');
    // Two typos: fine in the ranked list, too many in the deep tail.
    expect(ranked.match('Stepen Cary')?.answer.name).toBe('Stephen Carey');
    expect(deep.match('Stepen Cary')).toBeNull();
  });

  it('takes a deep-tail alias only when typed exactly', () => {
    const answers: Answer[] = [{ name: 'Dorothy Shakespear', aliases: ['Shakespear'], rank: 7 }];
    const deep = new AnswerMatcher(answers, [], 0);
    expect(deep.match('Shakespear')?.answer.name).toBe('Dorothy Shakespear');
    expect(deep.match('Shakespeare')).toBeNull();
    expect(new AnswerMatcher(answers).match('Shakespeare')?.answer.name).toBe('Dorothy Shakespear');
  });

  it('matches every name and alias in the dinosaur list to itself', () => {
    for (const answer of dinosaurs.answers) {
      for (const text of [answer.name, ...answer.aliases]) {
        expect(nameOf(text), text).toBe(answer.name);
      }
    }
  });
});

describe('more ways to write an answer', () => {
  const m = new AnswerMatcher([
    { name: 'Saint Petersburg', aliases: [], rank: 2 },
    { name: 'Final Fantasy VII', aliases: [], rank: 3 },
    { name: 'Beagle', aliases: [], rank: 1 },
    { name: 'Black Eyed Peas', aliases: [], rank: 2 },
    { name: 'Natal', aliases: [], rank: 5 },
    { name: 'Malmö', aliases: [], rank: 5 },
    { name: 'Mount Fuji', aliases: [], rank: 4 },
  ]);
  const name = (t: string) => m.match(t)?.answer.name;

  it('reads short forms and Roman numerals one way', () => {
    expect(normalize('St. Petersburg')).toBe(normalize('Saint Petersburg'));
    expect(name('St Petersburg')).toBe('Saint Petersburg');
    expect(name('Mt Fuji')).toBe('Mount Fuji');
    expect(name('Final Fantasy 7')).toBe('Final Fantasy VII');
  });

  it('folds letters that accents alone miss', () => {
    expect(name('Malmo')).toBe('Malmö');
    expect(normalize('Straße')).toBe('strasse');
  });

  it('accepts the singular or plural', () => {
    expect(name('Beagles')).toBe('Beagle');
    expect(name('Black Eyed Pea')).toBe('Black Eyed Peas');
  });

  it('ignores a place added after the answer', () => {
    expect(name('Natal, Brazil')).toBe('Natal');
    expect(name('Natal in Brazil')).toBe('Natal');
    expect(name('natal (brazil)')).toBe('Natal');
  });

  it('keeps a Roman numeral that is also a word intact', () => {
    expect(normalize('Malcolm X')).toBe('malcolmx');
    expect(normalize('I Love Lucy')).toBe('ilovelucy');
  });
});

describe('rejected names', () => {
  const m = new AnswerMatcher(
    [
      { name: 'Newport', aliases: [], rank: 2 },
      { name: 'Boston', aliases: ['Boston, Lincolnshire'], rank: 5 },
      { name: 'Franca', aliases: [], rank: 6 },
    ],
    ['New York', 'Boston', 'France'],
  );

  it('never count, even when an answer shares the name or is one typo away', () => {
    expect(m.match('New York')).toBeNull();
    expect(m.match('Boston')).toBeNull();
    expect(m.match('Boston, USA')).toBeNull();
    expect(m.match('France')).toBeNull();
  });

  it('leave the real answers alone', () => {
    expect(m.match('Newport')?.answer.name).toBe('Newport');
    expect(m.match('Franca')?.answer.name).toBe('Franca');
  });
});
