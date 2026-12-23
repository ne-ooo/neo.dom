/**
 * @lpm.dev/neo.dom - HTML Serializer
 *
 * Stack-safe serialization for the supported DOM subset.
 */

import type { Node as INode, Element as IElement } from '../types.js'
import {
  type CanonicalElementSerializationState,
  ElementMetadataField,
  getCanonicalElementMetadataField,
  getTemplateContent,
  populateCanonicalElementSerializationState,
} from '../dom/element-state.js'
import {
  type CanonicalTraversalReader,
  getCanonicalChildNodesArray,
  getCanonicalNodeType,
  getCanonicalTraversalReader,
} from '../dom/node-state.js'
import { HTML_NAMESPACE, NodeType, VOID_ELEMENTS } from './constants.js'

const RAW_TEXT_ELEMENTS = new Set([
  'script',
  'style',
  'xmp',
  'iframe',
  'noembed',
  'noframes',
  'plaintext',
])

type SerializationStackItem = INode | string

/** Serialize one node without using the JavaScript call stack for descendants. */
export function serializeNode(node: INode): string {
  const reader = getCanonicalTraversalReader(node)
  if (!reader) {
    throw new TypeError('Cannot serialize a non-canonical neo.dom node')
  }
  return serializeStack([node], reader)
}

/** Serialize an element and its descendants. */
export function serializeElement(element: IElement): string {
  return serializeNode(element)
}

/** Serialize the direct children of a node. */
export function serializeChildren(node: INode): string {
  const reader = getCanonicalTraversalReader(node)
  if (!reader) return ''
  const nodeType = reader.nodeType(node)
  const childContainer = nodeType === NodeType.ELEMENT_NODE &&
    getCanonicalElementMetadataField(
      node as IElement,
      ElementMetadataField.LOCAL_NAME
    ) === 'template'
    ? getTemplateContent(node as IElement) ?? node
    : node
  const children = getCanonicalChildNodesArray<INode>(childContainer)
  if (!children || children.length === 0) return ''

  const stack: SerializationStackItem[] = []
  for (let index = children.length - 1; index >= 0; index--) {
    stack.push(children[index]!)
  }
  return serializeStack(stack, reader)
}

function serializeStack(
  stack: SerializationStackItem[],
  reader: CanonicalTraversalReader
): string {
  let output = ''
  const elementState: CanonicalElementSerializationState = {
    tagName: '',
    localName: '',
    namespaceURI: '',
    attrMap: null,
    attributes: null,
  }

  while (stack.length > 0) {
    const item = stack.pop()!

    if (typeof item === 'string') {
      output += item
      continue
    }

    const nodeType = getCanonicalNodeType(item)
    if (nodeType === undefined) {
      throw new TypeError('Cannot serialize a non-canonical neo.dom node')
    }

    if (nodeType === NodeType.ELEMENT_NODE) {
      const element = item as IElement
      if (!populateCanonicalElementSerializationState(element, elementState)) {
        throw new TypeError('Cannot serialize an element without canonical neo.dom metadata')
      }
      const { namespaceURI, localName, attrMap, attributes } = elementState
      const tagName = namespaceURI === HTML_NAMESPACE
        ? localName
        : localName || elementState.tagName

      const hasAttrs = (attrMap !== null && attrMap.size > 0) || attributes !== null
      if (!hasAttrs) {
        if (namespaceURI === HTML_NAMESPACE && VOID_ELEMENTS.has(tagName)) {
          output += `<${tagName}>`
          continue
        }
        const childContainer = namespaceURI === HTML_NAMESPACE && tagName === 'template'
          ? getTemplateContent(element) ?? item
          : item
        const children = getCanonicalChildNodesArray<INode>(childContainer)
        if (!children || children.length === 0) {
          output += `<${tagName}></${tagName}>`
          continue
        }
        output += `<${tagName}>`
        stack.push(`</${tagName}>`)
        for (let index = children.length - 1; index >= 0; index--) {
          stack.push(children[index]!)
        }
        continue
      }

      output += `<${tagName}`
      if (attrMap) {
        for (const [name, value] of attrMap) {
          output += ` ${name}="${escapeAttr(value)}"`
        }
      } else if (attributes) {
        for (const attribute of attributes) {
          output += ` ${attribute.name}="${escapeAttr(attribute.value)}"`
        }
      }
      output += '>'

      if (namespaceURI === HTML_NAMESPACE && VOID_ELEMENTS.has(tagName)) {
        continue
      }

      const childContainer = namespaceURI === HTML_NAMESPACE && tagName === 'template'
        ? getTemplateContent(element) ?? item
        : item
      const children = getCanonicalChildNodesArray<INode>(childContainer)
      if (!children || children.length === 0) {
        output += `</${tagName}>`
        continue
      }

      stack.push(`</${tagName}>`)
      for (let index = children.length - 1; index >= 0; index--) {
        stack.push(children[index]!)
      }
      continue
    }

    if (nodeType === NodeType.TEXT_NODE) {
      const value = item.nodeValue ?? ''
      output += isRawTextNode(item, reader) ? value : escapeHTML(value)
      continue
    }

    if (nodeType === NodeType.COMMENT_NODE) {
      output += serializeComment(item)
      continue
    }

    if (nodeType === NodeType.DOCUMENT_TYPE_NODE) {
      output += serializeDocumentType(item)
      continue
    }

    if (
      nodeType === NodeType.DOCUMENT_NODE ||
      nodeType === NodeType.DOCUMENT_FRAGMENT_NODE
    ) {
      const children = getCanonicalChildNodesArray<INode>(item)
      if (children) {
        for (let index = children.length - 1; index >= 0; index--) {
          stack.push(children[index]!)
        }
      }
    }
  }

  return output
}

