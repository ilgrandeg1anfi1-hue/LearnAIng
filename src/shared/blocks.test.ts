import { describe, expect, it } from 'vitest'
import { breakJumps, compile, sample, segments, tickFormat, ticks, toChart, toExercise, yRange } from './blocks'

const fence = (kind: string, body: string) => `\`\`\`${kind}\n${body}\n\`\`\``
const fn = '{"type":"function","title":"Parabola","x":"x","y":"y","domain":[-3,3],"functions":[{"expr":"a*x^2 - 1","label":"f"}],"params":[{"name":"a","min":0,"max":2,"value":1}]}'
const exercise = String.raw`Quanto vale $\frac{1}{2} + \frac{1}{4}$?
- [ ] $\frac{2}{6}$
- [x] $\frac{3}{4}$
- [ ] $1$
? Porta le frazioni allo stesso denominatore.
> $\frac{2}{4} + \frac{1}{4} = \frac{3}{4}$`

describe('segments: Markdown and rich blocks in order', () => {
  it('splits text, charts and exercises; exercises are numbered in the answer', () => {
    const parts = segments(`## Titolo\n\nTesto.\n\n${fence('chart', fn)}\n\nAncora.\n\n${fence('exercise', exercise)}\n\n${fence('exercise', 'Calcola 2+2.\n> 4')}`)
    expect(parts.map((p) => p.kind)).toEqual(['markdown', 'chart', 'markdown', 'exercise', 'exercise'])
    expect(parts.filter((p) => p.kind === 'exercise').map((p) => p.kind === 'exercise' && p.index)).toEqual([0, 1])
  })

  it('a plain answer is one Markdown part, unchanged', () => {
    const text = '# A\n\n```js\nconst x = 1\n```\n\n$$x^2$$'
    expect(segments(text)).toEqual([{ kind: 'markdown', text }])
  })

  it('a malformed block stays a code block, as written', () => {
    const bad = fence('chart', '{"type":"pie","values":[1,2]}')
    expect(segments(`Prima\n\n${bad}`)).toEqual([{ kind: 'markdown', text: `Prima\n\n${bad}` }])
    expect(segments(fence('exercise', '- [x] a\n- [x] b'))[0].kind).toBe('markdown')
  })

  it('a chart written inside another code block stays code', () => {
    const text = `~~~markdown\n${fence('chart', fn)}\n~~~`
    expect(segments(text)).toEqual([{ kind: 'markdown', text }])
  })

  it('a block still streaming is a placeholder; cut off for good, it is code', () => {
    const partial = 'Ecco:\n\n```exercise\nDomanda?\n- [x] giusta'
    expect(segments(partial, true)).toEqual([
      { kind: 'markdown', text: 'Ecco:\n' },
      { kind: 'pending', block: 'exercise' }
    ])
    expect(segments(partial)).toEqual([{ kind: 'markdown', text: partial }])
  })
})

describe('toChart: validated chart specs', () => {
  it('reads a function chart with a slider', () => {
    const chart = toChart(fn)
    expect(chart).toMatchObject({ type: 'function', title: 'Parabola', domain: [-3, 3], params: [{ name: 'a', min: 0, max: 2, value: 1 }] })
    if (chart?.type !== 'function') throw new Error('not a function chart')
    expect(chart.functions[0].f({ x: 2, a: 1 })).toBe(3)
  })

  it('reads line, scatter and bar data; forgives a trailing comma', () => {
    expect(toChart('{"type":"line","series":[{"label":"Italia","points":[[2000,57],[2010,59],]}]}')).toMatchObject({ type: 'line', series: [{ label: 'Italia' }] })
    expect(toChart('{"type":"scatter","series":[{"points":[[1,2]]}]}')).toMatchObject({ type: 'scatter' })
    expect(toChart('{"type":"bar","labels":["A","B"],"series":[{"label":"2024","values":[3,5]}]}')).toMatchObject({ type: 'bar', labels: ['A', 'B'] })
  })

  it.each([
    ['not JSON', 'grafico di x^2'],
    ['unknown type', '{"type":"pie"}'],
    ['unknown name in an expression', '{"type":"function","functions":[{"expr":"x + y"}]}'],
    ['code in an expression', '{"type":"function","functions":[{"expr":"alert(1)"}]}'],
    ['bad domain', '{"type":"function","domain":[5,1],"functions":[{"expr":"x"}]}'],
    ['a parameter named like a function', '{"type":"function","functions":[{"expr":"sin(x)"}],"params":[{"name":"sin","min":0,"max":1}]}'],
    ['a point that is not a number', '{"type":"line","series":[{"points":[[1,"2"]]}]}'],
    ['bars and labels of different lengths', '{"type":"bar","labels":["A","B"],"series":[{"values":[1]}]}'],
    ['no series', '{"type":"line","series":[]}']
  ])('rejects %s', (_, body) => {
    expect(toChart(body)).toBeUndefined()
  })

  it('keeps at most four series', () => {
    const series = Array.from({ length: 6 }, (_, i) => ({ label: `s${i}`, points: [[i, i]] }))
    const chart = toChart(JSON.stringify({ type: 'line', series }))
    expect(chart?.type === 'line' && chart.series.length).toBe(4)
  })
})

