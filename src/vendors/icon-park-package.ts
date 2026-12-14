import { readFile } from 'node:fs/promises'
import type { Node as XMLNode } from '@xmldom/xmldom'
import { DOMImplementation, DOMParser, NAMESPACE, XMLSerializer } from '@xmldom/xmldom'
import hyphenateStyleName from 'hyphenate-style-name'
import { isObject, keyBy, mapKeys, mapValues, omitBy } from 'lodash-es'
import type { Argument, CallExpression, Expression, Node, ObjectProperty, Program, StringLiteral } from 'oxc-parser'
import { parse, Visitor } from 'oxc-parser'
import { ResolverFactory } from 'oxc-resolver'
import { find, svg } from 'property-information'

function isStringLiteral(node: Node | null): node is StringLiteral {
  return node?.type === 'Literal' && typeof node.value === 'string'
}

function isIdentifier(node: Node | null, name?: string | string[]): node is Extract<Node, { type: 'Identifier' }> {
  if (node?.type !== 'Identifier') return false
  if (typeof name === 'string') return name === node.name
  if (Array.isArray(name)) return name.includes(node.name)
  return true
}

async function parseEntry(root: string) {
  const resolver = new ResolverFactory({
    mainFields: ['module', 'main'],
  })
  const { path, error } = await resolver.async(root, '.')
  if (!path) {
    throw new Error(error ?? `Cannot resolve IconPark package entry at ${root}`)
  }
  const source = await readFile(path, 'utf8')
  // Keep Vue 3's parenthesized comma expressions as SequenceExpression nodes
  const { program } = await parse('icons.js', source, { preserveParens: false })
  return program
}

function toValue(node: Node | null): unknown {
  if (!node) return undefined
  if (node.type === 'Literal') return node.value
  if (node.type === 'ObjectExpression') {
    return mapValues(
      keyBy(node.properties as ObjectProperty[], ({ key }) => {
        return key.type === 'Identifier' ? key.name : (key as StringLiteral).value
      }),
      ({ value }) => toValue(value),
    )
  }
  return undefined
}

function toAttrs(props: unknown): Record<string, unknown> {
  if (!isObject(props)) return {}
  return mapValues(
    omitBy(props, (value, name) => name === 'ref' || name === 'key' || name.startsWith('data-follow-')),
    (value, name) => {
      if (name === 'style' && isObject(value)) {
        return Object.entries(value).map(([key, item]) => `${hyphenateStyleName(key)}:${item}`).join(';')
      }
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      return value ?? props[`data-follow-${name}`]
    },
  ) as Record<string, unknown>
}

function createElementFactory() {
  const document = new DOMImplementation().createDocument(NAMESPACE.SVG, '')
  const parser = new DOMParser()
  const serializer = new XMLSerializer()

  function h(tag: string, attrs: Record<string, unknown>, children: XMLNode[]): XMLNode {
    const element = document.createElementNS(NAMESPACE.SVG, tag)
    for (const [name, value] of Object.entries(attrs)) {
      if (value !== undefined) {
        // eslint-disable-next-line @typescript-eslint/no-base-to-string
        element.setAttribute(name, String(value))
      }
    }
    for (const child of children) {
      element.appendChild(child)
    }
    return element
  }

  function parseFragment(markup: string) {
    const { documentElement } = parser.parseFromString(`<svg xmlns="${NAMESPACE.SVG}">${markup}</svg>`, 'image/svg+xml')
    const fragment = document.createDocumentFragment()
    for (const child of Array.from(documentElement!.childNodes)) {
      fragment.appendChild(document.importNode(child, true))
    }
    return fragment
  }

  function serialize(node: XMLNode) {
    return serializer.serializeToString(node)
  }

  return { h, parseFragment, serialize }
}

function getVariables(program: Program) {
  const bindings = new Map<string, Expression>()
  for (const statement of program.body) {
    if (statement.type !== 'VariableDeclaration') continue
    for (const { id, init } of statement.declarations) {
      if (id.type === 'Identifier' && init) {
        bindings.set(id.name, init)
      }
    }
  }
  return bindings
}

function resolveNode(
  bindings: Map<string, Expression>,
  node: Node | null | undefined,
): Node | null {
  if (!node) return null
  switch (node.type) {
    case 'Identifier':
      return resolveNode(bindings, bindings.get(node.name))
    case 'SequenceExpression':
      return resolveNode(bindings, node.expressions.at(-1))
    default:
      return node
  }
}

type RenderFunctionCallExpression = CallExpression & {
  arguments: [StringLiteral, ...Argument[]],
}

