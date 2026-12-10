import { memo, useMemo, useState, type MouseEvent } from 'react'
import MarkdownIt from 'markdown-it'
import './markdown.css'

// Raw HTML and remote images are intentionally inert, including in AI output.
// Keep the corresponding PDF rules in electron/documents.cjs in sync.
const md = new MarkdownIt({ html: false, linkify: true, breaks: true })
md.validateLink = (value) => {
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
  } catch {
    return false
  }
}
md.renderer.rules.image = (tokens, i) => md.utils.escapeHtml(tokens[i].content || '이미지')
md.renderer.rules.link_open = (tokens, i, options, _env, renderer) => {
  tokens[i].attrSet('rel', 'noopener noreferrer')
  tokens[i].attrSet('draggable', 'false')
  return renderer.renderToken(tokens, i, options)
}
export function renderMarkdown(text: string) {
  return md
    .render(text)
    .replace(
      /<li>(<p>)?\[([ xX])\]\s/g,
      (_, p, check) => '<li class="check-item">' + (p || '') + (check === ' ' ? '☐ ' : '☑ '),
    )
}
export default memo(function Markdown({ text, className = '' }: { text: string; className?: string }) {
  const html = useMemo(() => renderMarkdown(text), [text])
  const [error, setError] = useState(false)
  const open = (e: MouseEvent<HTMLElement>) => {
    const link = (e.target as Element).closest('a')
    if (!link) return
    e.preventDefault()
    e.stopPropagation()
    if (e.type === 'auxclick' && e.button !== 1) return
    const url = link.getAttribute('href') || ''
    if (md.validateLink(url)) {
      setError(false)
      window.moa.call('open', { url }).catch(() => setError(true))
    }
  }
  return (
    <>
      <div
        className={'moa-markdown ' + className}
        onClick={open}
        onAuxClick={open}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {error && <small role="alert">링크를 열지 못했어요. 주소를 확인해 주세요.</small>}
    </>
  )
})
