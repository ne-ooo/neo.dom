/**
 * @lpm.dev/neo.dom - Node Implementation
 *
 * Base class for all DOM nodes
 */

import type { Node as INode, NodeList } from '../types.js'
import { notifyNodeIteratorsBeforeRemoval } from '../traversal/iterator-registry.js'
import { NodeType } from '../utils/constants.js'
import {
  type CanonicalNodeOps,
  type CanonicalTraversalReader,
  registerCanonicalNodeOps,
  registerCanonicalTraversalReader,
} from './node-state.js'
import { getTemplateContent } from './element-state.js'

/** A live, array-like view over a node's child array. */
class NodeListImpl implements NodeList {
  readonly #nodes: INode[]

  constructor(nodes: INode[]) {
    this.#nodes = nodes
  }

  get length(): number {
    return this.#nodes.length
  }

  item(index: number): INode | null {
    return this.#nodes[index] ?? null
  }

  [index: number]: INode

  *[Symbol.iterator](): IterableIterator<INode> {
    yield* this.#nodes
  }
}

Object.freeze(NodeListImpl.prototype)

function createLiveNodeList(nodes: INode[]): NodeList {
  let boundMethods: Map<PropertyKey, {
    source: (...args: unknown[]) => unknown
    bound: (...args: unknown[]) => unknown
  }> | null = null
  const target = new NodeListImpl(nodes)
  Object.freeze(target)
  return new Proxy(target, {
    get(target, property) {
      if (typeof property === 'string' && /^(0|[1-9]\d*)$/.test(property)) {
        return nodes[Number(property)]
      }
      const value = Reflect.get(target, property, target) as unknown
      if (typeof value !== 'function') return value
      const source = value as (...args: unknown[]) => unknown
      const cached = boundMethods?.get(property)
      if (cached?.source === source) return cached.bound
      const bound = source.bind(target) as (...args: unknown[]) => unknown
      if (!boundMethods) boundMethods = new Map()
      boundMethods.set(property, { source, bound })
      return bound
    },
    set() {
      return false
    },
    defineProperty() {
      return false
    },
    deleteProperty() {
      return false
    },
    setPrototypeOf() {
      return false
    },
  })
}

let markNodeConcrete!: (node: Node) => void
let isNodeConcrete!: (node: Node) => boolean
let nodeAppendChild!: (node: INode) => INode

/**
 * Node base class
 */
