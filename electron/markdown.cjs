'use strict'
const MarkdownIt = require('markdown-it')
const { parseFragment } = require('parse5')
const allowed = new Set(
  'p br strong b em i u s del mark sub sup kbd h1 h2 h3 h4 h5 h6 ul ol li blockquote pre code hr table thead tbody tfoot tr th td a'.split(
    ' ',
  ),
)
const blocked = new Set(
  'script style iframe object embed svg math template form input button textarea select video audio source link meta base noscript'.split(
    ' ',
  ),
)
const voids = new Set(['br', 'hr'])
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
function validLink(value) {
  try {
    const u = new URL(value)
    return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password
  } catch {
    return false
  }
}
// Parse first, then emit only known elements and attributes. Imported HTML and
// model output cannot introduce images, scripts, styles, embeds or local URLs.
function clean(node) {
  if (node.nodeName === '#text') return escape(node.value)
  if (node.nodeName === '#comment') return ''
  const tag = node.tagName
  if (blocked.has(tag)) return ''
  const attrs = Object.fromEntries((node.attrs || []).map((a) => [a.name, a.value]))
  if (tag === 'img') return escape(attrs.alt || '이미지')
  const children = (node.childNodes || []).map(clean).join('')
  if (!allowed.has(tag)) return children
  let attributes = ''
  if (tag === 'a') {
    if (!validLink(attrs.href)) return children
    attributes = ` href="${escape(attrs.href)}" rel="noopener noreferrer" draggable="false"`
    if (attrs.title) attributes += ` title="${escape(attrs.title)}"`
  }
  if (tag === 'ol' && /^\d{1,6}$/.test(attrs.start || '')) attributes = ` start="${attrs.start}"`
  if (tag === 'td' || tag === 'th')
    for (const key of ['colspan', 'rowspan'])
      if (/^[1-9]\d?$/.test(attrs[key] || '')) attributes += ` ${key}="${attrs[key]}"`
  return `<${tag}${attributes}>` + (voids.has(tag) ? '' : children + `</${tag}>`)
}
const md = new MarkdownIt({ html: true, linkify: true, breaks: true })
md.validateLink = validLink
md.renderer.rules.image = (tokens, i) => escape(tokens[i].content || '이미지')
function renderMarkdown(value) {
  return clean(parseFragment(md.render(String(value || '')))).replace(
    /<li>(<p>)?\[([ xX])\]\s/g,
    (_, p, check) => '<li class="check-item">' + (p || '') + (check === ' ' ? '☐ ' : '☑ '),
  )
}
module.exports = { renderMarkdown, validLink }
