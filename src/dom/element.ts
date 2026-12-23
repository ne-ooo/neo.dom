/**
 * @lpm.dev/neo.dom - Element Implementation
 *
 * Represents an HTML element
 */

import type {
  Element as IElement,
  HTMLTemplateElement as IHTMLTemplateElement,
  Attr,
  NamedNodeMap,
} from '../types.js'
import { assertCanonicalNode, Node, registerConcreteNode } from './node.js'
import { DocumentFragment, Text } from './document.js'
import {
  type CanonicalElementOps,
  type CanonicalElementSerializationState,
  type CanonicalTemplateOps,
  ElementMetadataField,
  registerCanonicalElementOps,
  registerCanonicalTemplateOps,
  registerTemplateContent,
  setCanonicalParsedAttribute,
} from './element-state.js'
import {
  getCanonicalParentNode,
  removeCanonicalNode,
  replaceCanonicalNodeWithNodes,
  setCanonicalTemplateHost,
} from './node-state.js'
import { HTML_NAMESPACE, NodeType } from '../utils/constants.js'
import { serializeChildren } from '../utils/serializer.js'
import {
  asciiLowercase,
  asciiUppercase,
  COMMON_HTML_TAG_UPPER,
  validateMarkupName,
} from '../utils/names.js'

const PARSED_MARKUP_NAME = Symbol('parsed-markup-name')

/**
 * Attribute implementation
 */
class AttrImpl implements Attr {
  readonly name!: string
  value: string

  constructor(name: string, value: string) {
    Object.defineProperty(this, 'name', {
      value: name,
      enumerable: true,
      writable: false,
      configurable: false,
    })
    this.value = value
  }
}

/**
 * NamedNodeMap implementation (collection of attributes)
 */
class NamedNodeMapImpl implements NamedNodeMap {
  readonly #attrs = new Map<string, Attr>()
  #indexedAttrs: Attr[] | null = null
  readonly #caseInsensitive: boolean

  constructor(caseInsensitive: boolean) {
    this.#caseInsensitive = caseInsensitive
  }

  get length(): number {
    return this.#attrs.size
  }

  item(index: number): Attr | null {
    if (!this.#indexedAttrs) this.#indexedAttrs = Array.from(this.#attrs.values())
    return this.#indexedAttrs[index] ?? null
  }

  getNamedItem(name: string): Attr | null {
    return this.#attrs.get(this.#normalizeName(name)) ?? null
  }

  setNamedItem(attr: Attr): Attr | null {
    const name = this.#normalizeName(attr.name)
    validateMarkupName(name)
    const oldAttr = this.#attrs.get(name) ?? null
    this.#attrs.set(name, new AttrImpl(name, attr.value))
    this.#indexedAttrs = null
    return oldAttr
  }

  setAttributeValue(name: string, value: string): void {
    this.#storeValue(name, value, true)
  }

  setParsedValue(name: string, value: string): void {
    this.#storeValue(name, value, false)
  }

  #storeValue(rawName: string, value: string, validate: boolean): Attr | null {
    const name = this.#normalizeName(rawName)
    if (validate) validateMarkupName(name)
    const oldAttr = this.#attrs.get(name) ?? null
    this.#attrs.set(name, new AttrImpl(name, value))
    this.#indexedAttrs = null
    return oldAttr
  }

  removeNamedItem(name: string): Attr | null {
    const normalizedName = this.#normalizeName(name)
    const attr = this.#attrs.get(normalizedName) ?? null
    if (attr) {
      this.#attrs.delete(normalizedName)
      this.#indexedAttrs = null
    }
    return attr
  }

  [index: number]: Attr

  // Make it iterable
  *[Symbol.iterator]() {
    yield* this.#attrs.values()
  }

  readStoredAttributes(): IterableIterator<Attr> {
    return this.#attrs.values()
  }

  #normalizeName(name: string): string {
    return this.#caseInsensitive ? asciiLowercase(name) : name
  }
}

