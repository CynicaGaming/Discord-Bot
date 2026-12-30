// Reads what players type, such as "2d6+3" or "6x 4d6kh3 Stats", and rolls it.
import { randomInt } from 'node:crypto';
import { FormError } from '../../core/form.ts';

/** Together, with every repetition. */
const MOST_DICE = 100;
const MOST_TIMES = 10;
export const LONGEST = 80;

type Compare = '>=' | '<=' | '>' | '<' | '=';
/** Dice, or a number to add. sign: 1 or -1. */
type Term = { sign: number } & (
  | { flat: number }
  | { count: number; sides: number | 'F'; explodes: boolean; keep?: { best: boolean; count: number }; hits?: { compare: Compare; than: number } }
);
export interface Roll {
  times: number;
  terms: Term[];
  /** The dice without the label. */
  text: string;
  label: string;
}

export interface Die { value: number; sides: number | 'F'; kept: boolean; /** Reached the number, for those that are counted. */ hit?: boolean }
export interface Outcome {
  dice: Die[];
  total: number;
  /** What was added up, such as "14 + 5". */
  sum: string;
  counts: boolean;
  /** A 20 or a 1 on the only d20 that counts. */
  natural?: 20 | 1;
}

const DICE = /(\d{0,4})d(\d{1,5}|%|f(?![a-z]))(!)?(?:(kh|kl|dh|dl|k)(\d{1,3}))?(?:\s*(>=|<=|>|<|=)\s*(\d{1,4}))?(?:\s+(adv|dis)(?:antage)?(?=\s*[+-]\s*\d*d?\d))?/iy;
const NUMBER = /\d{1,7}(?![\da-z])/iy;

const ADVANTAGE = 'Advantage and disadvantage are for a single die, such as `1d20 adv`.';
const both = (which: string) => ({ count: 2, keep: { best: which.toLowerCase() === 'adv', count: 1 } });

