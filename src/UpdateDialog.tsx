import { useState } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import { call, err, Modal } from './shared'

export type Update = {
  status: 'disabled' | 'current' | 'downloading' | 'ready' | 'error'
  version: string
  message: string
  percent?: number
  notes?: string[]
}

export default function UpdateDialog({
  update,
  version,
  checking,
  check,
  close,
}: {
  update?: Update
  version: string
  checking: boolean
  check: () => void
  close: () => void
}) {
  const [restarting, setRestarting] = useState(false)
  const [error, setError] = useState('')
  const downloading = update?.status === 'downloading'
  // An earlier result stays hidden until this check finishes. A prepared version can be installed any time.
  const ready = update?.status === 'ready' && !checking
  async function install() {
    setRestarting(true)
    try {
      await call('restart')
    } catch (e) {
      setError(err(e))
      setRestarting(false)
    }
  }
  return (
    <Modal title="모아 업데이트" close={close} className="update-dialog">
      <div className="update-body">
        <p className="update-versions">
          현재 버전 <b>{version}</b>
          {(ready || downloading) && (
            <>
              , 새 버전 <b>{update.version}</b>
            </>
          )}
        </p>
        <p role="status">
          {downloading || (!checking && update) ? update?.message : '최신 버전을 확인하고 있어요.'}
        </p>
        {downloading && <progress max={100} value={update.percent} aria-label="다운로드 진행률" />}
        {ready && !!update.notes?.length && (
          <>
            <h3>바뀐 점</h3>
            <ul>
              {update.notes.map((note, i) => (
                <li key={i}>{note}</li>
              ))}
            </ul>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button className="btn" onClick={close}>
            {ready ? '나중에' : '닫기'}
          </button>
          {ready ? (
            <button className="btn primary" disabled={restarting} onClick={install}>
              <Download size={15} />
              {restarting ? '다시 여는 중…' : '지금 업데이트'}
            </button>
          ) : (
            <button className="btn" disabled={checking || downloading} onClick={check}>
              <RefreshCw size={15} className={checking || downloading ? 'spin' : ''} />
              다시 확인
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}
