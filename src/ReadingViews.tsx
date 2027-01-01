import { ArrowRight } from 'lucide-react'
import Markdown from './Markdown'
import { lengthLimit, parseQA, plainLength, postingFacts } from './reading'
import './reading.css'

// A cover letter split into its questions. Falls back to the plain text when there are none.
export function DocumentText({ text, className = '' }: { text: string; className?: string }) {
  const qa = parseQA(text)
  if (!qa) return <Markdown text={text} className={className} />
  return (
    <div className={'qa-view ' + className}>
      {qa.intro && <Markdown text={qa.intro} className="qa-intro" />}
      {qa.items.map((item, i) => {
        const count = plainLength(item.answer)
        const limit = lengthLimit(item.prompt || item.question)
        return (
          <section className="qa-item" key={i} aria-label={item.question || item.answerLabel}>
            <header className="qa-question">
              <span className="qa-num">{item.n}</span>
              <div>
                <b>{item.question || '문항 ' + item.n}</b>
                {item.prompt && <Markdown text={item.prompt} className="qa-prompt" />}
              </div>
            </header>
            <div className="qa-answer">
              <div className="qa-answer-head">
                <b>{item.answerLabel}</b>
                <small data-over={limit && count.withSpaces > limit ? 'true' : undefined}>
                  공백 포함 {count.withSpaces.toLocaleString('ko-KR')}자
                  {limit ? ' / ' + limit.toLocaleString('ko-KR') + '자' : ''}
                </small>
              </div>
              {item.answer ? (
                <Markdown text={item.answer} />
              ) : (
                <p className="muted">아직 답변을 쓰지 않았어요.</p>
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}

const titles = {
  schedule: '접수 기간',
  process: '전형 절차',
  documents: '제출 서류',
  conditions: '근무 조건',
}

// What an applicant looks for first, taken word for word from the posting's own sections.
export function PostingFacts({ notes }: { notes: string }) {
  const facts = postingFacts(notes)
  if (!facts.length) return null
  return (
    <section className="posting-facts" aria-label="지원할 때 볼 내용">
      {facts.map((f) => (
        <div key={f.kind} className={'fact fact-' + f.kind}>
          <h5 title={f.title !== titles[f.kind] ? '공고의 제목: ' + f.title : undefined}>
            {titles[f.kind]}
          </h5>
          {f.steps ? (
            <ol className="fact-steps">
              {f.steps.map((step, i) => (
                <li key={i}>
                  {i > 0 && <ArrowRight size={13} aria-hidden />}
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          ) : (
            <ul>
              {f.lines.slice(0, 6).map((line, i) => (
                <li key={i}>{line}</li>
              ))}
              {f.lines.length > 6 && (
                <li className="muted">외 {f.lines.length - 6}줄은 아래 본문에 있어요.</li>
              )}
            </ul>
          )}
        </div>
      ))}
    </section>
  )
}
