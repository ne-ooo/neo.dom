/**
 * Direct parse5 TreeAdapter that builds neo.dom nodes in a single pass.
 */

import {
  html as parse5Html,
  Parser,
  Tokenizer,
  type Token,
  type TokenHandler,
  type TokenizerOptions,
  type TreeAdapter,
  type TreeAdapterTypeMap,
} from 'parse5'
import {
  Comment,
  createEmptyDocument,
  Document,
  DocumentFragment,
  DocumentType,
  Text,
} from '../dom/document.js'
import {
  createParsedElement,
  Element,
  HTMLTemplateElement,
  setParsedAttribute,
} from '../dom/element.js'
import {
  type CanonicalElementOps,
  ElementMetadataField,
  getCanonicalElementOps,
  getTemplateContent,
  setTemplateContentFragment,
} from '../dom/element-state.js'
import type { Node } from '../dom/node.js'
import {
  type CanonicalNodeOps,
  getCanonicalNodeOps,
} from '../dom/node-state.js'
import type { DOMParserOptions } from '../types.js'
import { HTML_NAMESPACE, NodeType } from '../utils/constants.js'

type ResolvedDOMParserOptions = Required<DOMParserOptions>
type NeoParentNode = Document | DocumentFragment | Element | HTMLTemplateElement
type NeoChildNode = Element | HTMLTemplateElement | Comment | Text | DocumentType
type NeoDomTreeAdapterMap = TreeAdapterTypeMap<
  Node,
  NeoParentNode,
  NeoChildNode,
  Document,
  DocumentFragment,
  Element,
  Comment,
  Text,
  HTMLTemplateElement,
  DocumentType
>

const EMPTY_CHILD_NODES: NeoChildNode[] = []

/** Parse a complete HTML document with browser-compatible tree construction. */
export function parseHTMLDocument(
  html: string,
  limits: ResolvedDOMParserOptions
): Document {
  const nodeOps = getCanonicalNodeOps()
  const elementOps = getCanonicalElementOps()
  const state = { hasTemplates: false }
  const parser = new Parser<NeoDomTreeAdapterMap>({
    scriptingEnabled: false,
    treeAdapter: createDirectTreeAdapter(limits, nodeOps, elementOps, state),
  })
  parser.tokenizer = new AttributeLimitingTokenizer(
    parser.options,
    parser,
    limits.maxAttributesPerElement
  )
  parser.tokenizer.write(html, true)

  const document = parser.document
  ensureDocumentStructure(document, nodeOps, elementOps)
  enforceMaxDepth(document, limits.maxDepth, nodeOps, state.hasTemplates)
  return document
}

/** Stop unique attribute work before parse5's linear duplicate-name lookup grows quadratic. */
class AttributeLimitingTokenizer extends Tokenizer {
  private readonly attributeLimit: number
  private attributeToken: object | null = null
  private attrCount = 0
  private firstAttrName = ''
  private usingSet = false
  private readonly attributeNames = new Set<string>()

  constructor(options: TokenizerOptions, handler: TokenHandler, attributeLimit: number) {
    super(options, handler)
    this.attributeLimit = attributeLimit
  }

  protected override _leaveAttrName(): void {
    const token = this.currentToken
    if (token && 'attrs' in token) {
      if (token !== this.attributeToken) {
        this.attributeToken = token
        this.attrCount = 0
        if (this.usingSet) {
          this.attributeNames.clear()
          this.usingSet = false
        }
      }

      const name = this.currentAttr.name
      if (this.attrCount === 0) {
        if (this.attributeLimit < 1) {
          throw new RangeError(
            `DOMParser maxAttributesPerElement exceeded: <${token.tagName}> has more than ${this.attributeLimit} attributes`
          )
        }
        this.firstAttrName = name
        this.attrCount = 1
      } else if (!this.usingSet) {
        if (name === this.firstAttrName) {
          return
        }
        if (this.attrCount >= this.attributeLimit) {
          throw new RangeError(
            `DOMParser maxAttributesPerElement exceeded: <${token.tagName}> has more than ${this.attributeLimit} attributes`
          )
        }
        this.attributeNames.add(this.firstAttrName)
        this.attributeNames.add(name)
        this.usingSet = true
        this.attrCount = 2
      } else {
        if (this.attributeNames.has(name)) {
          // parse5 would linearly scan every accepted attribute only to discard
          // this duplicate. The Set has already established the same result.
          return
        }
        if (this.attributeNames.size >= this.attributeLimit) {
          throw new RangeError(
            `DOMParser maxAttributesPerElement exceeded: <${token.tagName}> has more than ${this.attributeLimit} attributes`
          )
        }
        this.attributeNames.add(name)
      }
    }

    super._leaveAttrName()
  }
}

