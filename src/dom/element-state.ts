import type { Attr, Element, Node } from '../types.js'
import { setCanonicalTemplateHost } from './node-state.js'

export const ElementMetadataField = {
  TAG_NAME: 0,
  LOCAL_NAME: 1,
  NAMESPACE_URI: 2,
} as const

export interface CanonicalElementSerializationState {
  tagName: string
  localName: string
  namespaceURI: string
  attrMap: ReadonlyMap<string, string> | null
  attributes: Iterable<Attr> | null
}

export interface CanonicalElementOps {
  getMetadataField(element: object, field: number): string | undefined
  setParsedAttribute(element: object, name: string, value: string): void
  hasStoredAttribute(element: object, name: string): boolean
  getStoredAttributeCount(element: object): number
  getParsedAttrList(element: object): Array<{ name: string; value: string }>
  populateSerializationState(
    element: object,
    state: CanonicalElementSerializationState
  ): boolean
}

export interface CanonicalTemplateOps {
  getContent(element: object): Node | undefined
  setContent(element: object, content: Node): void
}

let canonicalElementOps: CanonicalElementOps | null = null
let canonicalTemplateOps: CanonicalTemplateOps | null = null

/** Register static private-field Element operations once per module runtime. */
export function registerCanonicalElementOps(ops: CanonicalElementOps): void {
  canonicalElementOps ??= ops
}

/** Register static private-field HTMLTemplateElement operations once per runtime. */
export function registerCanonicalTemplateOps(ops: CanonicalTemplateOps): void {
  canonicalTemplateOps ??= ops
}

/** Access registered canonical Element operations directly for hot internal paths. */
export function getCanonicalElementOps(): CanonicalElementOps {
  return canonicalElementOps!
}

/** Read structural metadata that cannot be shadowed through public properties. */
export function getCanonicalElementMetadataField(
  element: Element,
  field: number
): string | undefined {
  return canonicalElementOps?.getMetadataField(element, field)
}

/** Associate an HTML template with its inert content fragment. */
export function registerTemplateContent(element: Element, content: Node): void {
  setCanonicalTemplateHost(content, element)
}

/** Replace an HTML template's inert content fragment during HTML5 parsing. */
export function setTemplateContentFragment(element: Element, content: Node): void {
  canonicalTemplateOps?.setContent(element, content)
}

/** Read a template's content fragment without consulting shadowable fields. */
export function getTemplateContent(element: Element): Node | undefined {
  return canonicalTemplateOps?.getContent(element)
}

/** Store one tokenizer-delimited attribute through canonical private storage. */
export function setCanonicalParsedAttribute(
  element: Element,
  name: string,
  value: string
): void {
  if (!canonicalElementOps) {
    throw new TypeError('Missing canonical attribute storage')
  }
  canonicalElementOps.setParsedAttribute(element, name, value)
}

/** Populate one reusable serializer record with canonical element state. */
export function populateCanonicalElementSerializationState(
  element: Element,
  state: CanonicalElementSerializationState
): boolean {
  return canonicalElementOps
    ? canonicalElementOps.populateSerializationState(element, state)
    : false
}
