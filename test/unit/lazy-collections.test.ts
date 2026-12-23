import vm from 'node:vm'
import { describe, expect, it } from 'vitest'
import { Document, Element, Node, NodeFilter, NodeIterator, NodeType, Text } from '../../src/index.js'
import { escapeAttr, escapeHTML, serializeChildren, serializeElement, serializeNode } from '../../src/utils/serializer.js'
import { asciiLowercase, asciiUppercase } from '../../src/utils/names.js'

describe('lazy DOM collections', () => {
  it('creates one live NodeList only when childNodes is read', () => {
    const parent = new Element('div')
    const child = new Text('value')
    parent.appendChild(child)

    expect(Reflect.get(parent, '_childNodesList')).toBeUndefined()
    expect(Reflect.get(child, '_childNodesList')).toBeUndefined()

    const children = parent.childNodes
    expect(children.item(0)).toBe(child)
    expect(parent.childNodes).toBe(children)
    expect(Reflect.get(child, '_childNodesList')).toBeUndefined()
  })

  it('rejects numeric writes to a live NodeList', () => {
    const parent = new Element('div')
    const child = new Text('value')
    const replacement = new Text('replacement')
    parent.appendChild(child)
    const children = parent.childNodes

    expect(Reflect.set(children, '0', replacement)).toBe(false)
    expect(children[0]).toBe(child)
    expect(parent.firstChild).toBe(child)
    expect(replacement.parentNode).toBeNull()
  })

  it('does not create an attribute collection for empty reads or cloning', () => {
    const element = new Element('div')

    expect(element.getAttribute('missing')).toBeNull()
    expect(element.hasAttribute('missing')).toBe(false)
    element.removeAttribute('missing')
    const clone = element.cloneNode() as Element

    expect(Reflect.get(element, '_attributes')).toBeUndefined()
    expect(Reflect.get(clone, '_attributes')).toBeUndefined()

    const attributes = element.attributes
    expect(attributes.length).toBe(0)
    expect(element.attributes).toBe(attributes)
  })

  it('serializes without materializing child or attribute collections', () => {
    const root = new Element('div')
    const children = Array.from({ length: 100 }, () => new Element('i'))
    for (const child of children) root.appendChild(child)

    expect(serializeElement(root)).toBe(`<div>${'<i></i>'.repeat(children.length)}</div>`)
    expect(Reflect.get(root, '_childNodesList')).toBeUndefined()
    expect(Reflect.get(root, '_attributes')).toBeUndefined()
    for (const child of children) {
      expect(Reflect.get(child, '_childNodesList')).toBeUndefined()
      expect(Reflect.get(child, '_attributes')).toBeUndefined()
    }
  })

  it('migrates lazy attribute values cleanly when attributes collection is materialized', () => {
    const htmlEl = new Element('div')
    htmlEl.setAttribute('ID', 'one')
    htmlEl.setAttribute('data-x', 'two')
    expect(htmlEl.getAttribute('id')).toBe('one')
    expect(htmlEl.hasAttribute('ID')).toBe(true)
    expect(serializeElement(htmlEl)).toBe('<div id="one" data-x="two"></div>')

    const cloneBefore = htmlEl.cloneNode(false) as Element
    expect(cloneBefore.getAttribute('id')).toBe('one')
    expect(cloneBefore.getAttribute('data-x')).toBe('two')

    const attrs = htmlEl.attributes
    expect(attrs.length).toBe(2)
    expect(attrs.item(0)?.name).toBe('id')
    expect(attrs.item(0)?.value).toBe('one')
    attrs.item(0)!.value = 'mutated'
    expect(htmlEl.getAttribute('id')).toBe('mutated')
    expect(serializeElement(htmlEl)).toBe('<div id="mutated" data-x="two"></div>')

    htmlEl.setAttribute('DATA-X', 'updated')
    expect(htmlEl.getAttribute('data-x')).toBe('updated')
    htmlEl.removeAttribute('id')
    expect(htmlEl.hasAttribute('id')).toBe(false)
    expect(attrs.length).toBe(1)

    const cloneAfter = htmlEl.cloneNode(false) as Element
    expect(cloneAfter.getAttribute('data-x')).toBe('updated')
    expect(cloneAfter.attributes.length).toBe(1)

    const svgEl = new Element('svg', 'http://www.w3.org/2000/svg')
    svgEl.setAttribute('viewBox', '0 0 10 10')
    expect(svgEl.getAttribute('viewBox')).toBe('0 0 10 10')
    expect(svgEl.getAttribute('viewbox')).toBeNull()
    expect(svgEl.attributes.getNamedItem('viewBox')?.value).toBe('0 0 10 10')
    expect(svgEl.attributes.getNamedItem('viewbox')).toBeNull()
  })

  it('rejects null and non-canonical nodes safely during serialization', () => {
    expect(() => serializeNode(null as never)).toThrow('non-canonical')
    expect(() => serializeNode(123 as never)).toThrow('non-canonical')
    expect(serializeChildren(null as never)).toBe('')
    expect(serializeChildren({} as never)).toBe('')
  })

  it('rejects non-string values in escaping, text, attributes, and element tag names', () => {
    const err = new Error('<img src=x onerror=alert(1)>')
    expect(() => escapeHTML(err as never)).toThrow(TypeError)
    expect(() => escapeAttr(err as never)).toThrow(TypeError)
    expect(escapeHTML(new String('<a>') as never)).toBe('&lt;a&gt;')
    expect(escapeAttr(new String('"a"') as never)).toBe('&quot;a&quot;')

    const textHost = new Element('div')
    textHost.textContent = err as never
    expect(() => textHost.innerHTML).toThrow(TypeError)

    const lazyAttrHost = new Element('div')
    lazyAttrHost.setAttribute('title', err as never)
    expect(() => serializeElement(lazyAttrHost)).toThrow(TypeError)

    const matAttrHost = new Element('div')
    void matAttrHost.attributes
    matAttrHost.setAttribute('title', err as never)
    expect(() => serializeElement(matAttrHost)).toThrow(TypeError)

    expect(() => new Element(['div'] as never)).toThrow(TypeError)
    const doc = new Document()
    expect(() => doc.createElement(['p'] as never)).toThrow(TypeError)

    const boxedVoid = new Element(new String('br') as never)
    expect(boxedVoid.localName).toBe('br')
    expect(serializeElement(boxedVoid)).toBe('<br>')

    // Cross-realm boxed strings, overridden valueOf(), and String subclasses with custom toString()
    const crossRealm = vm.runInNewContext("new String('<A>')")
    expect(escapeHTML(crossRealm)).toBe('&lt;A&gt;')
    expect(escapeAttr(crossRealm)).toBe('&lt;A&gt;')
    expect(asciiLowercase(crossRealm)).toBe('<a>')
    expect(asciiUppercase(crossRealm)).toBe('<A>')

    const badValueOf = Object.assign(new String('<b>'), {
      valueOf: () => ({ length: 0, toString: () => '<img>' }),
    })
    expect(escapeHTML(badValueOf as never)).toBe('&lt;b&gt;')
    expect(escapeAttr(badValueOf as never)).toBe('&lt;b&gt;')
    expect(asciiUppercase(badValueOf as never)).toBe('<B>')

    class CustomString extends String {
      override toString(): string {
        return 'T<'
      }
    }
    const customStr = new CustomString('raw<')
    expect(escapeHTML(customStr as never)).toBe('T&lt;')
    expect(escapeAttr(customStr as never)).toBe('T&lt;')
    expect(asciiLowercase(customStr as never)).toBe('t<')
  })

  it('preserves DOM validation for overridden cloneShallow, insertBefore, replaceWith, attributes, and NodeIterator filter receiver', () => {
    // Overridden cloneShallow returning an attached node or self must stay valid
    const otherParent = new Element('section')
    const attached = new Element('b')
    otherParent.appendChild(attached)

    class AttachedCloneElement extends Element {
      protected override cloneShallow(): Element {
        return attached
      }
    }
    const parent = new Element('div')
    parent.appendChild(new AttachedCloneElement('span'))
    const cloned = parent.cloneNode(true)
    expect(otherParent.childNodes.length).toBe(0)
    expect(cloned.firstChild).toBe(attached)
    expect(attached.parentNode).toBe(cloned)

    const shared = new Element('div')
    class SelfCycleElement extends Element {
      protected override cloneShallow(): Element {
        return shared
      }
    }
    const cyclic = new SelfCycleElement('div')
    cyclic.appendChild(new SelfCycleElement('span'))
    expect(() => cyclic.cloneNode(true)).toThrow('HierarchyRequestError')

    class BaseNodeCloneElement extends Element {
      protected override cloneShallow(): Node {
        return new Node(NodeType.ELEMENT_NODE, 'FORGED')
      }
    }
    const baseParent = new Element('div')
    baseParent.appendChild(new BaseNodeCloneElement('span'))
    expect(() => baseParent.cloneNode(true)).toThrow('concrete neo.dom node')

    // insertBefore rejects falsy non-null reference nodes
    const host = new Element('div')
    const child = new Element('span')
    for (const badRef of [undefined, false, 0, '', Number.NaN]) {
      expect(() => host.insertBefore(child, badRef as never)).toThrow('Reference node not found')
    }
    expect(host.childNodes.length).toBe(0)

    // replaceWith rejects Object.create(Element.prototype) with canonical message
    const target = new Element('p')
    host.appendChild(target)
    const fake = Object.create(Element.prototype)
    expect(() => target.replaceWith(fake)).toThrow('concrete neo.dom node')

    // setNamedItem reads attr.name and validates before reading attr.value
    const order: string[] = []
    expect(() =>
      host.attributes.setNamedItem({
        get name() {
          order.push('name')
          return 'bad name'
        },
        get value() {
          order.push('value')
          return 'x'
        },
      })
    ).toThrow('InvalidCharacterError')
    expect(order).toEqual(['name'])

    // undefined attribute value reads identically before and after .attributes materialization
    const attrHost = new Element('div')
    attrHost.setAttribute('data-undef', undefined as never)
    expect(attrHost.getAttribute('data-undef')).toBeUndefined()
    void attrHost.attributes
    expect(attrHost.getAttribute('data-undef')).toBeUndefined()

    // single-text-child textContent coerces non-string values to string
    const numHost = new Element('div')
    numHost.appendChild(new Text(5 as never))
    expect(numHost.textContent).toBe('5')

    // Overridden appendChild on a custom clone target still runs during deep cloning
    let appendCalls = 0
    class CountingElement extends Element {
      override appendChild(child: Node): Node {
        appendCalls++
        return super.appendChild(child)
      }
      protected override cloneShallow(): Element {
        return new CountingElement(this.localName)
      }
    }
    const countingRoot = new CountingElement('div')
    countingRoot.appendChild(new Element('span'))
    countingRoot.appendChild(new Element('em'))
    appendCalls = 0
    const countingClone = countingRoot.cloneNode(true)
    expect(appendCalls).toBe(2)
    expect(countingClone.childNodes.length).toBe(2)

    // Overridden appendChild getter on a custom clone target is read once per child
    let appendGetterReads = 0
    let customAppendCalls = 0
    class GetterAppendElement extends Element {
      protected override cloneShallow(): Element {
        const clone = new GetterAppendElement(this.localName)
        Object.defineProperty(clone, 'appendChild', {
          configurable: true,
          get() {
            appendGetterReads++
            return function (this: Element, child: Node): Node {
              customAppendCalls++
              return Node.prototype.appendChild.call(this, child)
            }
          },
        })
        return clone
      }
    }
    const getterRoot = new GetterAppendElement('div')
    getterRoot.appendChild(new Element('span'))
    getterRoot.appendChild(new Element('em'))
    appendGetterReads = 0
    customAppendCalls = 0
    const getterClone = getterRoot.cloneNode(true)
    expect(appendGetterReads).toBe(2)
    expect(customAppendCalls).toBe(2)
    expect(getterClone.childNodes.length).toBe(2)

    // Cloning an element with a non-string attribute value rejects both lazily and after materialization,
    // and reads each materialized attribute.value once.
    const nonStrAttrEl = new Element('div')
    nonStrAttrEl.setAttribute('data-n', 5 as never)
    expect(() => nonStrAttrEl.cloneNode()).toThrow(TypeError)
    void nonStrAttrEl.attributes
    expect(() => nonStrAttrEl.cloneNode()).toThrow(TypeError)

    const getterAttrEl = new Element('div')
    getterAttrEl.setAttribute('data-g', 'initial')
    const attrItem = getterAttrEl.attributes.item(0)!
    let attrReads = 0
    Object.defineProperty(attrItem, 'value', {
      configurable: true,
      get() {
        attrReads++
        return attrReads === 1 ? 'first' : (42 as never)
      },
    })
    const clonedGetterAttr = getterAttrEl.cloneNode() as Element
    expect(attrReads).toBe(1)
    expect(clonedGetterAttr.getAttribute('data-g')).toBe('first')

    // NodeIterator preserves `this === iterator` even when filter.call is null
    const iterRoot = new Element('div')
    iterRoot.appendChild(new Element('p'))
    const receivers: unknown[] = []
    const filterFn = Object.assign(
      function (this: unknown) {
        receivers.push(this)
        return NodeFilter.FILTER_ACCEPT
      },
      { call: null }
    )
    const iterator = new NodeIterator(iterRoot, NodeFilter.SHOW_ELEMENT, filterFn)
    expect(iterator.nextNode()).toBe(iterRoot)
    expect(iterator.nextNode()?.nodeName).toBe('P')
    expect(iterator.previousNode()?.nodeName).toBe('P')
    expect(receivers.every(r => r === iterator)).toBe(true)
  })
})
