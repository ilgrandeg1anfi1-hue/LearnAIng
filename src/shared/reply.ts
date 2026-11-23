// Checks on model replies shared by main (what gets saved and sent back) and the renderer (what is shown while streaming).

/**
 * Reasoning some models stream inside the answer (`<think>…</think>`, DeepSeek R1, Qwen 3): never shown or saved.
 * An unclosed block at the end is a reasoning still streaming, dropped too.
 */
/** Separates a deep report from its source analysis in the streamed Markdown: an HTML comment renders as nothing. */
export const ANALYSIS_MARK = '<!-- analysis -->'

// Closed blocks anywhere; an unclosed one only at the start, where models stream it: a lone "<think>" later on (an
// answer about the tag) is text, and dropping everything after it lost the rest of the answer.
export const stripThinking = (text: string) =>
  text.replace(/<think>[\s\S]*?<\/think>\s*/g, '').replace(/^\s*<think>[\s\S]*$/, '').replace(/^\s+/, '')

// "qwen2.5:0.5b", "llama-3.2-3b-instruct", "gemma3:1b"; not "70b", "120b", nor model names without a size.
const SIZE = /(?:^|[^a-z0-9.])(\d+(?:\.\d+)?)b(?![a-z])/i
const SMALL_MAX = 4 // billions of parameters

/**
 * A model whose name says it has at most 4 billion parameters: answers on study topics get unreliable.
 * shortcut: the size in the name only (unknown for most cloud models), until providers report it.
 */
export function looksSmall(model: string): boolean {
  const m = SIZE.exec(model.split('/').pop() ?? model)
  return m !== null && Number(m[1]) <= SMALL_MAX
}
