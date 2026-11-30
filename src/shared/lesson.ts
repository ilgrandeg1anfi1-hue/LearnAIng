// Interactive lessons (ADR 019): the shape of a lesson as saved with its answer, and the adaptive level. Pure, shared by
// main (generation, validation, next level) and the renderer (drawing, score). The model's JSON is validated in
// src/main/learn.ts before it becomes one of these.
import type { AppProgress } from './miniapp'

export const levels = [1, 2, 3] as const
export type Level = (typeof levels)[number]
/** Steps the app draws itself from validated data. */
export const textKinds = ['explain', 'example'] as const
/** Steps that are a mini-app: model-written HTML/JS run in the sandboxed iframe. */
export const appKinds = ['simulation', 'diagram', 'practice'] as const
export type AppKind = (typeof appKinds)[number]
export type QuizChoice = { text: string; correct: boolean; feedback: string }

/** `text`: Markdown (formulas in LaTeX), drawn by Prose like any answer. */
export type Step =
  | { kind: (typeof textKinds)[number]; title: string; text: string }
  | { kind: 'chart'; title: string; text: string; chart: unknown }
  | { kind: 'quiz'; title: string; question: string; choices: QuizChoice[]; hint: string; solution: string }
  /** `brief`: what the model was asked to build; `html`: the mini-app it wrote. */
  | { kind: AppKind; title: string; text: string; brief: string; html: string }

export type Lesson = {
  title: string
  goal: string
  level: Level
  steps: Step[]
  /** Interactive steps whose mini-app could not be written: shown as their explanation only. */
  missing: number
}

export const isAppStep = (s: Step): s is Extract<Step, { kind: AppKind }> => (appKinds as readonly string[]).includes(s.kind)

/** The student's saved answer to a quiz step: the option picked, or -1 = solution shown without answering. */
export type QuizAnswer = { block: number; choice: number }

/** Every check of the lesson, in order: quiz answers (a shown solution counts as wrong), then the mini-apps' own exercises. */
export function outcomes(lesson: Lesson, answers: QuizAnswer[], progress: AppProgress[]): boolean[] {
  const quiz = lesson.steps.flatMap((s, i) => {
    if (s.kind !== 'quiz') return []
    const a = answers.find((x) => x.block === i)
    return a ? [a.choice >= 0 && s.choices[a.choice]?.correct === true] : []
  })
  // The counts may come from an imported file: whole numbers only, capped (the level only needs their ratio).
  const count = (n: number) => (Number.isInteger(n) && n > 0 ? Math.min(n, 1000) : 0)
  const apps = progress.flatMap((p) => [...Array<boolean>(count(p.right)).fill(true), ...Array<boolean>(count(p.wrong)).fill(false)])
  return [...quiz, ...apps]
}

/** Fewer checks than this say too little about the student: the level stays. */
const SAMPLE_MIN = 2

/**
 * The level of the next lesson: up after at least 80% right, down under 50%, else the same. A first lesson starts from
 * `start` (task.ts: 1 when the student asked for simple words, else 2).
 */
export function nextLevel(level: Level, checks: boolean[]): Level {
  if (checks.length < SAMPLE_MIN) return level
  const ratio = checks.filter(Boolean).length / checks.length
  if (ratio >= 0.8) return Math.min(3, level + 1) as Level
  if (ratio < 0.5) return Math.max(1, level - 1) as Level
  return level
}