export class Node implements INode {
  static readonly #canonicalTraversalReader: CanonicalTraversalReader = Object.freeze({
    nodeType: (node: object): number => (node as Node).#nodeType,
    parentNode: <T extends object>(node: object): T | null =>
      (node as Node).#parentNode as T | null,
    firstChild: <T extends object>(node: object): T | null => {
      const children = (node as Node).#childNodes
      return (children && children.length > 0 ? children[0]! : null) as T | null
    },
    lastChild: <T extends object>(node: object): T | null => {
      const children = (node as Node).#childNodes
      return (children && children.length > 0 ? children[children.length - 1]! : null) as T | null
    },
    nextSibling: <T extends object>(node: object): T | null =>
      (node as Node).#nextSibling as T | null,
    previousSibling: <T extends object>(node: object): T | null =>
      (node as Node).#previousSibling as T | null,
  })

  static readonly #canonicalNodeOps: CanonicalNodeOps = Object.freeze({
    isConcrete: (node: object): boolean =>
      typeof node === 'object' && node !== null && #concrete in node && (node as Node).#concrete,
    nodeType: (node: object): number => (node as Node).#nodeType,
    parentNode: <T extends object>(node: object): T | null =>
      (node as Node).#parentNode as T | null,
    firstChild: <T extends object>(node: object): T | null => {
      const children = (node as Node).#childNodes
      return (children && children.length > 0 ? children[0]! : null) as T | null
    },
    lastChild: <T extends object>(node: object): T | null => {
      const children = (node as Node).#childNodes
      return (children && children.length > 0 ? children[children.length - 1]! : null) as T | null
    },
    nextSibling: <T extends object>(node: object): T | null =>
      (node as Node).#nextSibling as T | null,
    previousSibling: <T extends object>(node: object): T | null =>
      (node as Node).#previousSibling as T | null,
    getChildNodesArray: <T extends object>(node: object): readonly T[] | null =>
      (node as Node).#childNodes as readonly T[] | null,
    replaceWith: (node: object, nodes: readonly object[]): void => {
      if (!Array.isArray(nodes)) throw new TypeError('Replacement nodes must be an array')
      ;(node as Node).#replaceWithNodes(nodes as readonly Node[])
    },
    remove: (node: object): void => {
      Node.#detachSingleNode(node as Node)
    },
    setTemplateHost: (fragment: object, host: object | null): void => {
      if (typeof fragment === 'object' && fragment !== null && #templateHost in fragment) {
        (fragment as Node).#templateHost = host as Node | null
      }
    },
    appendParserChild: (parent: object, child: object): void => {
      Node.#appendParserChild(parent as Node, child as Node)
    },
    insertParserChildBefore: (parent: object, newNode: object, referenceNode: object): void => {
      Node.#insertParserChildBefore(parent as Node, newNode as Node, referenceNode as Node)
    },
    detachParserNode: (node: object): void => {
      Node.#detachParserNode(node as Node)
    },
    replaceParserChild: (parent: object, oldNode: object, newNode: object): void => {
      Node.#replaceParserChild(parent as Node, oldNode as Node, newNode as Node)
    },
  })

  static {
    markNodeConcrete = (node: Node): void => {
      node.#concrete = true
    }
    isNodeConcrete = (node: Node): boolean => #concrete in node && node.#concrete
    nodeAppendChild = Node.prototype.appendChild
    registerCanonicalNodeOps(Node.#canonicalNodeOps)
    registerCanonicalTraversalReader(Node.#canonicalTraversalReader)
  }

  readonly #nodeType: number
  readonly #nodeName: string
  #nodeValue: string | null
  #parentNode: Node | null = null
  #childNodes: Node[] | null = null
  #childNodesList: NodeList | null = null
  #nextSibling: Node | null = null
  #previousSibling: Node | null = null
  #templateHost: Node | null = null
  #concrete = false

  constructor(nodeType: number, nodeName: string, nodeValue: string | null = null) {
    this.#nodeType = nodeType
    this.#nodeName = nodeName
    this.#nodeValue = nodeValue
  }

  get nodeType(): number {
    return this.#nodeType
  }

  get nodeName(): string {
    return this.#nodeName
  }

  get parentNode(): Node | null {
    return this.#parentNode
  }

  get nodeValue(): string | null {
    return this.#nodeValue
  }

  set nodeValue(value: string | null) {
    if (this.#nodeType === NodeType.TEXT_NODE || this.#nodeType === NodeType.COMMENT_NODE) {
      this.#nodeValue = value
    }
  }

  get childNodes(): NodeList {
    if (!this.#childNodesList) {
      const children = this.#childNodes ?? (this.#childNodes = [])
      this.#childNodesList = createLiveNodeList(children)
    }
    return this.#childNodesList
  }

  get firstChild(): Node | null {
    const children = this.#childNodes
    return children && children.length > 0 ? children[0]! : null
  }

  get lastChild(): Node | null {
    const children = this.#childNodes
    return children && children.length > 0 ? children[children.length - 1]! : null
  }

  get nextSibling(): Node | null {
    return this.#nextSibling
  }

  get previousSibling(): Node | null {
    return this.#previousSibling
  }

  get textContent(): string | null {
    if (this.#nodeType === NodeType.TEXT_NODE || this.#nodeType === NodeType.COMMENT_NODE) {
      return this.nodeValue
    }

    if (
      this.#nodeType !== NodeType.ELEMENT_NODE &&
      this.#nodeType !== NodeType.DOCUMENT_FRAGMENT_NODE
    ) {
      return null
    }

    const ownChildren = this.#childNodes
    if (!ownChildren || ownChildren.length === 0) return ''

    if (ownChildren.length === 1) {
      const only = ownChildren[0]!
      if (only.#nodeType === NodeType.TEXT_NODE) {
        return '' + (only.nodeValue ?? '')
      }
    }

    let result = ''
    const stack: Node[] = []
    for (let index = ownChildren.length - 1; index >= 0; index--) {
      stack.push(ownChildren[index]!)
    }

    while (stack.length > 0) {
      const current = stack.pop()!
      if (current.#nodeType === NodeType.TEXT_NODE) {
        result += current.nodeValue ?? ''
        continue
      }

      const children = current.#childNodes
      if (children) {
        for (let index = children.length - 1; index >= 0; index--) {
          stack.push(children[index]!)
        }
      }
    }

    return result
  }

  set textContent(value: string | null) {
    if (this.#nodeType === NodeType.TEXT_NODE || this.#nodeType === NodeType.COMMENT_NODE) {
      this.nodeValue = value
      return
    }

    if (
      this.#nodeType !== NodeType.ELEMENT_NODE &&
      this.#nodeType !== NodeType.DOCUMENT_FRAGMENT_NODE
    ) {
      return
    }

    const children = this.#childNodes
    if (children && children.length > 0) {
      Node.#detachNodesForMutation(children.slice())
    }

    if (value !== null && value !== '') {
      this.appendChild(this.createTextContentNode(value))
    }
  }

  appendChild(node: INode): INode {
    Node.#assertConcreteNode(this, 'parentNode')
    Node.#assertConcreteNode(node, 'node')
    this.#preInsert(node, null, null)
    return node
  }

  removeChild(node: INode): INode {
    Node.#assertConcreteNode(this, 'parentNode')
    Node.#assertConcreteNode(node, 'node')
    if (node.#parentNode !== this) {
      throw new Error('Node not found')
    }

    Node.#detachSingleNode(node)
    return node
  }

  replaceChild(newNode: INode, oldNode: INode): INode {
    Node.#assertConcreteNode(this, 'parentNode')
    Node.#assertConcreteNode(newNode, 'newNode')
    Node.#assertConcreteNode(oldNode, 'oldNode')
    if (oldNode.#parentNode !== this) {
      throw new Error('Node not found')
    }
    if (newNode === oldNode) {
      notifyNodeIteratorsBeforeRemoval(newNode, this)
      return oldNode
    }

    this.#preInsert(newNode, null, oldNode)
    return oldNode
  }

  insertBefore(newNode: INode, refNode: INode | null): INode {
    Node.#assertConcreteNode(this, 'parentNode')
    Node.#assertConcreteNode(newNode, 'newNode')
    if (refNode) Node.#assertConcreteNode(refNode, 'refNode')
    if (refNode !== null && (!refNode || (refNode as Node).#parentNode !== this)) {
      throw new Error('Reference node not found')
    }
    if (newNode === refNode) {
      notifyNodeIteratorsBeforeRemoval(newNode, this)
      return newNode
    }

    this.#preInsert(newNode, refNode, null)
    return newNode
  }

  cloneNode(deep: boolean = false): INode {
    const rootClone = this.cloneShallow()
    if (!deep) return rootClone

    const stack: Array<{
      children: readonly Node[]
      target: Node
      childIndex: number
    }> = []
    this.#pushCloningGroups(stack, rootClone)

    while (stack.length > 0) {
      const frame = stack[stack.length - 1]!
      const { children, target } = frame

      if (frame.childIndex >= children.length) {
        stack.pop()
        continue
      }

      const sourceChild = children[frame.childIndex]!
      frame.childIndex++

      const childClone = sourceChild.cloneShallow()
      const appendChild = target.appendChild
      if (
        appendChild === nodeAppendChild &&
        target.#concrete &&
        childClone instanceof Node &&
        #concrete in childClone &&
        childClone.#concrete &&
        childClone.#parentNode === null &&
        childClone !== target &&
        childClone.#childNodes === null &&
        target.#nodeType !== NodeType.DOCUMENT_NODE &&
        (target.#nodeType === NodeType.ELEMENT_NODE ||
          target.#nodeType === NodeType.DOCUMENT_FRAGMENT_NODE) &&
        (childClone.#nodeType === NodeType.TEXT_NODE ||
          childClone.#nodeType === NodeType.COMMENT_NODE ||
          (childClone.#nodeType === NodeType.ELEMENT_NODE &&
            childClone.#nodeName !== 'TEMPLATE'))
      ) {
        target.#appendNewChild(childClone)
      } else {
        Reflect.apply(appendChild, target, [childClone])
      }

      if (
        sourceChild.#childNodes !== null ||
        (sourceChild.#nodeType === NodeType.ELEMENT_NODE && sourceChild.#nodeName === 'TEMPLATE')
      ) {
        sourceChild.#pushCloningGroups(stack, childClone)
      }
    }

    return rootClone
  }

  protected cloneShallow(): Node {
    return new Node(this.#nodeType, this.#nodeName, this.#nodeValue)
  }

  protected createTextContentNode(value: string): Node {
    return new Node(NodeType.TEXT_NODE, '#text', value)
  }

  #pushCloningGroups(
    stack: Array<{ children: readonly Node[]; target: Node; childIndex: number }>,
    clone: Node
  ): void {
    if (this.#nodeType === NodeType.ELEMENT_NODE && this.#nodeName === 'TEMPLATE') {
      const content = getTemplateContent(this as never) as Node | undefined
      if (content && content.#childNodes && content.#childNodes.length > 0) {
        const cloneContent = getTemplateContent(clone as never) as Node | undefined
        if (!cloneContent) throw new TypeError('Missing cloned template content')
        stack.push({ children: content.#childNodes, target: cloneContent, childIndex: 0 })
      }
    }
    if (this.#childNodes && this.#childNodes.length > 0) {
      stack.push({ children: this.#childNodes, target: clone, childIndex: 0 })
    }
  }

  /** Fast O(1) append for freshly constructed detached children (cloning/parsing). */
  #appendNewChild(child: Node): void {
    const children = this.#childNodes ?? (this.#childNodes = [])
    const previous = children.length > 0 ? children[children.length - 1]! : null
    children.push(child)
    child.#parentNode = this
    child.#previousSibling = previous
    child.#nextSibling = null
    if (previous) previous.#nextSibling = child
  }

  /** Replace this node with a validated batch without partially detaching it. */
  #replaceWithNodes(nodes: readonly Node[]): void {
    const parent = this.#parentNode
    if (!parent) return

    for (const node of nodes) assertCanonicalNode(node, 'node')
    if (nodes.length === 1) {
      parent.#preInsert(nodes[0]!, null, this)
      return
    }

    if (nodes.length > 1) {
      for (const node of nodes) {
        if (
          node.#nodeType !== NodeType.DOCUMENT_FRAGMENT_NODE &&
          node.#nodeType !== NodeType.ELEMENT_NODE &&
          node.#nodeType !== NodeType.TEXT_NODE &&
          node.#nodeType !== NodeType.COMMENT_NODE
        ) {
          throw hierarchyError(`A document fragment cannot contain ${node.#nodeName}`)
        }
      }
    }

    const fragmentStates = new Map<Node, {
      readonly children: readonly Node[]
      readonly remaining: Set<Node>
    }>()
    for (const node of nodes) {
      if (
        node.#nodeType === NodeType.DOCUMENT_FRAGMENT_NODE &&
        !fragmentStates.has(node)
      ) {
        const children = node.#childNodes ? node.#childNodes.slice() : []
        fragmentStates.set(node, {
          children,
          remaining: new Set(children),
        })
      }
    }

    const replacementSequence: Node[] = []

    for (const node of nodes) {
      if (node.#nodeType === NodeType.DOCUMENT_FRAGMENT_NODE) {
        const state = fragmentStates.get(node)
        if (!state || state.remaining.size === 0) continue
        for (const child of state.children) {
          if (state.remaining.has(child)) replacementSequence.push(child)
        }
        state.remaining.clear()
        continue
      }

      if (node.#parentNode) fragmentStates.get(node.#parentNode)?.remaining.delete(node)
      replacementSequence.push(node)
    }

    parent.#insertCandidates(deduplicateNodes(replacementSequence), null, this, false)
  }

  /** Validate an insertion completely before changing any participating tree. */
  #preInsert(newNode: Node, referenceNode: Node | null, replacedNode: Node | null): void {
    if (newNode === this) {
      throw hierarchyError('A node cannot be inserted into itself')
    }

    if (newNode.#nodeType !== NodeType.DOCUMENT_FRAGMENT_NODE) {
      this.#validateCandidate(newNode)

      // Re-inserting a child at its current position still runs DOM iterator
      // pre-removal steps, but it does not need to rebuild the unchanged list.
      if (
        replacedNode === null &&
        newNode.#parentNode === this &&
        (
          (referenceNode === null && newNode.#nextSibling === null) ||
          (referenceNode !== null && newNode.#nextSibling === referenceNode)
        )
      ) {
        notifyNodeIteratorsBeforeRemoval(newNode, this)
        return
      }

      // Common case: appending a single node to a non-document parent.
      if (
        referenceNode === null &&
        replacedNode === null &&
        newNode.#parentNode !== this &&
        this.#nodeType !== NodeType.DOCUMENT_NODE
      ) {
        if (newNode.#parentNode !== null) {
          Node.#detachSingleNode(newNode)
        }
        this.#appendNewChild(newNode)
        return
      }

      this.#insertCandidates([newNode], referenceNode, replacedNode, true)
      return
    }

    const candidates = newNode.#childNodes ? newNode.#childNodes.slice() : []
    for (let index = 0; index < candidates.length; index++) {
      this.#validateCandidate(candidates[index]!)
    }

    if (candidates.length === 0 && replacedNode === null) return

    this.#insertCandidates(candidates, referenceNode, replacedNode, true)
  }

  #insertCandidates(
    candidates: readonly Node[],
    referenceNode: Node | null,
    replacedNode: Node | null,
    validated: boolean
  ): void {
    if (!validated) {
      for (const candidate of candidates) this.#validateCandidate(candidate)
    }

    const children = this.#childNodes ?? (this.#childNodes = [])
    const removed = new Set<Node>(candidates)
    if (replacedNode) removed.add(replacedNode)

    const anchorIndex = replacedNode
      ? children.indexOf(replacedNode)
      : referenceNode
        ? children.indexOf(referenceNode)
        : children.length

    let insertionIndex = 0
    for (let index = 0; index < anchorIndex; index++) {
      const child = children[index]
      if (child && !removed.has(child)) insertionIndex++
    }

    const remainingChildren = children.filter(child => !removed.has(child))
    const finalChildren: Node[] = []
    for (let index = 0; index < insertionIndex; index++) {
      const child = remainingChildren[index]
      if (child) finalChildren.push(child)
    }
    for (const candidate of candidates) finalChildren.push(candidate)
    for (let index = insertionIndex; index < remainingChildren.length; index++) {
      const child = remainingChildren[index]
      if (child) finalChildren.push(child)
    }
    this.#validateFinalChildren(finalChildren)

    const detachOrder = replacedNode && !candidates.includes(replacedNode)
      ? [...candidates, replacedNode]
      : candidates
    Node.#detachNodesForMutation(detachOrder)

    children.length = 0
    for (let index = 0; index < finalChildren.length; index++) {
      const child = finalChildren[index]!
      children.push(child)
      child.#parentNode = this
    }
    this.#relinkChildren()
  }

  #validateCandidate(candidate: Node): void {
    // A fragment is flattened before insertion, so the target itself can be a
    // candidate even when the fragment wrapper is a different node. Reject it
    // before the leaf fast path below skips the ancestor walk.
    if (candidate === this) {
      throw hierarchyError('A node cannot be inserted into itself')
    }

    // Ordinary leaves cannot already contain this parent. Templates still need
    // a host-inclusive walk because their inert content is a separate fragment.
    if (
      (candidate.#childNodes !== null && candidate.#childNodes.length > 0) ||
      (
        candidate.#nodeType === NodeType.ELEMENT_NODE &&
        candidate.#nodeName === 'TEMPLATE' &&
        getTemplateContent(candidate as never) !== undefined
      )
    ) {
      const visited = new Set<Node>()
      let ancestor: Node | null = this
      while (ancestor) {
        if (ancestor === candidate) {
          throw hierarchyError('The insertion would create a cycle')
        }
        if (visited.has(ancestor)) {
          throw hierarchyError('The existing parent chain contains a cycle')
        }
        visited.add(ancestor)
        ancestor = ancestor.#parentNode ?? ancestor.#templateHost
      }
    }

    const allowed = this.#nodeType === NodeType.DOCUMENT_NODE
      ? candidate.#nodeType === NodeType.ELEMENT_NODE ||
        candidate.#nodeType === NodeType.COMMENT_NODE ||
        candidate.#nodeType === NodeType.DOCUMENT_TYPE_NODE
      : this.#nodeType === NodeType.ELEMENT_NODE ||
          this.#nodeType === NodeType.DOCUMENT_FRAGMENT_NODE
        ? candidate.#nodeType === NodeType.ELEMENT_NODE ||
          candidate.#nodeType === NodeType.TEXT_NODE ||
          candidate.#nodeType === NodeType.COMMENT_NODE
        : false

    if (!allowed) {
      throw hierarchyError(`${this.#nodeName} cannot contain ${candidate.#nodeName}`)
    }
  }

  #validateFinalChildren(children: Node[]): void {
    if (this.#nodeType !== NodeType.DOCUMENT_NODE) return

    let elementIndex = -1
    let doctypeIndex = -1

    for (let index = 0; index < children.length; index++) {
      const child = children[index]
      if (!child) continue

      if (child.#nodeType === NodeType.ELEMENT_NODE) {
        if (elementIndex !== -1) {
          throw hierarchyError('A document can contain only one document element')
        }
        elementIndex = index
      } else if (child.#nodeType === NodeType.DOCUMENT_TYPE_NODE) {
        if (doctypeIndex !== -1) {
          throw hierarchyError('A document can contain only one doctype')
        }
        doctypeIndex = index
      }
    }

    if (doctypeIndex !== -1 && elementIndex !== -1 && doctypeIndex > elementIndex) {
      throw hierarchyError('A document doctype must precede the document element')
    }
  }

  #relinkChildren(): void {
    const children = this.#childNodes
    if (!children) return
    const length = children.length
    for (let index = 0; index < length; index++) {
      const child = children[index]!
      child.#previousSibling = index > 0 ? children[index - 1]! : null
      child.#nextSibling = index + 1 < length ? children[index + 1]! : null
    }
  }

  /** Fast single-node detach without allocating Map/Set/Array wrappers. */
  static #detachSingleNode(node: Node): void {
    Node.#assertConcreteNode(node, 'node')
    const parent = node.#parentNode
    if (!parent) return
    Node.#assertConcreteNode(parent, 'parentNode')

    notifyNodeIteratorsBeforeRemoval(node, parent)

    const previous = node.#previousSibling
    const next = node.#nextSibling
    if (previous) previous.#nextSibling = next
    if (next) next.#previousSibling = previous
    node.#parentNode = null
    node.#previousSibling = null
    node.#nextSibling = null

    const children = parent.#childNodes
    if (children) {
      const lastIndex = children.length - 1
      if (children[lastIndex] === node) {
        children.pop()
      } else {
        const index = children.indexOf(node)
        if (index !== -1) children.splice(index, 1)
      }
    }
  }

  /** Detach many nodes with one compaction pass per parent. */
  static #detachNodesForMutation(nodes: readonly INode[]): void {
    if (nodes.length === 0) return
    if (nodes.length === 1) {
      Node.#detachSingleNode(nodes[0] as Node)
      return
    }

    const canonicalNodes: Node[] = []
    for (let index = 0; index < nodes.length; index++) {
      const node = nodes[index]
      Node.#assertConcreteNode(node, 'node')
      canonicalNodes.push(node)
    }

    let removedByParent: Map<Node, Set<Node>> | null = null
    for (let index = 0; index < canonicalNodes.length; index++) {
      const node = canonicalNodes[index]!
      const parent = node.#parentNode
      if (!parent) continue
      Node.#assertConcreteNode(parent, 'parentNode')

      notifyNodeIteratorsBeforeRemoval(node, parent)

      const previous = node.#previousSibling
      const next = node.#nextSibling
      if (previous) previous.#nextSibling = next
      if (next) next.#previousSibling = previous
      node.#parentNode = null
      node.#previousSibling = null
      node.#nextSibling = null

      if (!removedByParent) removedByParent = new Map()
      let removed = removedByParent.get(parent)
      if (!removed) {
        removed = new Set()
        removedByParent.set(parent, removed)
      }
      removed.add(node)
    }

    if (!removedByParent) return

    for (const [parent, removed] of removedByParent) {
      const children = parent.#childNodes
      if (!children) continue
      let writeIndex = 0
      for (let index = 0; index < children.length; index++) {
        const child = children[index]!
        if (!removed.has(child)) {
          children[writeIndex] = child
          writeIndex++
        }
      }
      children.length = writeIndex
    }
  }

  /** Parser-only tree mutation primitives (used exclusively during parse5 construction). */
  static #appendParserChild(parent: Node, child: Node): void {
    if (child.#parentNode) Node.#detachParserNode(child)
    parent.#appendNewChild(child)
  }

  static #insertParserChildBefore(parent: Node, newNode: Node, referenceNode: Node): void {
    if (newNode.#parentNode) Node.#detachParserNode(newNode)
    const children = parent.#childNodes!
    const lastIndex = children.length - 1
    if (children[lastIndex] === referenceNode) {
      children[lastIndex] = newNode
      children.push(referenceNode)
    } else {
      const index = children.indexOf(referenceNode)
      children.splice(index, 0, newNode)
    }

    const previous = referenceNode.#previousSibling
    newNode.#parentNode = parent
    newNode.#previousSibling = previous
    newNode.#nextSibling = referenceNode
    if (previous) previous.#nextSibling = newNode
    referenceNode.#previousSibling = newNode
  }

  static #detachParserNode(node: Node): void {
    const parent = node.#parentNode
    if (!parent) return
    const previous = node.#previousSibling
    const next = node.#nextSibling
    if (previous) previous.#nextSibling = next
    if (next) next.#previousSibling = previous
    node.#parentNode = null
    node.#previousSibling = null
    node.#nextSibling = null

    const children = parent.#childNodes
    if (children) {
      const lastIndex = children.length - 1
      if (children[lastIndex] === node) {
        children.pop()
      } else {
        const index = children.indexOf(node)
        if (index !== -1) children.splice(index, 1)
      }
    }
  }

  static #replaceParserChild(parent: Node, oldNode: Node, newNode: Node): void {
    if (newNode.#parentNode) Node.#detachParserNode(newNode)
    const children = parent.#childNodes
    if (!children) return
    const index = children.indexOf(oldNode)
    if (index === -1) return

    const previous = oldNode.#previousSibling
    const next = oldNode.#nextSibling
    children[index] = newNode
    newNode.#parentNode = parent
    newNode.#previousSibling = previous
    newNode.#nextSibling = next
    if (previous) previous.#nextSibling = newNode
    if (next) next.#previousSibling = newNode

    oldNode.#parentNode = null
    oldNode.#previousSibling = null
    oldNode.#nextSibling = null
  }

  static #assertConcreteNode(value: unknown, name: string): asserts value is Node {
    if (!(value instanceof Node)) {
      throw new TypeError(`${name} must be a canonical neo.dom Node from this module instance`)
    }
    if (!(#concrete in value) || !value.#concrete) {
      throw new TypeError(`${name} must be a concrete neo.dom node, not a base Node instance`)
    }
  }
}

function hierarchyError(message: string): Error {
  return new Error(`HierarchyRequestError: ${message}`)
}

/** Reject structural lookalikes and nodes from a different package runtime. */
export function assertCanonicalNode(value: unknown, name: string): asserts value is Node {
  if (!(value instanceof Node)) {
    throw new TypeError(`${name} must be a canonical neo.dom Node from this module instance`)
  }
  if (!isNodeConcrete(value)) {
    throw new TypeError(`${name} must be a concrete neo.dom node, not a base Node instance`)
  }
}

/** Brand a concrete DOM subclass so base Node cannot impersonate it. */
export function registerConcreteNode(node: Node): void {
  markNodeConcrete(node)
}

function deduplicateNodes(nodes: readonly Node[]): Node[] {
  const result: Node[] = []
  const seen = new Set<Node>()
  for (let index = nodes.length - 1; index >= 0; index--) {
    const node = nodes[index]
    if (!node || seen.has(node)) continue
    seen.add(node)
    result.push(node)
  }
  result.reverse()
  return result
}
