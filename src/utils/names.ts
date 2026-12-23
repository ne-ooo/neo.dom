/**
 * Validate markup names before they are stored in the DOM.
 *
 * This is the XML Name production referenced by the DOM specification. It
 * accepts namespace prefixes and Unicode names while excluding every HTML
 * delimiter, whitespace character, control character, and invalid start.
 */
const NAME_START = ':A-Z_a-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF' +
  '\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F' +
  '\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD' +
  '\\u{10000}-\\u{EFFFF}'
const NAME_CHARACTER = `${NAME_START}\\-.0-9\\u00B7\\u0300-\\u036F\\u203F-\\u2040`
const VALID_MARKUP_NAME = new RegExp(
  `^[${NAME_START}][${NAME_CHARACTER}]*$`,
  'u'
)

/**
 * Common lowercase HTML tag names mapped to their canonical uppercase tagName.
 * Excludes "template" so template elements always route to HTMLTemplateElement.
 */
export const COMMON_HTML_TAG_UPPER: Readonly<Record<string, string>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, string>, {
    a: 'A',
    abbr: 'ABBR',
    article: 'ARTICLE',
    aside: 'ASIDE',
    b: 'B',
    body: 'BODY',
    br: 'BR',
    button: 'BUTTON',
    caption: 'CAPTION',
    code: 'CODE',
    col: 'COL',
    colgroup: 'COLGROUP',
    dd: 'DD',
    details: 'DETAILS',
    div: 'DIV',
    dl: 'DL',
    dt: 'DT',
    em: 'EM',
    figcaption: 'FIGCAPTION',
    figure: 'FIGURE',
    footer: 'FOOTER',
    form: 'FORM',
    frame: 'FRAME',
    frameset: 'FRAMESET',
    h1: 'H1',
    h2: 'H2',
    h3: 'H3',
    h4: 'H4',
    h5: 'H5',
    h6: 'H6',
    head: 'HEAD',
    header: 'HEADER',
    hr: 'HR',
    html: 'HTML',
    i: 'I',
    iframe: 'IFRAME',
    img: 'IMG',
    input: 'INPUT',
    label: 'LABEL',
    li: 'LI',
    link: 'LINK',
    main: 'MAIN',
    meta: 'META',
    nav: 'NAV',
    ol: 'OL',
    option: 'OPTION',
    p: 'P',
    pre: 'PRE',
    script: 'SCRIPT',
    section: 'SECTION',
    select: 'SELECT',
    small: 'SMALL',
    source: 'SOURCE',
    span: 'SPAN',
    strong: 'STRONG',
    style: 'STYLE',
    summary: 'SUMMARY',
    table: 'TABLE',
    tbody: 'TBODY',
    td: 'TD',
    textarea: 'TEXTAREA',
    tfoot: 'TFOOT',
    th: 'TH',
    thead: 'THEAD',
    title: 'TITLE',
    tr: 'TR',
    u: 'U',
    ul: 'UL',
  })
)

const stringValueOf = String.prototype.valueOf

function unwrapBoxedString(value: unknown): string {
  stringValueOf.call(value)
  return `${value}`
}

/** Apply HTML's ASCII-only lowercase conversion without changing Unicode text. */
export function asciiLowercase(value: string): string {
  if (typeof value !== 'string') {
    value = unwrapBoxedString(value)
  }
  const length = value.length
  for (let index = 0; index < length; index++) {
    const code = value.charCodeAt(index)
    if (code >= 65 && code <= 90) {
      let result = value.slice(0, index) + String.fromCharCode(code + 32)
      let last = index + 1
      for (let cursor = last; cursor < length; cursor++) {
        const next = value.charCodeAt(cursor)
        if (next >= 65 && next <= 90) {
          result += value.slice(last, cursor) + String.fromCharCode(next + 32)
          last = cursor + 1
        }
      }
      return last < length ? result + value.slice(last) : result
    }
  }
  return value
}

/** Apply HTML's ASCII-only uppercase conversion without changing Unicode text. */
export function asciiUppercase(value: string): string {
  if (typeof value !== 'string') {
    value = unwrapBoxedString(value)
  }
  const length = value.length
  for (let index = 0; index < length; index++) {
    const code = value.charCodeAt(index)
    if (code >= 97 && code <= 122) {
      let result = value.slice(0, index) + String.fromCharCode(code - 32)
      let last = index + 1
      for (let cursor = last; cursor < length; cursor++) {
        const next = value.charCodeAt(cursor)
        if (next >= 97 && next <= 122) {
          result += value.slice(last, cursor) + String.fromCharCode(next - 32)
          last = cursor + 1
        }
      }
      return last < length ? result + value.slice(last) : result
    }
  }
  return value
}

export function validateMarkupName(name: string): void {
  if (typeof name !== 'string') {
    if (!VALID_MARKUP_NAME.test(name)) throwInvalidMarkupName(name)
    return
  }
  const length = name.length
  if (length === 0) {
    throwInvalidMarkupName(name)
  }

  const first = name.charCodeAt(0)
  if (first >= 128) {
    if (!VALID_MARKUP_NAME.test(name)) throwInvalidMarkupName(name)
    return
  }

  if (
    !(
      (first >= 97 && first <= 122) ||
      (first >= 65 && first <= 90) ||
      first === 95 ||
      first === 58
    )
  ) {
    throwInvalidMarkupName(name)
  }

  for (let index = 1; index < length; index++) {
    const code = name.charCodeAt(index)
    if (code >= 128) {
      if (!VALID_MARKUP_NAME.test(name)) throwInvalidMarkupName(name)
      return
    }
    if (
      !(
        (code >= 97 && code <= 122) ||
        (code >= 65 && code <= 90) ||
        (code >= 48 && code <= 57) ||
        code === 45 ||
        code === 46 ||
        code === 95 ||
        code === 58
      )
    ) {
      throwInvalidMarkupName(name)
    }
  }
}

function throwInvalidMarkupName(name: string): never {
  const error = new Error(`InvalidCharacterError: "${name}" is not a valid markup name`)
  error.name = 'InvalidCharacterError'
  throw error
}
