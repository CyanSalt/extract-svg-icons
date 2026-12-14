import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import type { Program } from 'oxc-parser'
import { parse, Visitor } from 'oxc-parser'

function findStringLiteral(program: Program, callback: (value: string) => boolean) {
  let found: string | undefined
  new Visitor({
    Literal(node) {
      if (typeof node.value === 'string' && callback(node.value)) {
        found = node.value
      }
    },
  }).visit(program)
  return found
}

export async function fromIconParkSVGSymbolScript(script: string): Promise<Record<string, string>> {
  const { program } = await parse('icons.js', script, { sourceType: 'script' })
  const markup = findStringLiteral(program, value => value.startsWith('<svg'))
  if (!markup) return {}
  const document = new DOMParser().parseFromString(markup, 'image/svg+xml')
  const serializer = new XMLSerializer()
  return Object.fromEntries(Array.from(document.getElementsByTagName('symbol'), symbol => {
    const name = symbol.getAttribute('id')!
    const element = document.createElementNS(symbol.namespaceURI, 'svg')
    for (const attribute of Array.from(symbol.attributes)) {
      if (attribute.name !== 'id') {
        element.setAttributeNS(attribute.namespaceURI, attribute.name, attribute.value)
      }
    }
    for (const child of Array.from(symbol.childNodes)) {
      element.appendChild(child)
    }
    return [name, serializer.serializeToString(element)]
  }))
}
