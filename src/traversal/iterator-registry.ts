import type { Node } from '../types.js'
import {
  getCanonicalTraversalReader,
} from '../dom/node-state.js'

export interface ActiveNodeIterator {
  adjustForNodeRemoval(node: Node): void
}

interface IteratorFinalizationRecord {
  readonly root: WeakRef<Node>
  readonly reference: WeakRef<ActiveNodeIterator>
  counted: boolean
}

interface RootIteratorEntry {
  readonly rootRef: WeakRef<Node>
  readonly iterators: Set<IteratorFinalizationRecord>
}

const iteratorsByRoot = new WeakMap<Node, RootIteratorEntry>()
let activeIteratorCount = 0

const iteratorFinalizer = new FinalizationRegistry<IteratorFinalizationRecord>(record => {
  if (record.counted) {
    record.counted = false
    if (activeIteratorCount > 0) activeIteratorCount--
  }

  const root = record.root.deref()
  if (!root) return

  const entry = iteratorsByRoot.get(root)
  if (!entry) return

  entry.iterators.delete(record)
  if (entry.iterators.size === 0) iteratorsByRoot.delete(root)
})

/** Register an iterator for DOM pre-removal steps below its root. */
export function registerNodeIterator(root: Node, iterator: ActiveNodeIterator): void {
  let entry = iteratorsByRoot.get(root)
  if (!entry) {
    entry = {
      rootRef: new WeakRef(root),
      iterators: new Set(),
    }
    iteratorsByRoot.set(root, entry)
  }
  const record: IteratorFinalizationRecord = {
    root: entry.rootRef,
    reference: new WeakRef(iterator),
    counted: true,
  }
  entry.iterators.add(record)
  activeIteratorCount++
  iteratorFinalizer.register(iterator, record)
}

/** Run DOM pre-removal steps before a node loses its tree links. */
export function notifyNodeIteratorsBeforeRemoval(node: Node, parent: Node): void {
  if (activeIteratorCount === 0) return

  let ancestor: Node | null = parent
  const canonicalReader = getCanonicalTraversalReader(parent)

  while (ancestor) {
    const entry = iteratorsByRoot.get(ancestor)
    if (entry) {
      const { iterators } = entry
      for (const record of iterators) {
        const iterator = record.reference.deref()
        if (iterator) {
          iterator.adjustForNodeRemoval(node)
        } else {
          if (record.counted) {
            record.counted = false
            if (activeIteratorCount > 0) activeIteratorCount--
          }
          iterators.delete(record)
        }
      }
      if (iterators.size === 0) iteratorsByRoot.delete(ancestor)
    }
    ancestor = canonicalReader
      ? canonicalReader.parentNode<Node>(ancestor)
      : ancestor.parentNode
  }
}
