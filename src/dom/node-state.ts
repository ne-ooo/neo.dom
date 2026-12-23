let canonicalNodeOps: CanonicalNodeOps | null = null
let canonicalTraversalReader: CanonicalTraversalReader | null = null

export interface CanonicalTraversalReader {
  nodeType(node: object): number
  parentNode<T extends object>(node: object): T | null
  firstChild<T extends object>(node: object): T | null
  lastChild<T extends object>(node: object): T | null
  nextSibling<T extends object>(node: object): T | null
  previousSibling<T extends object>(node: object): T | null
}

export interface CanonicalNodeOps {
  isConcrete(node: object): boolean
  nodeType(node: object): number
  parentNode<T extends object>(node: object): T | null
  firstChild<T extends object>(node: object): T | null
  lastChild<T extends object>(node: object): T | null
  nextSibling<T extends object>(node: object): T | null
  previousSibling<T extends object>(node: object): T | null
  getChildNodesArray<T extends object>(node: object): readonly T[] | null
  replaceWith(node: object, nodes: readonly object[]): void
  remove(node: object): void
  setTemplateHost(fragment: object, host: object | null): void
  appendParserChild(parent: object, child: object): void
  insertParserChildBefore(parent: object, newNode: object, referenceNode: object): void
  detachParserNode(node: object): void
  replaceParserChild(parent: object, oldNode: object, newNode: object): void
}

/** Register the stable internal operations installed by the Node constructor. */
export function registerCanonicalNodeOps(ops: CanonicalNodeOps): void {
  canonicalNodeOps ??= ops
}

/** Register dedicated read-only traversal functions once per module runtime. */
export function registerCanonicalTraversalReader(
  reader: CanonicalTraversalReader
): void {
  canonicalTraversalReader ??= reader
}

export function getCanonicalNodeType(node: object): number | undefined {
  return canonicalNodeOps?.isConcrete(node) ? canonicalNodeOps.nodeType(node) : undefined
}

export function getCanonicalParentNode<T extends object>(node: object): T | null | undefined {
  return canonicalNodeOps?.isConcrete(node) ? canonicalNodeOps.parentNode<T>(node) : undefined
}

export function getCanonicalFirstChild<T extends object>(node: object): T | null | undefined {
  return canonicalNodeOps?.isConcrete(node) ? canonicalNodeOps.firstChild<T>(node) : undefined
}

export function getCanonicalNextSibling<T extends object>(node: object): T | null | undefined {
  return canonicalNodeOps?.isConcrete(node) ? canonicalNodeOps.nextSibling<T>(node) : undefined
}

export function getCanonicalChildNodesArray<T extends object>(node: object): readonly T[] | null {
  return canonicalNodeOps?.isConcrete(node)
    ? canonicalNodeOps.getChildNodesArray<T>(node)
    : null
}

/** Replace a canonical node through its unshadowable internal mutation path. */
export function replaceCanonicalNodeWithNodes(
  node: object,
  nodes: readonly object[]
): void {
  if (!canonicalNodeOps?.isConcrete(node)) {
    throw new TypeError('Cannot replace a non-canonical neo.dom node')
  }
  canonicalNodeOps.replaceWith(node, nodes)
}

/** Remove a canonical node through its unshadowable internal mutation path. */
export function removeCanonicalNode(node: object): void {
  if (!canonicalNodeOps?.isConcrete(node)) {
    throw new TypeError('Cannot remove a non-canonical neo.dom node')
  }
  canonicalNodeOps.remove(node)
}

/** Record the template host owning an inert content fragment. */
export function setCanonicalTemplateHost(fragment: object, host: object | null): void {
  canonicalNodeOps?.setTemplateHost(fragment, host)
}

/** Access the registered canonical node operations directly for hot internal paths. */
export function getCanonicalNodeOps(): CanonicalNodeOps {
  return canonicalNodeOps!
}

/** Get a read-only fast path after one canonical-root brand check. */
export function getCanonicalTraversalReader(
  root: object
): CanonicalTraversalReader | undefined {
  return canonicalNodeOps?.isConcrete(root) && canonicalTraversalReader
    ? canonicalTraversalReader
    : undefined
}
