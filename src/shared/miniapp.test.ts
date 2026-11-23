import { describe, expect, it } from 'vitest'
import { HEIGHT_MAX, HEIGHT_MIN, STATE_MAX, toAppMessage } from './miniapp'

describe('toAppMessage: the fixed postMessage schema of mini-apps', () => {
  it('accepts exactly the four shapes', () => {
    expect(toAppMessage({ v: 1, type: 'ready' })).toEqual({ v: 1, type: 'ready' })
    expect(toAppMessage({ v: 1, type: 'resize', height: 300.4 })).toEqual({ v: 1, type: 'resize', height: 300 })
    expect(toAppMessage({ v: 1, type: 'result', correct: false })).toEqual({ v: 1, type: 'result', correct: false })
    expect(toAppMessage({ type: 'state', state: '{"x":1}', v: 1 })).toEqual({ v: 1, type: 'state', state: '{"x":1}' })
  })

  it('clamps the height', () => {
    expect(toAppMessage({ v: 1, type: 'resize', height: 1e9 })).toMatchObject({ height: HEIGHT_MAX })
    expect(toAppMessage({ v: 1, type: 'resize', height: -5 })).toMatchObject({ height: HEIGHT_MIN })
  })

  it.each([
    ['null', null],
    ['a string', 'ready'],
    ['an array', [1, 'ready']],
    ['another version', { v: 2, type: 'ready' }],
    ['an unknown type', { v: 1, type: 'init', state: null, level: 1, lang: 'it' }],
    ['a type from the prototype', { v: 1, type: 'constructor' }],
    ['an extra key', { v: 1, type: 'ready', html: '<b>' }],
    ['a missing key', { v: 1, type: 'result' }],
    ['a wrong type of value', { v: 1, type: 'result', correct: 'yes' }],
    ['a height that is not a number', { v: 1, type: 'resize', height: '300' }],
    ['an infinite height', { v: 1, type: 'resize', height: Infinity }],
    ['NaN', { v: 1, type: 'resize', height: NaN }],
    ['a state that is not JSON', { v: 1, type: 'state', state: '{x' }],
    ['a state too big', { v: 1, type: 'state', state: JSON.stringify('a'.repeat(STATE_MAX)) }],
    ['a state that is an object, not text', { v: 1, type: 'state', state: { x: 1 } }],
    ['an object with another prototype', Object.assign(Object.create({ polluted: true }), { v: 1, type: 'ready' })],
    ['a class instance', new (class { v = 1; type = 'ready' })()]
  ])('drops %s', (_name, data) => {
    expect(toAppMessage(data)).toBeNull()
  })

  it('is not fooled by __proto__ keys from JSON', () => {
    expect(toAppMessage(JSON.parse('{"v":1,"type":"ready","__proto__":{"x":1}}'))).toBeNull()
  })
})