function serializeDocumentType(node: INode): string {
  const documentType = node as INode & {
    name: string
    publicId: string
    systemId: string
  }

  validateDocumentTypeName(documentType.name)

  if (documentType.publicId) {
    const publicId = quoteDocumentTypeIdentifier(documentType.publicId, 'publicId')
    const systemId = documentType.systemId
      ? ` ${quoteDocumentTypeIdentifier(documentType.systemId, 'systemId')}`
      : ''
    return `<!DOCTYPE ${documentType.name} PUBLIC ${publicId}${systemId}>`
  }
  if (documentType.systemId) {
    const systemId = quoteDocumentTypeIdentifier(documentType.systemId, 'systemId')
    return `<!DOCTYPE ${documentType.name} SYSTEM ${systemId}>`
  }
  return `<!DOCTYPE ${documentType.name}>`
}

function serializeComment(node: INode): string {
  const value = node.nodeValue ?? ''
  if (/^(?:>|->)|--!?>/.test(value)) {
    throw new TypeError('Cannot serialize comment data that contains a closing delimiter')
  }
  return `<!--${value}-->`
}

function quoteDocumentTypeIdentifier(value: string, name: string): string {
  if (/[>\0]/.test(value) || (value.includes('"') && value.includes("'"))) {
    throw new TypeError(`Cannot serialize DocumentType ${name} with a markup delimiter`)
  }
  return value.includes('"') ? `'${value}'` : `"${value}"`
}

function validateDocumentTypeName(value: string): void {
  if (/[\t\n\f\r >\0]/.test(value)) {
    throw new TypeError('Cannot serialize a DocumentType name with a markup delimiter')
  }
}

function isRawTextNode(node: INode, reader: CanonicalTraversalReader): boolean {
  const parent = reader.parentNode<INode>(node)
  if (!parent || reader.nodeType(parent) !== NodeType.ELEMENT_NODE) return false

  const element = parent as IElement
  const namespaceURI = requireCanonicalElementMetadataField(
    element,
    ElementMetadataField.NAMESPACE_URI
  )
  const localName = requireCanonicalElementMetadataField(
    element,
    ElementMetadataField.LOCAL_NAME
  )
  return namespaceURI === HTML_NAMESPACE && RAW_TEXT_ELEMENTS.has(localName)
}

function requireCanonicalElementMetadataField(element: IElement, field: number): string {
  const value = getCanonicalElementMetadataField(element, field)
  if (value === undefined) {
    throw new TypeError('Cannot serialize an element without canonical neo.dom metadata')
  }
  return value
}

const stringValueOf = String.prototype.valueOf

function unwrapBoxedString(value: unknown): string {
  stringValueOf.call(value)
  return `${value}`
}

/** Escape HTML special characters in text content. */
export function escapeHTML(text: string): string {
  if (typeof text !== 'string') {
    text = unwrapBoxedString(text)
  }

  const length = text.length
  let last = 0
  let out = ''

  for (let index = 0; index < length; index++) {
    const code = text.charCodeAt(index)
    let replacement: string
    if (code === 38) {
      replacement = '&amp;'
    } else if (code === 60) {
      replacement = '&lt;'
    } else if (code === 62) {
      replacement = '&gt;'
    } else if (code === 160) {
      replacement = '&nbsp;'
    } else {
      continue
    }

    if (last !== index) out += text.slice(last, index)
    out += replacement
    last = index + 1
  }

  if (last === 0) return text
  return last < length ? out + text.slice(last) : out
}

/** Escape an HTML attribute value. */
export function escapeAttr(value: string): string {
  if (typeof value !== 'string') {
    value = unwrapBoxedString(value)
  }

  const length = value.length
  let last = 0
  let out = ''

  for (let index = 0; index < length; index++) {
    const code = value.charCodeAt(index)
    let replacement: string
    if (code === 38) {
      replacement = '&amp;'
    } else if (code === 34) {
      replacement = '&quot;'
    } else if (code === 60) {
      replacement = '&lt;'
    } else if (code === 62) {
      replacement = '&gt;'
    } else if (code === 160) {
      replacement = '&nbsp;'
    } else {
      continue
    }

    if (last !== index) out += value.slice(last, index)
    out += replacement
    last = index + 1
  }

  if (last === 0) return value
  return last < length ? out + value.slice(last) : out
}
