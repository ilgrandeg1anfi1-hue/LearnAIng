/** A citation in an answer: "[3]" or "[1, 4]". Global: reset lastIndex or use matchAll/replace. */
export const CITATION = /\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\]/g

/** Numbers cited in `text`, each once, in order of first appearance. */
export function citedNumbers(text: string): number[] {
  return [...new Set([...text.matchAll(CITATION)].flatMap((m) => m[1].split(',').map(Number)))]
}
