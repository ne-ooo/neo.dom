/**
 * @lpm.dev/neo.dom - NodeIterator
 *
 * Traverses DOM tree nodes in document order
 */

import type { Node as INode, NodeIterator as INodeIterator, NodeFilterCallback } from '../types.js'
import {
  type CanonicalTraversalReader,
  getCanonicalTraversalReader,
} from '../dom/node-state.js'
import { NodeFilter } from '../utils/constants.js'
import { registerNodeIterator } from './iterator-registry.js'

/**
 * NodeIterator implementation
 *
 * Iterates through nodes in a DOM tree in document order
 */
export class NodeIterator implements INodeIterator {
  readonly root: INode
  readonly whatToShow: number
  readonly filter: NodeFilterCallback | null
  private _referenceNode: INode
  private _pointerBeforeReference = true
  readonly #canonicalReader: CanonicalTraversalReader | undefined

  constructor(root: INode, whatToShow: number, filter: NodeFilterCallback | null = null) {
    this.root = root
    this.whatToShow = whatToShow
    this.filter = filter
    this._referenceNode = root
    this.#canonicalReader = getCanonicalTraversalReader(root)
    registerNodeIterator(root, this)
  }

  get referenceNode(): INode {
    return this._referenceNode
  }

  get pointerBeforeReference(): boolean {
    return this._pointerBeforeReference
  }

  /** Apply the DOM NodeIterator pre-removal steps while tree links are intact. */
  adjustForNodeRemoval(node: INode): void {
    if (node === this.root || !this.#isInclusiveAncestor(node, this._referenceNode)) return

    if (this._pointerBeforeReference) {
      const following = this.firstFollowingNodeOutside(node)
      if (following) {
        this._referenceNode = following
        return
      }
      this._pointerBeforeReference = false
    }

    const previous = this.#previousSibling(node)
    if (!previous) {
      const parent = this.#parentNode(node)
      if (parent) this._referenceNode = parent
      return
    }

    let reference = previous
    let lastChild: INode | null
    while ((lastChild = this.#lastChild(reference))) reference = lastChild
    this._referenceNode = reference
  }

  /**
   * Get next node in iteration
   *
   * @returns Next node or null if at end
   */
  nextNode(): INode | null {
    let node = this._referenceNode
    let beforeNode = this._pointerBeforeReference
    const reader = this.#canonicalReader
    const root = this.root
    const whatToShow = this.whatToShow

    while (true) {
      if (beforeNode) {
        beforeNode = false
      } else {
        let next = reader ? reader.firstChild<INode>(node) : node.firstChild
        if (!next) {
          let current: INode | null = node
          while (current && current !== root) {
            const sibling = reader ? reader.nextSibling<INode>(current) : current.nextSibling
            if (sibling) {
              next = sibling
              break
            }
            current = reader ? reader.parentNode<INode>(current) : current.parentNode
          }
        }
        if (!next) return null
        node = next
      }

      const matchesType = whatToShow === NodeFilter.SHOW_ALL ||
        (whatToShow & (1 << ((reader ? reader.nodeType(node) : node.nodeType) - 1))) !== 0
      if (matchesType && (!this.filter || this.filter(node) === NodeFilter.FILTER_ACCEPT)) {
        this._referenceNode = node
        this._pointerBeforeReference = false
        return node
      }
    }
  }

  /**
   * Get previous node in iteration
   *
   * @returns Previous node or null if at beginning
   */
  previousNode(): INode | null {
    let node = this._referenceNode
    let beforeNode = this._pointerBeforeReference
    const reader = this.#canonicalReader
    const root = this.root
    const whatToShow = this.whatToShow

    while (true) {
      if (beforeNode) {
        if (node === root) return null
        let previous = reader ? reader.previousSibling<INode>(node) : node.previousSibling
        if (previous) {
          let lastChild: INode | null
          while ((lastChild = reader ? reader.lastChild<INode>(previous) : previous.lastChild)) {
            previous = lastChild
          }
        } else {
          previous = reader ? reader.parentNode<INode>(node) : node.parentNode
        }
        if (!previous) return null
        node = previous
      } else {
        beforeNode = true
      }

      const matchesType = whatToShow === NodeFilter.SHOW_ALL ||
        (whatToShow & (1 << ((reader ? reader.nodeType(node) : node.nodeType) - 1))) !== 0
      if (matchesType && (!this.filter || this.filter(node) === NodeFilter.FILTER_ACCEPT)) {
        this._referenceNode = node
        this._pointerBeforeReference = true
        return node
      }
    }
  }

  private firstFollowingNodeOutside(node: INode): INode | null {
    let current: INode | null = node
    while (current && current !== this.root) {
      const nextSibling = this.#nextSibling(current)
      if (nextSibling) return nextSibling
      current = this.#parentNode(current)
    }
    return null
  }

  #parentNode(node: INode): INode | null {
    return this.#canonicalReader
      ? this.#canonicalReader.parentNode<INode>(node)
      : node.parentNode
  }

  #lastChild(node: INode): INode | null {
    return this.#canonicalReader
      ? this.#canonicalReader.lastChild<INode>(node)
      : node.lastChild
  }

  #nextSibling(node: INode): INode | null {
    return this.#canonicalReader
      ? this.#canonicalReader.nextSibling<INode>(node)
      : node.nextSibling
  }

  #previousSibling(node: INode): INode | null {
    return this.#canonicalReader
      ? this.#canonicalReader.previousSibling<INode>(node)
      : node.previousSibling
  }

  #isInclusiveAncestor(ancestor: INode, node: INode): boolean {
    const visited = new Set<INode>()
    let current: INode | null = node

    while (current && !visited.has(current)) {
      if (current === ancestor) return true
      visited.add(current)
      current = this.#parentNode(current)
    }
    return false
  }
}

// Export NodeFilter constants
export { NodeFilter }
