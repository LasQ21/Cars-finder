/**
 * Small, allocation-light statistics helpers for pricing.
 * All functions are pure and expect finite numbers.
 */

/** Ascending numeric sort on a copy (never mutates the input). */
export function sortedCopy(values: readonly number[]): number[] {
  return values.slice().sort((a, b) => a - b);
}

/**
 * Quantile of an already ascending-sorted array, linear interpolation between
 * closest ranks (R type 7 / numpy default). Returns NaN for an empty array.
 */
export function quantileSorted(sorted: readonly number[], q: number): number {
  const n = sorted.length;
  if (n === 0) return Number.NaN;
  if (n === 1) return sorted[0]!;
  const pos = (n - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const a = sorted[lo]!;
  const b = sorted[hi]!;
  return a + (b - a) * (pos - lo);
}

/** Median of an ascending-sorted array (mean of the two middle values when even). */
export function medianSorted(sorted: readonly number[]): number {
  return quantileSorted(sorted, 0.5);
}

/** Below this many values quartiles are too unstable to call anything an outlier. */
export const MIN_VALUES_FOR_IQR = 4;

/** Tukey fence multiplier. */
export const IQR_K = 1.5;

/**
 * Drops values outside [Q1 − k·IQR, Q3 + k·IQR]. Input must be sorted ascending;
 * output stays sorted. With fewer than MIN_VALUES_FOR_IQR values returns a copy as is.
 */
export function withoutOutliersSorted(sorted: readonly number[], k: number = IQR_K): number[] {
  if (sorted.length < MIN_VALUES_FOR_IQR) return sorted.slice();
  const q1 = quantileSorted(sorted, 0.25);
  const q3 = quantileSorted(sorted, 0.75);
  const iqr = q3 - q1;
  const lo = q1 - k * iqr;
  const hi = q3 + k * iqr;
  return sorted.filter((v) => v >= lo && v <= hi);
}