export function read(typed: string, sides: number): Roll {
  const all = typed.trim();
  // Roll Again adds a separator to what was typed.
  if (all.length > LONGEST + 3) throw new FormError(`Enter up to ${LONGEST} characters.`, 'Roll Too Long');
  // A number by itself is a die with so many sides.
  const text = !all ? `1d${sides}` : /^\d+$/.test(all) ? `1d${all}` : all;
  const invalid = (why = 'Enter dice such as `2d6+3`, `4d6kh3` or `1d20 adv`.') => new FormError(why, 'Invalid Roll');

  let at = 0;
  const next = (pattern: RegExp) => {
    pattern.lastIndex = at;
    const found = pattern.exec(text);
    if (found) at = pattern.lastIndex;
    return found;
  };
  const times = Number(next(/(\d{1,3})\s*x\s*(?=\d*d)/iy)?.[1] ?? 1);
  if (times < 1 || times > MOST_TIMES) throw invalid(`A roll can be repeated up to ${MOST_TIMES} times.`);
  const start = at;

  const terms: Term[] = [];
  for (;;) {
    const before = at;
    const operator = next(terms.length ? /\s*([+-])\s*/y : /()/y);
    const sign = operator?.[1] === '-' ? -1 : 1;
    const dice = operator && next(DICE);
    const number = operator && !dice && next(NUMBER);
    if (!dice && !number) {
      // "1d20 - sneaking" is a roll with a label.
      at = before;
      break;
    }
    if (number) terms.push({ sign, flat: Number(number[0]) });
    else terms.push(diceTerm(dice!, sign, invalid));
  }
  // At the end it is for the d20, as in "1d20+1d4+5 adv".
  const twice = next(/\s+(adv|dis)(?:antage)?(?![a-z])/iy)?.[1];
  if (twice) {
    const all = terms.filter((term) => 'count' in term);
    const [only, ...others] = all.length > 1 ? all.filter((term) => term.sides === 20) : all;
    if (!only || others.length || only.count > 1 || only.keep) throw invalid(ADVANTAGE);
    Object.assign(only, both(twice));
  }
  const rest = text.slice(at);
  // Something like "2d6+x" or "1d20kh" is a mistake, and not a label.
  if (!terms.some((term) => 'count' in term) || (rest && !/^\s/.test(rest))) throw invalid();
  const count = terms.reduce((sum, term) => sum + ('count' in term ? term.count : 0), 0) * times;
  if (count > MOST_DICE) throw invalid(`Roll up to ${MOST_DICE} dice at once.`);
  return { times, terms, text: (times > 1 ? `${times}x ` : '') + text.slice(start, at).trim(), label: rest.trim().replace(/^[-#:]\s*/, '') };
}

function diceTerm([, many, faces, explodes, pick, picked, compare, than, twice]: RegExpExecArray, sign: number, invalid: (why?: string) => FormError): Term {
  let count = many ? Number(many) : 1;
  const sides = faces === '%' ? 100 : /f/i.test(faces) ? 'F' : Number(faces);
  if (!count) throw invalid();
  if (sides !== 'F' && (sides < 2 || sides > 1000)) throw invalid('Dice have 2 to 1,000 sides.');
  let keep: { best: boolean; count: number } | undefined;
  if (twice) {
    if (count > 1 || pick) throw invalid(ADVANTAGE);
    ({ count, keep } = both(twice));
  } else if (pick) {
    const [how, which] = pick.toLowerCase();
    const left = how === 'k' ? Number(picked) : count - Number(picked);
    if (left < 1 || left > count || !Number(picked)) throw invalid(`\`${pick}${picked}\` doesn't fit ${count} dice.`);
    // Dropping the lowest keeps the best.
    keep = { best: how === 'k' ? which !== 'l' : which === 'l', count: left };
  }
  return { sign, count, sides, explodes: !!explodes, ...(keep && { keep }), ...(compare && { hits: { compare: compare as Compare, than: Number(than) } }) };
}

const COMPARE: Record<Compare, (a: number, b: number) => boolean> = { '>=': (a, b) => a >= b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '<': (a, b) => a < b, '=': (a, b) => a === b };

/** random: a whole number from the first up to, but without, the second. */
export function roll({ terms }: Pick<Roll, 'terms'>, random: (from: number, to: number) => number = randomInt): Outcome {
  const dice: Die[] = [];
  const parts: string[] = [];
  let total = 0;
  for (const term of terms) {
    let value: number;
    if ('flat' in term) value = term.flat;
    else {
      const { sides, keep, hits } = term;
      const mine: Die[] = [];
      let left = term.count;
      while (left > 0) {
        left--;
        const face = sides === 'F' ? random(-1, 2) : random(1, sides + 1);
        mine.push({ value: face, sides, kept: true });
        // Every highest number adds a die, but not forever.
        if (term.explodes && face === (sides === 'F' ? 1 : sides) && mine.length + left + dice.length < MOST_DICE * 2) left++;
      }
      if (keep) for (const die of mine.toSorted((a, b) => (keep.best ? b.value - a.value : a.value - b.value)).slice(keep.count)) die.kept = false;
      const kept = mine.filter((die) => die.kept);
      if (hits) for (const die of kept) die.hit = COMPARE[hits.compare](die.value, hits.than);
      value = hits ? kept.filter((die) => die.hit).length : kept.reduce((sum, die) => sum + die.value, 0);
      dice.push(...mine);
    }
    total += term.sign * value;
    parts.push(`${parts.length ? (term.sign < 0 ? ' - ' : ' + ') : ''}${value}`);
  }
  const twenties = dice.filter((die) => die.kept && die.sides === 20);
  const [only] = twenties;
  return {
    dice, total, sum: parts.join(''), counts: terms.some((term) => 'hits' in term),
    ...(twenties.length === 1 && only.hit === undefined && (only.value === 20 || only.value === 1) && { natural: only.value }),
  };
}