/** Build neo.dom nodes directly inside parse5 while enforcing configured limits. */
function createDirectTreeAdapter(
  limits: ResolvedDOMParserOptions,
  nodeOps: CanonicalNodeOps,
  elementOps: CanonicalElementOps,
  state: { hasTemplates: boolean }
): TreeAdapter<NeoDomTreeAdapterMap> {
  let nodeCount = 0
  let openDepth = 0
  let documentMode = parse5Html.DOCUMENT_MODE.NO_QUIRKS
  let attrListCache: Map<Element, Token.Attribute[]> | null = null

  const countNode = (): void => {
    nodeCount++
    if (nodeCount > limits.maxNodes) {
      throw new RangeError(
        `DOMParser maxNodes exceeded: parsed node count is greater than limit ${limits.maxNodes}`
      )
    }
  }

  return {
    createDocument(): Document {
      return createEmptyDocument()
    },

    createDocumentFragment(): DocumentFragment {
      countNode()
      return new DocumentFragment()
    },

    createElement(tagName, namespaceURI, attrs): Element {
      countNode()
      const attrLength = attrs.length
      if (attrLength > 0) {
        if (attrLength > limits.maxAttributesPerElement) {
          throw new RangeError(
            `DOMParser maxAttributesPerElement exceeded: <${tagName}> has ${attrLength} attributes; limit ${limits.maxAttributesPerElement}`
          )
        }
      }
      const element = createParsedElement(tagName, namespaceURI)
      for (let index = 0; index < attrLength; index++) {
        const attr = attrs[index]!
        const name = attr.prefix ? `${attr.prefix}:${attr.name}` : attr.name
        setParsedAttribute(element, name, attr.value)
      }
      return element
    },

    createCommentNode(data): Comment {
      countNode()
      return new Comment(data)
    },

    createTextNode(value): Text {
      return new Text(value)
    },

    appendChild(parentNode, newNode): void {
      nodeOps.appendParserChild(parentNode, newNode)
    },

    insertBefore(parentNode, newNode, referenceNode): void {
      nodeOps.insertParserChildBefore(parentNode, newNode, referenceNode)
    },

    setTemplateContent(templateElement, contentElement): void {
      state.hasTemplates = true
      setTemplateContentFragment(templateElement, contentElement)
    },

    getTemplateContent(templateElement): DocumentFragment {
      return getTemplateContent(templateElement) as DocumentFragment
    },

    setDocumentType(document, name, publicId, systemId): void {
      const children = nodeOps.getChildNodesArray<NeoChildNode>(document)
      if (children) {
        for (let index = 0; index < children.length; index++) {
          const child = children[index]!
          if (nodeOps.nodeType(child) === NodeType.DOCUMENT_TYPE_NODE) {
            nodeOps.replaceParserChild(document, child, new DocumentType(name, publicId, systemId))
            return
          }
        }
      }
      countNode()
      nodeOps.appendParserChild(document, new DocumentType(name, publicId, systemId))
    },

    setDocumentMode(_document, mode): void {
      documentMode = mode
    },

    getDocumentMode(_document) {
      return documentMode
    },

    detachNode(node): void {
      nodeOps.detachParserNode(node)
    },

    insertText(parentNode, text): void {
      const lastChild = nodeOps.lastChild<Node>(parentNode)
      if (lastChild && nodeOps.nodeType(lastChild) === NodeType.TEXT_NODE) {
        ;(lastChild as Text).data += text
        return
      }
      countNode()
      nodeOps.appendParserChild(parentNode, new Text(text))
    },

    insertTextBefore(parentNode, text, referenceNode): void {
      const previousSibling = nodeOps.previousSibling<Node>(referenceNode)
      if (previousSibling && nodeOps.nodeType(previousSibling) === NodeType.TEXT_NODE) {
        ;(previousSibling as Text).data += text
        return
      }
      countNode()
      nodeOps.insertParserChildBefore(parentNode, new Text(text), referenceNode)
    },

    adoptAttributes(recipient, attrs): void {
      const attrLength = attrs.length
      if (attrLength === 0) return

      let adoptedCount = elementOps.getStoredAttributeCount(recipient)
      const pending: Array<{ name: string; value: string }> = []
      let seenPending: Set<string> | null = null

      for (let index = 0; index < attrLength; index++) {
        const attr = attrs[index]!
        const fullName = attr.prefix ? `${attr.prefix}:${attr.name}` : attr.name
        if (elementOps.hasStoredAttribute(recipient, fullName)) continue
        if (seenPending?.has(fullName)) continue
        adoptedCount++
        if (adoptedCount > limits.maxAttributesPerElement) {
          const recipientName = elementOps.getMetadataField(
            recipient,
            ElementMetadataField.LOCAL_NAME
          )
          throw new RangeError(
            `DOMParser maxAttributesPerElement exceeded: <${recipientName}> has more than ${limits.maxAttributesPerElement} attributes`
          )
        }
        if (attrLength > 1) {
          seenPending ??= new Set()
          seenPending.add(fullName)
        }
        pending.push({ name: fullName, value: attr.value })
      }

      if (pending.length > 0) {
        attrListCache?.delete(recipient)
        for (let index = 0; index < pending.length; index++) {
          const entry = pending[index]!
          setParsedAttribute(recipient, entry.name, entry.value)
        }
      }
    },

    getFirstChild(node): NeoChildNode | null {
      return nodeOps.firstChild<NeoChildNode>(node)
    },

    getChildNodes(node): NeoChildNode[] {
      return (nodeOps.getChildNodesArray<NeoChildNode>(node) as NeoChildNode[] | null) ?? EMPTY_CHILD_NODES
    },

    getParentNode(node): NeoParentNode | null {
      return nodeOps.parentNode<NeoParentNode>(node)
    },

    getAttrList(element): Token.Attribute[] {
      let cached = attrListCache?.get(element)
      if (cached) return cached
      cached = elementOps.getParsedAttrList(element)
      if (cached.length > 0) {
        attrListCache ??= new Map()
        attrListCache.set(element, cached)
      }
      return cached
    },

    getTagName(element): string {
      return elementOps.getMetadataField(element, ElementMetadataField.LOCAL_NAME)!
    },

    getNamespaceURI(element) {
      return elementOps.getMetadataField(
        element,
        ElementMetadataField.NAMESPACE_URI
      ) as parse5Html.NS
    },

    getTextNodeContent(textNode): string {
      return textNode.data
    },

    getCommentNodeContent(commentNode): string {
      return commentNode.data
    },

    getDocumentTypeNodeName(doctypeNode): string {
      return doctypeNode.name
    },

    getDocumentTypeNodePublicId(doctypeNode): string {
      return doctypeNode.publicId
    },

    getDocumentTypeNodeSystemId(doctypeNode): string {
      return doctypeNode.systemId
    },

    isTextNode(node): node is Text {
      return nodeOps.nodeType(node) === NodeType.TEXT_NODE
    },

    isCommentNode(node): node is Comment {
      return nodeOps.nodeType(node) === NodeType.COMMENT_NODE
    },

    isDocumentTypeNode(node): node is DocumentType {
      return nodeOps.nodeType(node) === NodeType.DOCUMENT_TYPE_NODE
    },

    isElementNode(node): node is Element {
      return nodeOps.nodeType(node) === NodeType.ELEMENT_NODE
    },

    setNodeSourceCodeLocation(): void {
      // Source code location tracking is disabled in DOMParser.
    },

    updateNodeSourceCodeLocation(): void {
      // Source code location tracking is disabled in DOMParser.
    },

    getNodeSourceCodeLocation(): null {
      return null
    },

    onItemPush(): void {
      openDepth++
      if (openDepth > limits.maxOpenElements) {
        throw new RangeError(
          `DOMParser maxOpenElements exceeded: open element count ${openDepth} is greater than limit ${limits.maxOpenElements}`
        )
      }
    },

    onItemPop(): void {
      openDepth--
    },
  }
}

