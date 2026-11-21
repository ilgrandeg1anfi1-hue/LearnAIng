import { describe, expect, it } from 'vitest'
import { english, italian, stems } from './stem'

describe('italian', () => {
  it.each([
    ['abbandonata', 'abbandon'],
    ['abbandonate', 'abbandon'],
    ['abbandonati', 'abbandon'],
    ['abbandonato', 'abbandon'],
    ['abbandonava', 'abbandon'],
    ['abbandono', 'abband'],
    ['acquietarla', 'acquiet'], // attached pronoun after -ar becomes -e, then the verb ending goes
    ['considerarsi', 'consider'],
  ])('%s -> %s', (word, stem) => {
    expect(italian(word)).toBe(stem)
  })
})

describe('english', () => {
  it.each([
    ['consign', 'consign'],
    ['consigned', 'consign'],
    ['consigning', 'consign'],
    ['consignment', 'consign'],
    ['generously', 'generous'],
    ['knightly', 'knight'],
    ['skies', 'sky'],
    ['dying', 'die'],
    ['news', 'news'],
    ['running', 'run'],
  ])('%s -> %s', (word, stem) => {
    expect(english(word)).toBe(stem)
  })
})

describe('stems', () => {
  it('links -zione and -tto derivations through a shared stem', () => {
    expect(stems('eruzione')).toContain('erutt')
    expect(stems('eruttato')).toContain('erutt')
    expect(stems('protezione')).toContain('protett')
  })

  it('returns the word itself when nothing survives the length filter', () => {
    expect(stems('a1')).toEqual(['a1'])
    expect(stems('il')).toEqual(['il'])
  })
})
