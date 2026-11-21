// Study courses (ADR 015): types and rules shared by main (store, prompts) and the renderer (course view).

/** new: not started; studying: its chat has begun; understood / review: set by an assessment or by the student. */
export const unitStatuses = ['new', 'studying', 'understood', 'review'] as const
export type UnitStatus = (typeof unitStatuses)[number]

/** A chapter (`parent_id` null) or a topic of a chapter. `gaps`: what the last assessment found missing, one per line. */
export type Unit = {
  id: number
  course_id: number
  parent_id: number | null
  position: number
  title: string
  summary: string
  status: UnitStatus
  gaps: string
  chat_id: number | null
  updated_at: number
}

/** Topics in study order: chapter by chapter, each in its position. Chapters themselves are containers. */
export function topicsInOrder<T extends Pick<Unit, 'id' | 'parent_id' | 'position'>>(units: T[]): T[] {
  const byPosition = (a: T, b: T) => a.position - b.position || a.id - b.id
  return units
    .filter((u) => u.parent_id === null)
    .sort(byPosition)
    .flatMap((chapter) => units.filter((u) => u.parent_id === chapter.id).sort(byPosition))
}

/** Where "Resume" goes: the first topic to review, else the one in progress, else the first not started. */
export function nextUnit<T extends Pick<Unit, 'id' | 'parent_id' | 'position' | 'status'>>(units: T[]): T | undefined {
  const topics = topicsInOrder(units)
  for (const status of ['review', 'studying', 'new'] as const) {
    const found = topics.find((u) => u.status === status)
    if (found) return found
  }
  return undefined
}