describe('toExercise: the exercise line format', () => {
  it('reads question, options, hint and solution with formulas', () => {
    expect(toExercise(exercise)).toEqual({
      question: String.raw`Quanto vale $\frac{1}{2} + \frac{1}{4}$?`,
      choices: [
        { text: String.raw`$\frac{2}{6}$`, correct: false, feedback: '' },
        { text: String.raw`$\frac{3}{4}$`, correct: true, feedback: '' },
        { text: '$1$', correct: false, feedback: '' }
      ],
      hint: 'Porta le frazioni allo stesso denominatore.',
      solution: String.raw`$\frac{2}{4} + \frac{1}{4} = \frac{3}{4}$`
    })
  })

  it('keeps the "! why" lines of each option, for the feedback after a wrong answer', () => {
    const e = toExercise('Q?\n- [ ] 2/6\n! Hai sommato numeratori e denominatori.\n! Serve lo stesso denominatore.\n- [x] 3/4\n> 3/4')
    expect(e?.choices.map((c) => c.feedback)).toEqual(['Hai sommato numeratori e denominatori. Serve lo stesso denominatore.', ''])
    // Before any option it is part of the question, as before.
    expect(toExercise('! Attenzione\nQ?\n> a')?.question).toBe('! Attenzione\nQ?')
  })

  it('an open question needs a solution; its later lines belong to it', () => {
    expect(toExercise('Deriva $x^2$.\n> $2x$\nperché la potenza scende.')).toMatchObject({ choices: [], solution: '$2x$\nperché la potenza scende.' })
    expect(toExercise('Deriva $x^2$.')).toBeUndefined()
  })

  it('rejects options with no right answer, two right answers, or one option only', () => {
    expect(toExercise('Q?\n- [ ] a\n- [ ] b')).toBeUndefined()
    expect(toExercise('Q?\n- [x] a\n- [x] b')).toBeUndefined()
    expect(toExercise('Q?\n- [x] a')).toBeUndefined()
    expect(toExercise('- [x] a\n- [ ] b')).toBeUndefined() // no question
  })
})

describe('compile: expressions without eval', () => {
  it.each([
    ['2x + 1', { x: 3 }, 7],
    ['x^2', { x: -3 }, 9],
    ['-x^2', { x: 3 }, -9],
    ['2^-1', {}, 0.5],
    ['2^3^2', {}, 512],
    ['3(x+1)', { x: 1 }, 6],
    ['(x+1)(x-1)', { x: 3 }, 8],
    ['x(x+1)', { x: 2 }, 6],
    ['sin(pi/2)', {}, 1],
    ['2 sin(x)', { x: Math.PI / 2 }, 2],
    ['ln(e)', {}, 1],
    ['log(1000)', {}, 3],
    ['sqrt(abs(x))', { x: -16 }, 4],
    ['a*x**2', { x: 2, a: 0.5 }, 2],
    ['1.5e2 / x', { x: 3 }, 50],
    ['π·x − 1', { x: 1 }, Math.PI - 1]
  ])('%s', (expr, vars, value) => {
    expect(compile(expr, ['x', 'a'])?.({ x: 0, a: 1, ...vars })).toBeCloseTo(value, 10)
  })

  it.each(['', 'x +', '(x', 'x)', 'sin', 'y', 'foo(x)', 'x; alert(1)', 'constructor', '__proto__', 'x'.repeat(201)])('rejects %j', (expr) => {
    expect(compile(expr, ['x'])).toBeUndefined()
  })
})

