'use strict'
const { parseFragment } = require('parse5')

// Only text, presentational markup and explicit public links can reach the Markdown renderer.
const skip = new Set(
  'script style noscript template iframe object embed canvas svg math button select textarea nav footer head title'.split(
    ' ',
  ),
)
const blocks = new Set(
  'p div section main article header figure figcaption address dl dt dd table tr aside'.split(' '),
)
const attr = (node, key) => node.attrs?.find((a) => a.name === key)?.value
const tidy = (s) =>
  s
    .replace(/ *\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
const paragraph = (s) => (s.trim() ? '\n\n' + s.trim() + '\n\n' : '')
const literal = (s) =>
  s
    .replace(/&(?=(?:[a-z]+|#\d+|#x[\da-f]+);)/gi, '&amp;')
    .replace(/[\\`*_[\]~|<>]/g, '\\$&')
    .replace(/^( *)([#+=-])(?=[#+= -]|$)/gm, '$1\\$2')
    .replace(/^( *\d{1,9})([.)])(?=\s)/gm, '$1\\$2')
function linkTarget(value, base) {
  if (!value?.trim() || value.trim().startsWith('#')) return ''
  try {
    const url = new URL(value, base)
    if (!['http:', 'https:'].includes(url.protocol) || url.port) return ''
    require('./feeds.cjs').checkURL(url.href.replace(/^http:/, 'https:'))
    return url.href.replace(/\(/g, '%28').replace(/\)/g, '%29')
  } catch {
    return ''
  }
}

function postingMarkdown(raw, base) {
  if (typeof raw !== 'string' || !raw.trim()) return ''
  let html = raw
  // The Greenhouse public API wraps HTML in entities. Unwrap the envelope only,
  // so a literal &lt; inside an already parsed document stays a literal character.
  for (
    let i = 0;
    i < 2 && !/<[a-z][^>]*>/i.test(html) && /&(?:amp;)?(?:lt|#0*60|#x0*3c);\/?[a-z]/i.test(html);
    i++
  )
    html = parseFragment(html)
      .childNodes.map((n) => n.value || '')
      .join('')
  if (!/<[a-z][^>]*>/i.test(html)) {
    return tidy(
      literal(
        parseFragment(html)
          .childNodes.map((n) => n.value || '')
          .join('')
          .replace(/\r\n?/g, '\n'),
      ),
    )
  }
  const root = parseFragment(html)
  function render(node, depth = 0, emphasis = '') {
    if (depth > 96) return ''
    const tag = node.nodeName
    if (tag === '#text') return literal(node.value.replace(/\s+/g, ' '))
    if (
      tag === '#comment' ||
      skip.has(tag) ||
      attr(node, 'hidden') !== undefined ||
      attr(node, 'aria-hidden') === 'true'
    )
      return ''
    const style = attr(node, 'style') || ''
    if (/(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(style)) return ''
    if (tag === 'br') return '\n'
    if (tag === 'hr') return paragraph('---')
    const kids = node.childNodes || []
    if (tag === 'ol' || tag === 'ul') {
      let order = Number.parseInt(attr(node, 'start'), 10) || 1
      const items = []
      for (const li of kids.filter((n) => n.nodeName === 'li')) {
        const body = tidy(render(li, depth + 1, emphasis)).replace(/\n{2,}/g, '\n')
        if (!body) continue
        const marker = tag === 'ol' ? order++ + '. ' : '- '
        items.push(marker + body.replace(/\n/g, '\n' + ' '.repeat(marker.length)))
      }
      return paragraph(items.join('\n'))
    }
    const strong =
      tag === 'strong' || tag === 'b' || /font-weight\s*:\s*(?:bold(?:er)?|[6-9]00)\b/i.test(style)
    const italic = tag === 'em' || tag === 'i' || /font-style\s*:\s*italic\b/i.test(style)
    const mark = strong ? '**' : italic ? '*' : tag === 's' || tag === 'del' ? '~~' : ''
    const text = kids.map((n) => render(n, depth + 1, mark || emphasis)).join('')
    const trim = text.trim()
    if (tag === 'a') {
      const target = linkTarget(attr(node, 'href'), base)
      const label =
        trim ||
        literal(kids.find((n) => n.nodeName === 'img')?.attrs?.find((a) => a.name === 'alt')?.value || '')
      return target && label ? '[' + label.replace(/\n+/g, ' ') + '](' + target + ')' : text
    }
    if (!trim) return text
    if (/^h[1-6]$/.test(tag)) return paragraph('#'.repeat(Number(tag[1])) + ' ' + trim.replace(/\n+/g, ' '))
    if (tag === 'blockquote') return paragraph(tidy(trim).replace(/^/gm, '> '))
    if (tag === 'li' && !['ul', 'ol'].includes(node.parentNode?.nodeName))
      return '\n- ' + tidy(trim).replace(/\n/g, '\n  ') + '\n'
    if (tag === 'th' || tag === 'td') return ' ' + trim + ' '
    const value = mark && mark !== emphasis ? text.replace(trim, () => mark + trim + mark) : text
    return blocks.has(tag) ? paragraph(value) : value
  }
  return tidy(render(root))
}
module.exports = { postingMarkdown }