/** Guarantee the documentElement/head/body invariants even on degenerate trees. */
function ensureDocumentStructure(
  document: Document,
  nodeOps: CanonicalNodeOps,
  elementOps: CanonicalElementOps
): void {
  let documentElement: Element | null = null
  const docChildren = nodeOps.getChildNodesArray<Node>(document)
  if (docChildren) {
    for (let index = 0; index < docChildren.length; index++) {
      const child = docChildren[index]!
      if (nodeOps.nodeType(child) === NodeType.ELEMENT_NODE) {
        documentElement = child as Element
        break
      }
    }
  }
  if (!documentElement) {
    documentElement = createParsedElement('html', HTML_NAMESPACE)
    nodeOps.appendParserChild(document, documentElement)
  }

  let hasHead = false
  let hasBodyOrFrameset = false
  const children = nodeOps.getChildNodesArray<Node>(documentElement)
  if (children) {
    for (let index = 0; index < children.length; index++) {
      const child = children[index]!
      if (nodeOps.nodeType(child) !== NodeType.ELEMENT_NODE) continue
      const namespaceURI = elementOps.getMetadataField(
        child,
        ElementMetadataField.NAMESPACE_URI
      )
      if (namespaceURI !== HTML_NAMESPACE) continue
      const localName = elementOps.getMetadataField(
        child,
        ElementMetadataField.LOCAL_NAME
      )
      if (localName === 'head') hasHead = true
      else if (localName === 'body' || localName === 'frameset') {
        hasBodyOrFrameset = true
      }
    }
  }

  if (!hasHead) {
    const head = createParsedElement('head', HTML_NAMESPACE)
    const firstChild = nodeOps.firstChild<Node>(documentElement)
    if (firstChild) {
      nodeOps.insertParserChildBefore(documentElement, head, firstChild)
    } else {
      nodeOps.appendParserChild(documentElement, head)
    }
  }
  if (!hasBodyOrFrameset) {
    nodeOps.appendParserChild(documentElement, createParsedElement('body', HTML_NAMESPACE))
  }
}