describe('chart geometry', () => {
  it('samples a function, breaking where it is undefined or jumps', () => {
    const f = compile('1/x', ['x'])!
    const runs = sample(f, [-1, 1], {}, 4) // x = -1, -0.5, 0, 0.5, 1: 1/0 is Infinity
    expect(runs).toEqual([
      [[-1, -1], [-0.5, -2]],
      [[0.5, 2], [1, 1]]
    ])
    const tan = sample(compile('tan(x)', ['x'])!, [0, 3], {}, 300)
    const range = yRange(tan.flat().map((p) => p[1]))
    expect(range[1]).toBeLessThan(100) // the spike near pi/2 does not flatten the curve
    expect(breakJumps(tan, range).length).toBeGreaterThan(tan.length) // and the curve is not drawn across it
  })

  it('round ticks and their labels', () => {
    expect(ticks(0, 10)).toEqual({ values: [0, 2, 4, 6, 8, 10], step: 2 })
    expect(ticks(-0.3, 0.3).values).toEqual([-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3])
    const { values, step } = ticks(0, 50_000)
    expect(values.map(tickFormat(values, step, 'en'))).toEqual(['0', '10K', '20K', '30K', '40K', '50K'])
    expect([0.5, 1.5].map(tickFormat([0.5, 1.5], 0.5, 'it'))).toEqual(['0,5', '1,5'])
  })
})

describe('QA 2026-11-23 regressions', () => {
  it('ticks end at magnitudes where adding the step does not change the value', () => {
    for (const [min, max] of [[1e16, 1e16 + 4], [1e17, 1e17 + 16], [-1e17 - 16, -1e17]]) {
      const { values } = ticks(min, max)
      expect(values.length).toBeGreaterThan(0)
      expect(values.length).toBeLessThanOrEqual(24)
    }
    expect(ticks(0, 10).values).toEqual([0, 2, 4, 6, 8, 10])
  })

  it('a flat line at a large value still gets a y range with a span', () => {
    const [lo, hi] = yRange([1e16, 1e16, 1e16])
    expect(hi - lo).toBeGreaterThan(0)
    expect(yRange([5, 5])).toEqual([4, 6])
  })

  it('an expression longer than the limit is refused, not cut and drawn as another function', () => {
    const long = '1' + '+100'.repeat(50) // 201 characters
    expect(toChart(JSON.stringify({ type: 'function', functions: [{ expr: long }] }))).toBeUndefined()
    expect(toChart(JSON.stringify({ type: 'function', functions: [{ expr: long.slice(0, 197) }] }))).toBeDefined()
  })

  it('malformed numbers are refused', () => {
    expect(compile('1.2.3', ['x'])).toBeUndefined()
    expect(compile('1.5 * x', ['x'])?.({ x: 2 })).toBe(3)
    expect(compile('.5 + 1e-3', ['x'])?.({ x: 0 })).toBeCloseTo(0.501)
  })

  it('a quote line in the question of a multiple-choice exercise stays in the question', () => {
    const e = toExercise('Leggi il brano:\n> Ogni cosa a suo tempo\nQuale tema è centrale?\n- [ ] Il tempo\n- [x] La pazienza\n> Perché il brano invita ad aspettare.')!
    expect(e.choices.map((c) => c.text)).toEqual(['Il tempo', 'La pazienza'])
    expect(e.question).toContain('Ogni cosa a suo tempo')
    expect(e.solution).toBe('Perché il brano invita ad aspettare.')
  })

  it('blocks with CRLF line ends are recognised, and a huge code block does not overflow', () => {
    const crlf = '```exercise\r\nQuanto fa 2+2?\r\n- [ ] 3\r\n- [x] 4\r\n```\r\nFine'
    expect(segments(crlf).map((s) => s.kind)).toEqual(['exercise', 'markdown'])
    const huge = `\`\`\`text\n${'riga\n'.repeat(200_000)}\`\`\``
    expect(segments(huge)).toHaveLength(1)
  })
})
