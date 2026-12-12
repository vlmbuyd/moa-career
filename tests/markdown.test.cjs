const { test } = require('node:test')
const assert = require('node:assert/strict')
const { renderMarkdown } = require('../electron/markdown.cjs')
const { printHTML } = require('../electron/documents.cjs')
test('mixed Markdown and presentation HTML retain headings, breaks, emphasis and lists', () => {
  const source =
    '# 문토\n\n## 지원 준비\n\n첫 줄<br />다음 줄 **중요**와 <b>강조</b>\n\n- React\n- TypeScript\n\n[공고](https://example.com/job)'
  const html = renderMarkdown(source)
  assert.match(html, /<h2>지원 준비<\/h2>/)
  assert.match(html, /첫 줄<br>다음 줄 <strong>중요<\/strong>와 <b>강조<\/b>/)
  assert.match(html, /<ul>\n<li>React<\/li>\n<li>TypeScript<\/li>/)
  assert.ok(!html.includes('&lt;br'))
  assert.ok(printHTML('문토', source).includes(html))
})
test('unsafe markup and attributes are inert while code examples remain literal', () => {
  const html = renderMarkdown(
    [
      '<h2 onclick="alert(1)" style="color:red">제목</h2>',
      '',
      '<script>alert(1)</script>',
      '',
      '<iframe src="https://example.com">payload</iframe>',
      '',
      '<img src="file:///private/document" onerror="alert(1)" alt="도표">',
      '',
      '<a href="jav&#x61;script:alert(1)">위험 링크</a>',
      '',
      '<a href="file:///secret">파일 링크</a>',
      '',
      '<a href="https://example.com" target="_blank" onclick="alert(1)">공식</a>',
      '',
      '`<br />`',
      '',
      '```html',
      '<script>example()</script>',
      '```',
    ].join('\n'),
  )
  assert.ok(!/<(?:script|iframe|img)\b|(?:onclick|onerror|style|target)=|(?:file|javascript):/.test(html))
  assert.match(html, /<h2>제목<\/h2>/)
  assert.match(html, /<code>&lt;br \/&gt;<\/code>/)
  assert.match(html, /&lt;script&gt;example\(\)&lt;\/script&gt;/)
  assert.match(html, /rel="noopener noreferrer"/)
})
test('untrusted HTML cannot break out of tables or inject foreign elements', () => {
  const result = renderMarkdown(
    '<svg><foreignObject><iframe src=x></iframe></foreignObject></svg>\n\n<table><tr><td colspan="2" style="display:none">항목</td></tr></table>',
  )
  assert.ok(!/svg|foreignObject|iframe|style=/.test(result))
  assert.match(result, /<td colspan="2">항목<\/td>/)
})
