import { blankIconSet, cleanupSVG, SVG } from '@iconify/tools'

export * from './vendors/icon-park-package'
export * from './vendors/icon-park-script'

export function toIconifyJSON(icons: Record<string, string>) {
  const set = blankIconSet('icon-park')
  for (const [name, value] of Object.entries(icons)) {
    const svg = new SVG(value)
    cleanupSVG(svg)
    set.fromSVG(name, svg)
  }
  return set.export()
}
