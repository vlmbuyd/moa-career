import { memo, useMemo, useState, type MouseEvent } from 'react'
import { renderMarkdown, validLink } from '../electron/markdown.cjs'
import './markdown.css'

export { renderMarkdown } from '../electron/markdown.cjs'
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
    if (validLink(url)) {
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
