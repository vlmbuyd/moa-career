<p align="center"><img src="assets/icon.png" width="88" height="88" alt=""></p>
<h1 align="center">Moa</h1>
<p align="center"><strong>공고부터 면접까지, 내 지원 기록을 모아.</strong></p>
<p align="center">다가오는 마감을 확인하고 회사마다 어떤 이력서를 냈는지 Mac에서 찾아보세요.</p>
<p align="center">
  <a href="https://github.com/vlmbuyd/moa-career/releases/latest">Mac 앱 다운로드</a> &nbsp; | &nbsp;
  <a href="docs/guide.md">사용 안내</a> &nbsp; | &nbsp;
  <a href="RELEASE-NOTES.md">새 버전 소식</a>
</p>

## 오늘 마감하는 공고부터

홈에서 **추천 검토**와 **작성 중**을 구분해 볼 수 있습니다. 관심 있는 회사의 공고를 열어 보고 ‘지원 준비 시작’을 누르면 지원 관리에 추가됩니다.

![오늘 마감하는 추천과 작성 중인 지원서가 함께 보이는 홈](docs/images/home.png)

모아는 실행 중에 채용 페이지를 주기적으로 확인합니다. 새 공고가 오면 Mac에 알림을 보내고, 맞춤 공고는 마감이 가까운 순서로 보여 줍니다. ‘새 공고 먼저’를 선택하면 아직 읽지 않은 공고부터 볼 수 있습니다.

‘추천 기준’을 열면 각 분류의 뜻과 공고 수가 보입니다. 원하는 분류를 선택하거나 마감일별 목록을 접어 필요한 공고만 남겨 보세요.

![오늘 마감과 7일 이내 마감으로 나눈 맞춤 공고](docs/images/recommendations.png)

## 어떤 팀에서 일하게 될까요?

공고를 열면 회사가 만드는 제품과 팀이 일하는 방식을 먼저 보여 줍니다. 고객의 문제를 고르는 과정이나 출시 후 성과를 확인하는 방식이 내 기준과 맞는지 출처를 따라 읽어 보세요. 지원 요건과 면접에서 물어볼 질문도 함께 확인할 수 있습니다.

**저장한 원문 보기**를 누르면 오른쪽에 보관한 채용 페이지가 열립니다. 가운데 손잡이를 끌어 너비를 조절하고 두 번 눌러 반반으로 되돌릴 수 있습니다.

![회사와 제품, 일하는 방식과 지원 조건](docs/images/review.png)

## 회사마다 어떤 서류를 냈는지

공고를 열면 이력서, 포트폴리오, 자기소개서 중 무엇을 준비했는지 보입니다. 원본에서 원하는 버전을 골라 회사에 맞게 수정하세요. 이미 지원했다면 그때 보낸 파일을 ‘제출본 추가’로 보관할 수 있습니다.

![회사별 지원 서류와 준비 상태](docs/images/prepare.png)

사이드바의 **이력서**에서 공통 원본, 회사별 이력서와 제출본을 버전별로 찾을 수 있습니다. **원본과 비교**를 누르면 사본에서 더하거나 뺀 문장을 확인할 수 있습니다. 제출본을 잠근 뒤에도 원본으로 다른 회사의 지원서를 작성할 수 있습니다.

**AI와 고치기**를 누르면 왼쪽에서 AI와 채팅하고 오른쪽에서 초안을 보며 이력서를 고칠 수 있습니다. AI가 보낸 수정안은 한 건씩 적용하거나 건너뛰고, 마음에 들면 새 버전으로 저장하세요. Grok, OpenAI, Gemini, Claude의 API 키를 설정에 넣거나 Claude Code, Codex 로그인을 그대로 씁니다. 같은 기준을 다른 AI도 쓰도록 [`skills/moa-resume`](skills/moa-resume/SKILL.md)에 스킬과 파일 형식을 두었습니다.

![이력서 원본과 회사별 사본의 문장 비교](docs/images/versions.png)

## 면접을 준비할 때

공고와 제출한 서류를 골라 예상 질문을 만들고, 연습한 답변과 피드백을 회사 폴더에 보관할 수 있습니다. Codex, Claude Code나 API 키를 저장한 Grok, OpenAI, Gemini를 연결하거나 [MCP로 외부 AI에서 모아를 사용](docs/mcp.md)할 수 있습니다.

## Mac에 설치하기

1. [최신 릴리스](https://github.com/vlmbuyd/moa-career/releases/latest)에서 Apple Silicon용 ZIP 파일을 내려받습니다.
2. 압축을 풀고 Moa.app을 응용 프로그램 폴더에 넣습니다. Apple 공증을 받지 않아 macOS가 첫 실행을 차단할 수 있습니다.
3. ‘설정’에서 관심 회사와 직무를 등록하고 새 공고 알림을 켭니다.

지원 기록과 파일은 로그인 없이 내 Mac의 `~/Library/Application Support/Moa/Library`에 저장됩니다. 외부 AI에 질문하면 선택한 공고와 문서 내용이 해당 서비스에 전달될 수 있습니다. 위 화면에는 예시 자료를 사용했습니다.

<details>
<summary>개발과 검증</summary>

Apple Silicon Mac에서 Node.js 22.19 이상과 npm을 사용합니다.

```sh
npm ci
npm run build
npm test
npm run smoke
npm run test:ui
```

[설치 파일과 업데이트 서명](docs/updates.md) | [오류 제보](https://github.com/vlmbuyd/moa-career/issues)

</details>
