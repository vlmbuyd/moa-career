const { chromium } = require('playwright-core')
const fs = require('node:fs')
const { execFileSync } = require('node:child_process')
async function icon() {
  const browser = await chromium.launch({
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  })
  try {
    const page = await browser.newPage({ viewport: { width: 1024, height: 1024 }, colorScheme: 'light' })
    await page.setContent(
      '<style>body{margin:0;display:grid;place-items:center;height:100vh}svg{width:89%;filter:drop-shadow(0 15px 13px #54210c26)}</style>' +
        fs.readFileSync('assets/mark.svg', 'utf8'),
    )
    await page.screenshot({ path: 'assets/icon.png', omitBackground: true })
    fs.mkdirSync('release/Moa.iconset', { recursive: true })
    for (const s of [16, 32, 128, 256, 512])
      for (const x of [1, 2]) {
        const px = String(s * x)
        execFileSync('/usr/bin/sips', [
          '-z',
          px,
          px,
          'assets/icon.png',
          '--out',
          'release/Moa.iconset/icon_' + s + 'x' + s + (x === 2 ? '@2x' : '') + '.png',
        ])
      }
    execFileSync('/usr/bin/iconutil', ['-c', 'icns', 'release/Moa.iconset', '-o', 'assets/icon.icns'])
  } finally {
    await browser.close()
  }
}
icon().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
