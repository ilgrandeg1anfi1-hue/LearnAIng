import type { Page } from '@playwright/test'

/**
 * Visible text whose contrast with what is drawn behind it is under WCAG AA (4.5:1, 3:1 for large text).
 * The background is composed from the element's ancestors (semi-transparent layers blended in order); disabled controls,
 * placeholders and screen-reader-only text are exempt.
 */
export function lowContrast(win: Page) {
  return win.evaluate(() => {
    for (const a of document.getAnimations()) a.finish()
    type RGBA = [number, number, number, number]
    const rgba = (c: string): RGBA => {
      const n = c.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]
      return [n[0], n[1], n[2], n[3] ?? 1]
    }
    const over = (top: RGBA, below: RGBA): RGBA => [0, 1, 2].map((i) => top[i] * top[3] + below[i] * (1 - top[3])).concat(1) as RGBA
    const luminance = (c: RGBA) => {
      const [r, g, b] = c.slice(0, 3).map((v) => {
        const s = v / 255
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const background = (el: Element): RGBA => {
      const chain: Element[] = []
      for (let e: Element | null = el; e; e = e.parentElement) chain.unshift(e)
      return chain.reduce<RGBA>((below, e) => over(rgba(getComputedStyle(e).backgroundColor), below), [255, 255, 255, 1])
    }
    const failures: string[] = []
    const seen = new Set<Element>()
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement
      if (!el || seen.has(el) || !n.textContent?.trim()) continue
      seen.add(el)
      if (el.closest(':disabled, .sr-only, option, [aria-hidden="true"]') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
      const style = getComputedStyle(el)
      const bg = background(el)
      const fg = over(rgba(style.color), bg)
      const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a)
      const ratio = (hi + 0.05) / (lo + 0.05)
      const size = parseFloat(style.fontSize)
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700)
      if (ratio < (large ? 3 : 4.5)) failures.push(`${ratio.toFixed(2)} ${el.tagName.toLowerCase()}.${el.className} "${n.textContent.trim().slice(0, 40)}"`)
    }
    return failures
  })
}
