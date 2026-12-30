import { Notice } from './mcp'
import { descriptionCards } from './prd'
import type { Item, Week } from '../../shared/meegle'
import type { list } from './requirements'

// A fast second section doesn't warrant an additional owner check.
export async function previewBoard(
  listing: ReturnType<typeof list>,
  schedule: Promise<Week | undefined>,
  links: Map<string, string>,
  authorize: () => Promise<boolean>,
  publish: (items: Item[], week?: Week) => void
) {
  const first = await Promise.race([
    listing.then((page) => ({ page })),
    schedule.then((week) => ({ week }))
  ])
  let finished = false
  const done = () => {
    finished = true
  }
  void Promise.all([listing, schedule]).then(done, done)
  await new Promise((resolve) => setTimeout(resolve, 200))
  if (finished) {
    return
  }
  const week = 'week' in first ? first.week : undefined
  const items =
    'page' in first
      ? cards(first.page.items, links)
      : [
          ...new Map(
            week?.rows
              .filter((r) => !r.passed)
              .map((r) => [r.id, { id: r.id, title: r.title, status: r.stage }])
          ).values()
        ]
  if (items.length && (await authorize()) && !finished) {
    publish(items, week)
  }
}

export function cards(items: (Item & { description: string })[], links: Map<string, string>) {
  return items.map(({ description, ...item }) => {
    const prdKeys: string[] = []
    for (const card of descriptionCards(description).cards ?? []) {
      if (card.url) {
        links.set(card.key, card.url)
        prdKeys.push(card.key)
      }
    }
    return { ...item, prdKeys }
  })
}

export function scheduleFailure(e: unknown) {
  if (e instanceof Notice && ['login', 'access', 'changed'].includes(e.reason)) {
    throw e
  }
  return undefined
}