/** Enforce maxDepth on the final parsed tree using O(depth) iterative storage. */
function enforceMaxDepth(
  document: Document,
  maxDepth: number,
  nodeOps: CanonicalNodeOps,
  hasTemplates: boolean
): void {
  const rootChildren = nodeOps.getChildNodesArray<Node>(document)
  if (!rootChildren || rootChildren.length === 0) return

  const childStack: Array<readonly Node[]> = [rootChildren]
  const indexStack: number[] = [0]
  const depthStack: number[] = [1]

  while (childStack.length > 0) {
    const top = childStack.length - 1
    const depth = depthStack[top]!
    if (depth > maxDepth) {
      throw new RangeError(
        `DOMParser maxDepth exceeded: parsed depth ${depth} is greater than limit ${maxDepth}`
      )
    }

    const children = childStack[top]!
    const index = indexStack[top]!
    if (index >= children.length) {
      childStack.pop()
      indexStack.pop()
      depthStack.pop()
      continue
    }

    indexStack[top] = index + 1
    const child = children[index]!
    const nextDepth = depth + 1

    const grandChildren = nodeOps.getChildNodesArray<Node>(child)
    if (grandChildren && grandChildren.length > 0) {
      childStack.push(grandChildren)
      indexStack.push(0)
      depthStack.push(nextDepth)
    }

    if (hasTemplates) {
      const templateContent = getTemplateContent(child as Element)
      if (templateContent) {
        const templateChildren = nodeOps.getChildNodesArray<Node>(templateContent)
        if (templateChildren && templateChildren.length > 0) {
          childStack.push(templateChildren)
          indexStack.push(0)
          depthStack.push(nextDepth)
        }
      }
    }
  }
}
