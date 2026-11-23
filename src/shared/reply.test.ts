import { describe, expect, it } from 'vitest'
import { looksSmall, stripThinking } from './reply'

describe('stripThinking', () => {
  it('drops reasoning blocks, closed or still streaming', () => {
    expect(stripThinking('<think>piano</think>\n\nRisposta')).toBe('Risposta')
    expect(stripThinking('<think>ancora in corso')).toBe('')
    expect(stripThinking('A <think>x</think>B')).toBe('A B')
    expect(stripThinking('Nessun ragionamento')).toBe('Nessun ragionamento')
  })
})

describe('looksSmall', () => {
  it('reads the size from the name', () => {
    for (const name of ['qwen2.5:0.5b', 'llama-3.2-3b-instruct', 'gemma3:1b', 'org/phi-4b', 'qwen3:4b']) expect(looksSmall(name), name).toBe(true)
    for (const name of ['gpt-oss-120b', 'llama-3.3-70b-instruct', 'qwen2.5:7b', 'gpt-4o', 'claude-sonnet-5-5', 'mock-model', 'qwen2.5-72b'])
      expect(looksSmall(name), name).toBe(false)
  })
})

describe('stripThinking: a literal tag in the answer (QA 2026-11-23)', () => {
  it('keeps the answer after an unclosed <think> that is not at the start', () => {
    const text = 'Il tag `<think>` racchiude il ragionamento. Poi la risposta continua qui.'
    expect(stripThinking(text)).toBe(text)
    expect(stripThinking('  <think>ragiona ancora')).toBe('')
  })
})
