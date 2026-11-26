import { describe, expect, it } from 'vitest'
import { candidates, pinsOf, ranked, route, type Routable } from './router'

const model = (name: string, m: Partial<Routable> = {}): Routable => ({
  name,
  enabled: true,
  local: false,
  context: null,
  cost_in: null,
  cost_out: null,
  json: true,
  checked_at: null,
  check_error: null,
  ...m
})

const local = model('llama-local', { local: true, context: 8192 })
const cheapCloud = model('mini', { cost_in: 0.1, cost_out: 0.4, context: 128_000 })
const bigCloud = model('flagship', { cost_in: 5, cost_out: 25, context: 1_000_000, json: false })
const unknownCloud = model('mystery')

describe('route', () => {
  it('chat prefers cloud, then the highest price', () => {
    expect(route([local, cheapCloud, bigCloud, unknownCloud], 'chat')?.name).toBe('flagship')
    expect(route([local, unknownCloud, cheapCloud], 'chat')?.name).toBe('mini')
    expect(route([local], 'chat')?.name).toBe('llama-local')
  })

  it('plan and extract use the best model, JSON mode not required (a small local model lost details)', () => {
    for (const phase of ['plan', 'extract'] as const) {
      expect(route([local, unknownCloud, bigCloud, cheapCloud], phase)?.name).toBe('flagship')
      expect(route([local, cheapCloud], phase)?.name).toBe('mini')
      expect(route([local], phase)?.name).toBe('llama-local')
    }
  })

  it('puts small models last, even when they are the only ones checked', () => {
    const tiny = model('qwen2.5:0.5b', { local: true, checked_at: 1 })
    const big = model('glm-5.3', { local: true })
    expect(ranked([tiny, big], 'chat').map((m) => m.name)).toEqual(['glm-5.3', 'qwen2.5:0.5b'])
    expect(route([tiny], 'chat')?.name).toBe('qwen2.5:0.5b') // still used when nothing else is left
    expect(route([tiny, model('llama-3.2-3b', { cost_in: 1, cost_out: 1 }), local], 'chat')?.name).toBe('llama-local')
  })

  it('synthesize excludes contexts known to be too small, keeps unknown ones', () => {
    expect(route([local], 'synthesize')).toBeUndefined()
    expect(route([local, unknownCloud], 'synthesize')?.name).toBe('mystery')
  })

  it('ignores disabled models and breaks ties by registry order and context', () => {
    expect(route([{ ...bigCloud, enabled: false }, cheapCloud], 'chat')?.name).toBe('mini')
    expect(route([model('a'), model('b')], 'chat')?.name).toBe('a')
    expect(route([model('a', { context: 8000 }), model('b', { context: 200_000 })], 'chat')?.name).toBe('b')
    expect(route([], 'chat')).toBeUndefined()
  })

  it('skips models that failed their last check and puts working ones before unchecked ones', () => {
    const failed = { ...bigCloud, checked_at: 1, check_error: 'HTTP 503' }
    const working = { ...local, checked_at: 1 }
    expect(route([failed, cheapCloud], 'chat')?.name).toBe('mini')
    expect(ranked([bigCloud, cheapCloud, working, failed], 'chat').map((m) => m.name)).toEqual(['llama-local', 'flagship', 'mini'])
    expect(route([failed], 'chat')).toBeUndefined()
  })

  it('ranks a known free cloud model above one with unknown price', () => {
    const free = model('free', { cost_in: 0, cost_out: 0 })
    expect(route([unknownCloud, free], 'chat')?.name).toBe('free')
  })

  it('does not reorder the caller array', () => {
    const list = [local, bigCloud]
    route(list, 'chat')
    expect(list).toEqual([local, bigCloud])
  })

  it('without documents the chat rules are unchanged', () => {
    expect(ranked([bigCloud, cheapCloud, local], 'chat', false).map((m) => m.name)).toEqual(['flagship', 'mini', 'llama-local'])
    expect(route([bigCloud, local], 'chat', false)?.name).toBe('flagship')
  })

  it('with documents only usable local models are candidates, cloud never', () => {
    expect(ranked([bigCloud, cheapCloud, local], 'chat', true).map((m) => m.name)).toEqual(['llama-local'])
    expect(route([bigCloud, local], 'chat', true)?.name).toBe('llama-local')
    expect(route([bigCloud, local], 'chat')?.name).toBe('flagship')
  })

  it('with documents and no local model enabled the chat rules apply unchanged', () => {
    const disabledLocal = { ...local, enabled: false }
    expect(ranked([bigCloud, cheapCloud, disabledLocal], 'chat', true).map((m) => m.name)).toEqual(['flagship', 'mini'])
  })

  // A failure of the local server (a 5xx flags the model) must not send the documents to the cloud on the next message.
  it('with documents, a local model that failed its check is still tried, after working local ones, never the cloud', () => {
    const failedLocal = { ...local, checked_at: 1, check_error: 'HTTP 503' }
    expect(ranked([bigCloud, cheapCloud, failedLocal], 'chat', true).map((m) => m.name)).toEqual(['llama-local'])
    expect(route([failedLocal], 'chat', true)?.name).toBe('llama-local')
    const working = model('mistral-local', { local: true, checked_at: 2 })
    expect(ranked([failedLocal, bigCloud, working], 'chat', true).map((m) => m.name)).toEqual(['mistral-local', 'llama-local'])
    // Without documents a failed model stays out, as before.
    expect(ranked([bigCloud, failedLocal], 'chat').map((m) => m.name)).toEqual(['flagship'])
  })
})

describe('candidates', () => {
  const withId = (id: number, m: Routable) => ({ ...m, id })
  const [l, c, b] = [withId(1, local), withId(2, cheapCloud), withId(3, bigCloud)]
  const all = [l, c, b]

  it('the chat model wins, then the phase model from Settings, then the router', () => {
    expect(candidates(all, 'extract', 2, { extract: 1 })).toEqual([c])
    expect(candidates(all, 'extract', null, { extract: 1 })).toEqual([l])
    expect(candidates(all, 'extract', null, { plan: 1 }).map((m) => m.id)).toEqual([3, 2, 1])
  })

  it('ignores a pin to a model that is gone or disabled', () => {
    expect(candidates([c, b], 'chat', 9, { chat: 1 }).map((m) => m.id)).toEqual([3, 2])
  })

  it('keeps a chat with documents off a cloud phase model while a local one can answer', () => {
    expect(candidates(all, 'chat', null, { chat: 3 }, true)).toEqual([l])
    expect(candidates([c, b], 'chat', null, { chat: 3 }, true)).toEqual([b])
    expect(candidates(all, 'chat', 3, {}, true)).toEqual([b]) // a chat's own model is the user's choice for that chat
  })

  it('keeps a chat with documents off the cloud also when its local model failed its last check', () => {
    const failed = { ...l, checked_at: 1, check_error: 'HTTP 500' }
    expect(candidates([failed, c, b], 'chat', null, {}, true)).toEqual([failed])
    expect(candidates([failed, c, b], 'chat', null, { chat: 3 }, true)).toEqual([failed]) // a phase pin is not a choice for this chat
    expect(candidates([failed, c, b], 'chat', 3, {}, true)).toEqual([b]) // a cloud model chosen for the chat is
  })

  it('reads the pins from the settings, ignoring automatic and junk', () => {
    expect(pinsOf({ 'route.chat': '4', 'route.plan': '', 'route.extract': 'x', theme: 'dark' })).toEqual({ chat: 4 })
  })
})
