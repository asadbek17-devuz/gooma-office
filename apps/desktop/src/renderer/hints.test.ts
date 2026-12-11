import { describe, expect, it } from 'vitest';
import { generateLabels, matchLabels, rectInViewport, visibleCenter } from './hints';

describe('generateLabels', () => {
  it('2 harfli, tartibli, noyob', () => {
    const l = generateLabels(5);
    expect(l).toEqual(['aa', 'as', 'ad', 'af', 'ag']);
    expect(new Set(generateLabels(81)).size).toBe(81);
    expect(generateLabels(81).every((x) => x.length === 2)).toBe(true);
  });
  it('ko‘p elementda 3 harfga o‘sadi, prefikssiz', () => {
    const l = generateLabels(100);
    expect(l[0]).toHaveLength(3);
    expect(new Set(l).size).toBe(100);
  });
  it('bo‘sh', () => expect(generateLabels(0)).toEqual([]));
});

describe('matchLabels', () => {
  const l = generateLabels(20);
  it('prefiks bo‘yicha filtrlaydi', () => {
    expect(matchLabels(l, 'a').matches.length).toBe(9);
    expect(matchLabels(l, 'a').unique).toBeNull();
  });
  it('to‘liq mos kelsa unique', () => {
    expect(matchLabels(l, 'AS').unique).toBe(1);
    expect(matchLabels(l, 'zz').matches).toEqual([]);
  });
});

describe('geometriya', () => {
  it('viewportdagi / tashqaridagi', () => {
    expect(rectInViewport({ left: 10, top: 10, width: 50, height: 20 }, 1440, 900)).toBe(true);
    expect(rectInViewport({ left: 10, top: 950, width: 50, height: 20 }, 1440, 900)).toBe(false);
    expect(rectInViewport({ left: -100, top: 10, width: 50, height: 20 }, 1440, 900)).toBe(false);
    expect(rectInViewport({ left: 10, top: 10, width: 0, height: 20 }, 1440, 900)).toBe(false);
  });
  it('qisman ko‘rinadigan markaz', () => {
    const c = visibleCenter({ left: 1400, top: 10, width: 100, height: 20 }, 1440, 900);
    expect(c.x).toBeLessThan(1440);
  });
});
