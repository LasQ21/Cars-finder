import { describe, expect, it } from 'vitest';
import { medianSorted, quantileSorted, sortedCopy, withoutOutliersSorted } from './stats';

describe('sortedCopy', () => {
  it('sorts numerically and does not mutate input', () => {
    const input = [10, 9, 100, 1];
    expect(sortedCopy(input)).toEqual([1, 9, 10, 100]);
    expect(input).toEqual([10, 9, 100, 1]);
  });
});

describe('medianSorted', () => {
  it.each([
    { xs: [5], want: 5 },
    { xs: [1, 3, 9], want: 3 },
    { xs: [1, 3, 5, 9], want: 4 },
    { xs: [4000, 4500], want: 4250 },
    { xs: [4000, 4001], want: 4000.5 },
  ])('median($xs) = $want', ({ xs, want }) => {
    expect(medianSorted(xs)).toBe(want);
  });

  it('is NaN for empty input', () => {
    expect(medianSorted([])).toBeNaN();
  });
});

describe('quantileSorted', () => {
  it('interpolates linearly (type 7)', () => {
    const xs = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(quantileSorted(xs, 0.25)).toBe(2.75);
    expect(quantileSorted(xs, 0.75)).toBe(6.25);
    expect(quantileSorted(xs, 0)).toBe(1);
    expect(quantileSorted(xs, 1)).toBe(8);
  });
});

describe('withoutOutliersSorted', () => {
  it.each([
    {
      name: 'drops a high outlier',
      xs: [4800, 4900, 5000, 5100, 5200, 12000],
      want: [4800, 4900, 5000, 5100, 5200],
    },
    {
      name: 'drops a low outlier (e.g. damaged car priced low)',
      xs: [900, 4800, 4900, 5000, 5100, 5200],
      want: [4800, 4900, 5000, 5100, 5200],
    },
    {
      name: 'keeps a tight sample intact',
      xs: [4500, 4700, 5000, 5300, 5600],
      want: [4500, 4700, 5000, 5300, 5600],
    },
    {
      name: 'leaves fewer than 4 values untouched',
      xs: [1000, 5000, 50000],
      want: [1000, 5000, 50000],
    },
    {
      name: 'keeps values exactly on the fence',
      // n=9: q1=xs[2]=3, q3=xs[6]=5, iqr=2 → fences [0, 8]
      xs: [0, 3, 3, 4, 4, 4, 5, 5, 8],
      want: [0, 3, 3, 4, 4, 4, 5, 5, 8],
    },
    {
      name: 'drops a value just past the fence',
      xs: [0, 3, 3, 4, 4, 4, 5, 5, 8.5],
      want: [0, 3, 3, 4, 4, 4, 5, 5],
    },
  ])('$name', ({ xs, want }) => {
    expect(withoutOutliersSorted(xs)).toEqual(want);
  });

  it('keeps all values when they are identical', () => {
    expect(withoutOutliersSorted([5000, 5000, 5000, 5000])).toEqual([5000, 5000, 5000, 5000]);
  });
});