const readStoredAttributes = NamedNodeMapImpl.prototype.readStoredAttributes
const setAttributeValue = NamedNodeMapImpl.prototype.setAttributeValue
const setParsedValue = NamedNodeMapImpl.prototype.setParsedValue
Object.freeze(NamedNodeMapImpl.prototype)

function createNamedNodeMapView(attributes: NamedNodeMapImpl): NamedNodeMap {
  let boundMethods: Map<PropertyKey, {
    source: (...args: unknown[]) => unknown
    bound: (...args: unknown[]) => unknown
  }> | null = null
  const view = new Proxy(attributes, {
    get(target, property) {
      if (typeof property === 'string' && /^(0|[1-9]\d*)$/.test(property)) {
        return target.item(Number(property))
      }
      if (
        property === 'readStoredAttributes' ||
        property === 'setAttributeValue' ||
        property === 'setParsedValue'
      ) {
        return undefined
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
  return view
}

/**
 * Element class
 */
export class Element extends Node implements IElement {
  static readonly #canonicalElementOps: CanonicalElementOps = Object.freeze({
    getMetadataField: (element: object, field: number): string | undefined => {
      if (typeof element !== 'object' || element === null || !(#tagName in element)) {
        return undefined
      }
      const target = element as Element
      if (field === ElementMetadataField.TAG_NAME) return target.#tagName
      if (field === ElementMetadataField.LOCAL_NAME) return target.#localName
      return target.#namespaceURI
    },
    setParsedAttribute: (element: object, name: string, value: string): void => {
      if (typeof element !== 'object' || element === null || !(#tagName in element)) {
        throw new TypeError('Missing canonical attribute storage')
      }
      const target = element as Element
      if (target.#attributes) {
        setParsedValue.call(target.#attributes, name, value)
        return
      }
      const key = target.#namespaceURI === HTML_NAMESPACE ? asciiLowercase(name) : name
      const map = target.#attrValues ?? (target.#attrValues = new Map())
      map.set(key, value)
    },
    hasStoredAttribute: (element: object, name: string): boolean => {
      if (typeof element !== 'object' || element === null || !(#tagName in element)) {
        return false
      }
      const target = element as Element
      if (target.#attributes) {
        return target.#attributes.getNamedItem(name) !== null
      }
      if (!target.#attrValues) return false
      const key = target.#namespaceURI === HTML_NAMESPACE ? asciiLowercase(name) : name
      return target.#attrValues.has(key)
    },
    getStoredAttributeCount: (element: object): number => {
      if (typeof element !== 'object' || element === null || !(#tagName in element)) {
        return 0
      }
      const target = element as Element
      if (target.#attributes) return target.#attributes.length
      return target.#attrValues ? target.#attrValues.size : 0
    },
    getParsedAttrList: (element: object): Array<{ name: string; value: string }> => {
      if (typeof element !== 'object' || element === null || !(#tagName in element)) {
        return []
      }
      const target = element as Element
      const list: Array<{ name: string; value: string }> = []
      if (target.#attributes) {
        for (const attr of readStoredAttributes.call(target.#attributes)) {
          list.push({ name: attr.name, value: attr.value })
        }
      } else if (target.#attrValues) {
        for (const [name, value] of target.#attrValues) {
          list.push({ name, value })
        }
      }
      return list
    },
    populateSerializationState: (
      element: object,
      state: CanonicalElementSerializationState
    ): boolean => {
      if (typeof element !== 'object' || element === null || !(#tagName in element)) {
        return false
      }
      const target = element as Element
      state.tagName = target.#tagName
      state.localName = target.#localName
      state.namespaceURI = target.#namespaceURI
      if (target.#attributes) {
        state.attrMap = null
        state.attributes = target.#attributes.length > 0
          ? readStoredAttributes.call(target.#attributes)
          : null
      } else {
        state.attrMap = target.#attrValues
        state.attributes = null
      }
      return true
    },
  })

  static {
    registerCanonicalElementOps(Element.#canonicalElementOps)
  }

  readonly #tagName!: string
  readonly #localName!: string
  readonly #namespaceURI!: string
  #attrValues: Map<string, string> | null = null
  #attributes: NamedNodeMapImpl | null = null
  #attributesView: NamedNodeMap | null = null

  constructor(
    tagName: string,
    namespaceURI: string = HTML_NAMESPACE,
    parsedName?: typeof PARSED_MARKUP_NAME
  ) {
    let normalizedTagName: string
    let localName: string

    if (namespaceURI === HTML_NAMESPACE) {
      const commonUpper =
        typeof tagName === 'string' ? COMMON_HTML_TAG_UPPER[tagName] : undefined
      if (commonUpper !== undefined) {
        normalizedTagName = commonUpper
        localName = tagName
      } else {
        if (
          new.target === Element &&
          parsedName !== PARSED_MARKUP_NAME &&
          tagName.length === 8 &&
          asciiLowercase(tagName) === 'template'
        ) {
          return new HTMLTemplateElement()
        }
        if (parsedName !== PARSED_MARKUP_NAME) validateMarkupName(tagName)
        normalizedTagName = asciiUppercase(tagName)
        localName = asciiLowercase(tagName)
      }
    } else {
      if (parsedName !== PARSED_MARKUP_NAME) validateMarkupName(tagName)
      normalizedTagName = tagName
      localName = tagName
    }

    super(NodeType.ELEMENT_NODE, normalizedTagName, null)
    this.#tagName = normalizedTagName
    this.#localName = localName
    this.#namespaceURI = namespaceURI
    registerConcreteNode(this)
  }

  get tagName(): string {
    return this.#tagName
  }

  get localName(): string {
    return this.#localName
  }

  get namespaceURI(): string {
    return this.#namespaceURI
  }

  #getOrCreateAttributeStorage(): NamedNodeMapImpl {
    if (!this.#attributes) {
      const storage = new NamedNodeMapImpl(this.#namespaceURI === HTML_NAMESPACE)
      if (this.#attrValues) {
        for (const [name, value] of this.#attrValues) {
          setParsedValue.call(storage, name, value)
        }
        this.#attrValues = null
      }
      Object.freeze(storage)
      this.#attributes = storage
    }
    return this.#attributes
  }

  get attributes(): NamedNodeMap {
    const attributes = this.#getOrCreateAttributeStorage()
    if (!this.#attributesView) {
      this.#attributesView = createNamedNodeMapView(attributes)
    }
    return this.#attributesView
  }

  get innerHTML(): string {
    // Import serializer dynamically to avoid circular dependency
    return serializeChildren(this)
  }

  set innerHTML(html: string) {
    // This focused DOM does not implement fragment parsing for assignment.
    this.textContent = html
  }

  getAttribute(name: string): string | null {
    if (this.#attributes) {
      const attr = this.#attributes.getNamedItem(name)
      return attr ? attr.value : null
    }
    if (!this.#attrValues) return null
    const key = this.#namespaceURI === HTML_NAMESPACE ? asciiLowercase(name) : name
    if (!this.#attrValues.has(key)) return null
    return this.#attrValues.get(key)!
  }

  setAttribute(name: string, value: string): void {
    if (this.#attributes) {
      setAttributeValue.call(this.#attributes, name, value)
      return
    }
    const key = this.#namespaceURI === HTML_NAMESPACE ? asciiLowercase(name) : name
    validateMarkupName(key)
    const map = this.#attrValues ?? (this.#attrValues = new Map())
    map.set(key, value)
  }

  removeAttribute(name: string): void {
    if (this.#attributes) {
      this.#attributes.removeNamedItem(name)
      return
    }
    if (!this.#attrValues) return
    const key = this.#namespaceURI === HTML_NAMESPACE ? asciiLowercase(name) : name
    this.#attrValues.delete(key)
  }

  hasAttribute(name: string): boolean {
    if (this.#attributes) {
      return this.#attributes.getNamedItem(name) !== null
    }
    if (!this.#attrValues) return false
    const key = this.#namespaceURI === HTML_NAMESPACE ? asciiLowercase(name) : name
    return this.#attrValues.has(key)
  }

  remove(): void {
    removeCanonicalNode(this)
  }

  replaceWith(...nodes: (Node | string)[]): void {
    if (!getCanonicalParentNode<Node>(this)) return
    const normalizedNodes = nodes.map(node => {
      if (typeof node !== 'string') assertCanonicalNode(node, 'node')
      return typeof node === 'string' ? new Text(node) : node
    })
    replaceCanonicalNodeWithNodes(this, normalizedNodes)
  }

  protected override cloneShallow(): Element {
    const clone = createParsedElement(this.#localName, this.#namespaceURI)
    if (this.#attrValues && this.#attrValues.size > 0) {
      const copied = new Map<string, string>()
      for (const [name, value] of this.#attrValues) {
        if (typeof name !== 'string' || typeof value !== 'string') {
          throw new TypeError('Parsed attributes require string names and values')
        }
        copied.set(name, value)
      }
      clone.#attrValues = copied
    } else if (this.#attributes && this.#attributes.length > 0) {
      const copied = new Map<string, string>()
      for (const attribute of readStoredAttributes.call(this.#attributes)) {
        const name = attribute.name
        const value = attribute.value
        if (typeof name !== 'string' || typeof value !== 'string') {
          throw new TypeError('Parsed attributes require string names and values')
        }
        copied.set(name, value)
      }
      clone.#attrValues = copied
    }
    return clone
  }

  protected override createTextContentNode(value: string): Text {
    return new Text(value)
  }
}

/** HTML template element whose children live in an inert content fragment. */
export class HTMLTemplateElement extends Element implements IHTMLTemplateElement {
  static readonly #canonicalTemplateOps: CanonicalTemplateOps = Object.freeze({
    getContent: (element: object): DocumentFragment | undefined =>
      typeof element === 'object' && element !== null && #content in element
        ? (element as HTMLTemplateElement).#content
        : undefined,
    setContent: (element: object, content: Node): void => {
      if (typeof element !== 'object' || element === null || !(#content in element)) return
      const target = element as HTMLTemplateElement
      if (target.#content === content) return
      setCanonicalTemplateHost(target.#content, null)
      target.#content = content as DocumentFragment
      setCanonicalTemplateHost(content, target)
    },
  })

  static {
    registerCanonicalTemplateOps(HTMLTemplateElement.#canonicalTemplateOps)
  }

  #content: DocumentFragment

  constructor() {
    super('template', HTML_NAMESPACE, PARSED_MARKUP_NAME)
    this.#content = new DocumentFragment()
    registerTemplateContent(this, this.#content)
  }

  get content(): DocumentFragment {
    return this.#content
  }

  override get innerHTML(): string {
    return serializeChildren(this.#content)
  }

  override set innerHTML(html: string) {
    this.#content.textContent = html
  }
}

/** Internal parser path for HTML names that the tokenizer has already delimited safely. */
export function createParsedElement(tagName: string, namespaceURI: string): Element {
  if (namespaceURI === HTML_NAMESPACE && tagName === 'template') {
    return new HTMLTemplateElement()
  }
  return new Element(tagName, namespaceURI, PARSED_MARKUP_NAME)
}

/** Public document factory that returns the specialized HTML template class. */
export function createHTMLElement(tagName: string): Element {
  return tagName.length === 8 && asciiLowercase(tagName) === 'template'
    ? new HTMLTemplateElement()
    : new Element(tagName)
}

/** Internal parser path for attribute names already delimited by the HTML tokenizer. */
export function setParsedAttribute(element: Element, name: string, value: string): void {
  setCanonicalParsedAttribute(element, name, value)
}