function isRenderFunctionCallExpression(node: Node): node is RenderFunctionCallExpression {
  return node.type === 'CallExpression' && isStringLiteral(node.arguments[0])
}

function getRenderFunctionCalls(
  bindings: Map<string, Expression>,
  node: Node | null | undefined,
): RenderFunctionCallExpression[] {
  const resolved = resolveNode(bindings, node)
  if (!resolved) return []
  if (resolved.type === 'ArrayExpression') {
    return resolved.elements.flatMap(element => getRenderFunctionCalls(bindings, element))
  }
  return isRenderFunctionCallExpression(resolved) ? [resolved] : []
}

function getIcons(
  program: Program,
  render: (node: RenderFunctionCallExpression) => string | undefined,
) {
  const icons: Record<string, string> = {}
  let currentName: string | undefined
  new Visitor({
    ArrayExpression(node) {
      if (node.elements.some(element => isStringLiteral(element) && element.value === 'i-icon')) {
        const name = node.elements.find((element): element is StringLiteral => isStringLiteral(element) && element.value.startsWith('i-icon-'))
        if (name) {
          currentName = name.value.slice('i-icon-'.length)
        }
      }
    },
    CallExpression(node) {
      // IconPark emits the root SVG after its icon name
      if (isStringLiteral(node.arguments[0]) && node.arguments[0].value === 'svg') {
        const rendered = render(node as RenderFunctionCallExpression)
        if (rendered !== undefined) {
          if (currentName !== undefined) {
            icons[currentName] = rendered
            currentName = undefined
          }
        }
      }
    },
  }).visit(program)
  return icons
}

export async function fromIconParkReactPackage(root: string): Promise<Record<string, string>> {
  const program = await parseEntry(root)
  const bindings = getVariables(program)
  const { h, serialize } = createElementFactory()

  function render(node: CallExpression): XMLNode {
    const tag = (node.arguments[0] as StringLiteral).value
    const props = toValue(resolveNode(bindings, node.arguments.at(1)))
    const attrs = mapKeys(
      omitBy(toAttrs(props), value => value === undefined),
      (value, name) => find(svg, name).attribute,
    )
    const children = node.arguments.slice(2)
      .flatMap(child => getRenderFunctionCalls(bindings, child))
      .map(child => render(child))
    return h(tag, attrs, children)
  }

  return getIcons(program, node => {
    if (node.callee.type === 'MemberExpression' && isIdentifier(node.callee.property, 'createElement')) {
      return serialize(render(node))
    }
  })
}

export async function fromIconParkVuePackage(root: string): Promise<Record<string, string>> {
  const program = await parseEntry(root)
  const bindings = getVariables(program)
  const { h, parseFragment, serialize } = createElementFactory()

  function render(node: CallExpression): XMLNode {
    if (isIdentifier(node.callee, 'createStaticVNode')) {
      return parseFragment((node.arguments[0] as StringLiteral).value)
    }
    const tag = (node.arguments[0] as StringLiteral).value
    const attrs = toAttrs(toValue(resolveNode(bindings, node.arguments.at(1))))
    const children = getRenderFunctionCalls(bindings, node.arguments.at(2))
      .map(child => render(child))
    return h(tag, attrs, children)
  }

  return getIcons(program, node => {
    if (isIdentifier(node.callee, ['createElementBlock', 'createElementVNode'])) {
      return serialize(render(node))
    }
  })
}

export async function fromIconParkVue2Package(root: string): Promise<Record<string, string>> {
  const program = await parseEntry(root)
  const bindings = getVariables(program)
  const { h, serialize } = createElementFactory()

  function render(node: CallExpression): XMLNode {
    const tag = (node.arguments[0] as StringLiteral).value
    const propsOrChildren = node.arguments.at(1)
    if (propsOrChildren?.type === 'ArrayExpression') {
      const children = getRenderFunctionCalls(bindings, propsOrChildren)
        .map(child => render(child))
      return h(tag, {}, children)
    } else {
      const { staticStyle, attrs: attributes } = (
        toValue(resolveNode(bindings, propsOrChildren)) ?? {}
      ) as { staticStyle?: unknown, attrs?: Record<string, unknown> }
      const attrs = toAttrs({ style: staticStyle, ...attributes })
      const children = getRenderFunctionCalls(bindings, node.arguments.at(2))
        .map(child => render(child))
      return h(tag, attrs, children)
    }
  }

  return getIcons(program, node => {
    if (isIdentifier(node.callee, '_c')) {
      return serialize(render(node))
    }
  })
}
