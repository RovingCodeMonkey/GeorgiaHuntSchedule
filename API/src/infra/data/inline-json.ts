/**
 * A value on one line, spaced as the hand-transcribed seed files are
 * (`{"route": "Allatoona", "counties": []}`), so files written back by a data load diff cleanly.
 */
export function inline(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(inline).join(', ')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value)
      .map(([k, v]) => `${JSON.stringify(k)}: ${inline(v)}`)
      .join(', ')}}`;
  }
  return JSON.stringify(value);
}
