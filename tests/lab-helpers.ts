import type { Model } from '../src/brain';
/** A model that says the given lines, one per call. */
export function brainStub(lines: string[]) {
  let i = 0;
  const model: Model = async () => ({ text: lines[Math.min(i++, lines.length - 1)] });
  return { model };
}
