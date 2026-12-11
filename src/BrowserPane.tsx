import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Globe2,
  LoaderCircle,
  RefreshCw,
  Unplug,
  X,
} from 'lucide-react'
import './browser.css'

export type BrowserState = {
  open: boolean
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  error?: string
  notice?: string
}

const minimum = 400
const storageKey = 'moa:browser-width'
const maximum = (viewport: number) => Math.max(minimum, Math.min(860, viewport - 525))
const fit = (value: number, viewport: number) =>
  Math.max(minimum, Math.min(maximum(viewport), Math.round(value)))
const defaultWidth = (viewport: number) => fit(viewport * 0.48, viewport)
const initialWidth = () => {
  try {
    const stored = Number(localStorage.getItem(storageKey))
    if (stored >= minimum && stored <= 860) return stored
  } catch {
    /* A private renderer can run without persistent UI settings. */
  }
  return 0
}
const describe = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    '',
  )

function domain(url: string) {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

export default function BrowserPane() {
  const [state, setState] = useState<BrowserState>()
  const [viewport, setViewport] = useState(window.innerWidth)
  const [preferred, setPreferred] = useState(initialWidth)
  const [dragging, setDragging] = useState(false)
  const [warning, setWarning] = useState('')
  const host = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; width: number } | undefined>(undefined)
  const isOpen = !!state?.open
  const width = preferred ? fit(preferred, viewport) : defaultWidth(viewport)
  const failed = !!state?.error && !state?.loading

  useEffect(() => {
    let alive = true,
      received = false
    const unsubscribe = window.moa.subscribe((msg) => {
      if (!msg?.browser || !alive) return
      received = true
      setState(msg.browser)
      setWarning('')
      if (!msg.browser.open) {
        drag.current = undefined
        setDragging(false)
      }
    })
    // A message emitted after the request may already describe another page.
    window.moa
      .call('browserState')
      .then((value) => {
        if (alive && !received && value?.open) setState(value)
      })
      .catch(() => {})
    return () => {
      alive = false
      unsubscribe()
    }
  }, [])

  useLayoutEffect(() => {
    if (!isOpen) return
    const resize = () => setViewport(window.innerWidth)
    resize()
    window.addEventListener('resize', resize)
    document.body.classList.add('browser-open')
    return () => {
      document.body.classList.remove('browser-open', 'browser-compact')
      document.body.style.removeProperty('--browser-width')
      window.removeEventListener('resize', resize)
    }
  }, [isOpen])

  useLayoutEffect(() => {
    if (!isOpen) return
    document.body.style.setProperty('--browser-width', width + 'px')
    document.body.classList.toggle('browser-compact', viewport - width < 890)
  }, [isOpen, width, viewport])

  useLayoutEffect(() => {
    if (!isOpen || !host.current) return
    const surface = host.current
    let frame = 0,
      last = '',
      alive = true
    // WebContentsView sits above Chromium. Never leave its input surface over a modal.
    const measure = () => {
      frame = 0
      const rect = surface.getBoundingClientRect()
      const covered = Array.from(
        document.querySelectorAll('.overlay,dialog[open],[aria-modal="true"]'),
      ).some((el) => {
        const r = el.getBoundingClientRect()
        return (
          r.width > 0 &&
          r.height > 0 &&
          r.right > rect.left + 1 &&
          r.left < rect.right &&
          r.bottom > rect.top &&
          r.top < rect.bottom
        )
      })
      const x = Math.round(rect.left),
        y = Math.round(rect.top)
      const bounds =
        dragging || failed || covered
          ? { x: 0, y: 0, width: 0, height: 0 }
          : {
              x,
              y,
              width: Math.max(0, Math.round(rect.right) - x),
              height: Math.max(0, Math.round(rect.bottom) - y),
            }
      const key = JSON.stringify(bounds)
      if (key === last) return
      last = key
      window.moa.call('browser', { action: 'bounds', ...bounds }).catch((e) => {
        if (alive) setWarning(describe(e))
      })
    }
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(measure)
    }
    measure()
    const observer = new ResizeObserver(schedule)
    observer.observe(surface)
    const overlays = new MutationObserver(schedule)
    overlays.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open', 'aria-modal', 'hidden', 'class'],
    })
    window.addEventListener('resize', schedule)
    return () => {
      alive = false
      if (frame) window.cancelAnimationFrame(frame)
      observer.disconnect()
      overlays.disconnect()
      window.removeEventListener('resize', schedule)
    }
  }, [isOpen, dragging, failed, state?.url])

  if (!isOpen || !state) return null
  const label = domain(state.url)
  const action = (name: 'back' | 'forward' | 'reload' | 'close' | 'external') => {
    setWarning('')
    window.moa.call('browser', { action: name }).catch((error) => setWarning(describe(error)))
  }
  const remember = (value: number) => {
    setPreferred(value)
    try {
      if (value) localStorage.setItem(storageKey, String(value))
      else localStorage.removeItem(storageKey)
    } catch {
      /* The current window still updates. */
    }
  }
  const startDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id: e.pointerId, x: e.clientX, width }
    setDragging(true)
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== e.pointerId) return
    setPreferred(fit(drag.current.width + drag.current.x - e.clientX, window.innerWidth))
  }
  const release = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== e.pointerId) return
    drag.current = undefined
    setDragging(false)
    remember(width)
  }
  const keyResize = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 60 : 20
    if (e.key === 'ArrowLeft') remember(fit(width + step, viewport))
    else if (e.key === 'ArrowRight') remember(fit(width - step, viewport))
    else if (e.key === 'Home') remember(minimum)
    else if (e.key === 'End') remember(maximum(viewport))
    else if (e.key === 'Enter') remember(0)
    else return
    e.preventDefault()
  }

  return (
    <aside className={'mb-pane' + (dragging ? ' mb-dragging' : '')} aria-label="웹 미리보기">
      <div
        className="mb-divider"
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label="웹 미리보기 너비 조절"
        aria-valuemin={minimum}
        aria-valuemax={maximum(viewport)}
        aria-valuenow={width}
        aria-valuetext={width + '픽셀'}
        title="드래그해서 너비를 조절하고 더블 클릭해서 초기화하세요."
        onPointerDown={startDrag}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onKeyDown={keyResize}
        onDoubleClick={() => remember(0)}
      />
      <div className="mb-tools" role="group" aria-label="웹페이지 탐색">
        <button
          className="icon-btn"
          title="이전 페이지"
          aria-label="이전 페이지"
          disabled={!state.canGoBack}
          onClick={() => action('back')}
        >
          <ArrowLeft size={16} />
        </button>
        <button
          className="icon-btn"
          title="다음 페이지"
          aria-label="다음 페이지"
          disabled={!state.canGoForward}
          onClick={() => action('forward')}
        >
          <ArrowRight size={16} />
        </button>
        <button
          className="icon-btn"
          title="새로고침"
          aria-label="새로고침"
          disabled={!state.url}
          onClick={() => action('reload')}
        >
          {state.loading ? <LoaderCircle className="spin" size={15} /> : <RefreshCw size={15} />}
        </button>
        <div className="mb-location" title={state.url}>
          <Globe2 size={15} />
          <div>
            <strong>{label || '웹페이지'}</strong>
            <span>{state.loading ? '불러오는 중…' : state.title || state.url}</span>
          </div>
        </div>
        <button
          className="icon-btn"
          title="기본 브라우저에서 열기"
          aria-label="기본 브라우저에서 열기"
          disabled={!state.url}
          onClick={() => action('external')}
        >
          <ExternalLink size={16} />
        </button>
        <button
          className="icon-btn"
          title="웹 미리보기 닫기"
          aria-label="웹 미리보기 닫기"
          onClick={() => action('close')}
        >
          <X size={17} />
        </button>
      </div>
      {(warning || state.notice) && (
        <div className="mb-warning" role="alert">
          {warning || state.notice}
        </div>
      )}
      <div className="mb-surface" ref={host} aria-label="웹페이지" aria-busy={state.loading}>
        {failed ? (
          <div className="mb-fallback" role="alert">
            <Unplug size={24} />
            <h3>{label || '웹페이지'} 연결 오류</h3>
            <p>{state.error}</p>
            <div className="actions">
              <button className="btn" onClick={() => action('reload')}>
                다시 시도
              </button>
              <button className="btn primary" onClick={() => action('external')}>
                <ExternalLink size={14} />
                기본 브라우저에서 열기
              </button>
            </div>
          </div>
        ) : dragging ? (
          <span className="mb-size">{width} px</span>
        ) : null}
      </div>
    </aside>
  )
}
