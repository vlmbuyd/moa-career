const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { chromium } = require('playwright-core')
const { initial } = require('../electron/library.cjs')
const { parsePosting, plain } = require('../electron/feeds.cjs')
const { restoreNotes } = require('../electron/posting-reader.cjs')

test(
  'source headings and lists survive discovery, legacy previews and every Markdown reading surface',
  {
    skip: process.env.MOA_UI_TEST !== '1',
  },
  async () => {
    const source =
      '<h2>함께할 일</h2><p><strong>사용자 경험</strong>을 개선합니다.</p><ul><li>React 제품 개발<ul><li>접근성 확인</li></ul></li><li>코드 리뷰</li></ul><h3>지원 방법</h3><ol><li>이력서 제출</li><li>면접</li></ol><p>지원을 준비하며 참고할 내용을 확인해 주세요.</p>'
    const parsed = parsePosting(
      '<script type="application/ld+json">' +
        JSON.stringify({ '@type': 'JobPosting', title: 'Frontend Engineer', description: source }) +
        '</script>',
    )
    const legacy = plain(source)
    assert.ok(restoreNotes(legacy, parsed.notes))
    const rich =
      parsed.notes +
      '\n\n첫 줄<br />다음 줄 **강조**\n\n```js\n' +
      'const value = "' +
      'x'.repeat(540) +
      '"\n```\n\n| 항목 | 설명 |\n| --- | --- |\n| 팀 | 사용자 경험 |'
    const s = initial(),
      now = new Date().toISOString()
    const job = {
      id: 'reading-job',
      company: '읽기 테스트',
      role: 'Frontend Engineer',
      url: 'https://example.org/job',
      stage: '서류 작성',
      notes: legacy,
      deadline: '',
    }
    s.jobs = [job]
    s.scan = {
      at: now,
      message: '공고 확인',
      found: [
        {
          ...job,
          id: 'new-job',
          stage: '검토 전',
          decision: 'pending',
          url: 'https://example.org/new-job',
          company: '새 공고',
          notes: parsed.notes,
          notesFormat: 'markdown',
        },
      ],
    }
    s.docs = [
      {
        id: 'reading-doc',
        title: '읽기 검증 문서',
        kind: '이력서',
        updatedAt: now,
        versions: [{ id: 'v1', text: rich, createdAt: now }],
      },
    ]
    s.coach = {
      threadId: 'thread',
      threads: [
        {
          id: 'thread',
          title: '읽기 검증',
          when: now,
          messages: [{ q: '피드백을 부탁합니다.', a: rich, context: '' }],
        },
      ],
      selected: 'session',
      sessions: [
        {
          id: 'session',
          title: '읽기 검증 면접',
          kind: '종합',
          when: now,
          ctx: '',
          questions: [{ q: '설명해 주세요.', follow: [] }],
          replies: [{ q: '설명해 주세요.', a: '제가 직접 개발하고 확인했습니다.', n: 0, depth: 0 }],
          n: 1,
          depth: 0,
          finished: true,
          review: rich,
        },
      ],
    }
    const browser = await chromium.launch({
      headless: true,
      executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    })
    try {
      const page = await browser.newPage({ viewport: { width: 1350, height: 940 } })
      page.setDefaultTimeout(6000)
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.addInitScript(
        ({ s, formatted }) => {
          const listeners = new Set()
          window.moa = {
            subscribe: (fn) => {
              listeners.add(fn)
              return () => listeners.delete(fn)
            },
            coach: async () => ({ codex: true }),
            daru: async () => ({ available: true }),
            doc: async () => null,
            call: async (action, p) => {
              if (action === 'init') return { state: s, version: 'test' }
              if (action === 'company') return {}
              if (action === 'browser' && p.action === 'close')
                listeners.forEach((fn) => fn({ browser: { open: false } }))
              if (action === 'postingArchive' && p.action === 'open')
                listeners.forEach((fn) =>
                  fn({
                    browser: {
                      open: true,
                      url: '',
                      archive: { id: p.jobId, text: '보관 당시 공고 원문', html: false },
                    },
                  }),
                )
              if (action === 'postingArchive')
                return s.jobs.some((j) => j.id === p.jobId)
                  ? { status: 'text', text: '보관 당시 공고 원문' }
                  : { status: 'unsaved' }
              if (action === 'postingRead') return { notes: formatted, restored: true }
              if (action === 'patch') Object.assign(s, p)
              return true
            },
          }
        },
        { s, formatted: parsed.notes },
      )
      await page.route('**/*', (route) => {
        const u = new URL(route.request().url())
        return u.host === 'localhost'
          ? route.fulfill({ path: path.join(__dirname, '../dist', u.pathname) })
          : route.abort()
      })
      const inspect = async (selector) => {
        const block = page.locator(selector).first()
        await block.locator('h2').waitFor()
        const result = await block.evaluate((el) => {
          const css = (selector) => getComputedStyle(el.querySelector(selector))
          return {
            body: parseFloat(css('p').fontSize),
            heading: parseFloat(css('h2').fontSize),
            h3Display: css('h3').display,
            h3Size: parseFloat(css('h3').fontSize),
            paragraphGap: parseFloat(css('p').marginBottom),
            headingGap: parseFloat(css('h3').marginTop),
            bold: Number(css('strong').fontWeight),
            list: css('ul').listStyleType,
            nested: css('ul ul').listStyleType,
            nestedInset:
              el.querySelector('ul ul').getBoundingClientRect().left -
              el.querySelector('ul').getBoundingClientRect().left,
            ordered: css('ol').listStyleType,
            overflow: el.scrollWidth > el.clientWidth + 2,
          }
        })
        assert.ok(result.heading > result.body && result.h3Size > result.body, JSON.stringify(result))
        assert.equal(result.h3Display, 'block')
        assert.ok(result.paragraphGap >= 8 && result.headingGap >= 18)
        assert.ok(result.bold >= 700)
        assert.equal(result.list, 'disc')
        assert.ok(result.nested !== 'none' && result.nestedInset >= 16)
        assert.equal(result.ordered, 'decimal')
        assert.equal(result.overflow, false)
      }
      for (const theme of ['dark', 'light']) {
        await page.goto('http://localhost/index.html')
        await page.getByRole('button', { name: '맞춤 공고', exact: true }).first().waitFor()
        await page.evaluate((theme) => {
          document.documentElement.dataset.theme = theme
        }, theme)
        for (const size of [
          { width: 1350, height: 940 },
          { width: 1060, height: 710 },
        ]) {
          await page.setViewportSize(size)
          const nav = (title) => page.getByRole('button', { name: title, exact: true }).first().click()
          await nav('맞춤 공고')
          await page.getByText('새 공고', { exact: true }).click()
          await inspect('.notes.moa-markdown')
          await page.getByRole('button', { name: '닫기', exact: true }).click()
          await nav('지원 관리')
          await page.getByText('읽기 테스트', { exact: true }).click()
          await page.getByRole('dialog').getByRole('button', { name: '공고 원문', exact: true }).click()
          await inspect('.notes.moa-markdown')
          assert.ok(
            !(await page.locator('.notes.moa-markdown').innerText()).includes('보관 당시 공고 원문'),
          )
          await page.getByText('저장한 본문 보기', { exact: true }).click()
          await page.locator('.archive-text').getByText('보관 당시 공고 원문', { exact: true }).waitFor()
          await page.getByRole('button', { name: '닫기', exact: true }).click()
          await nav('자료함')
          await page.getByRole('button', { name: '공통 자료 폴더 열기' }).click()
          await page.getByText('읽기 검증 문서', { exact: true }).click()
          await inspect('.mdoc-render')
          await nav('AI 코치')
          await inspect('.co-response .moa-markdown')
          await page.getByRole('button', { name: '자료함에 초안 저장', exact: true }).click()
          await inspect('.notes.moa-markdown')
          await page.getByRole('button', { name: '닫기', exact: true }).click()
          await nav('면접')
          await page.getByRole('button', { name: '앱에서 텍스트 연습', exact: true }).click()
          await inspect('.co-feedback')
        }
      }
      await page.emulateMedia({ reducedMotion: 'reduce' })
      assert.equal(
        await page.locator('.content').evaluate((el) => getComputedStyle(el).animationName),
        'none',
      )
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  },
)
