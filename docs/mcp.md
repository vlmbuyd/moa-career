# 다루에 취업 일정 보내기

다루를 응용 프로그램 폴더에 설치한 Mac에서 모아가 다루의 MCP 서버를 실행합니다. 다루가 꺼져 있어도 작동합니다.

다루 0.23.0 이상은 모아의 로컬 보관함에서 마감이 7일 이내인 채용 공고를 15분마다 읽습니다. 관심 기업과 서류 작성 단계만 대상입니다. 다루에서 완료하거나 직접 수정한 기록은 덮어쓰지 않습니다. 다루의 할 일을 모아로 가져오는 기능은 제거했습니다. 이전에 가져온 수정하지 않은 사본은 백업 후 모아에서만 정리합니다.

모아에서 다루로 일정을 보내면 두 앱이 같은 다루 ID를 사용합니다. 시간이 겹칠 때는 경고를 읽고 저장 여부를 결정합니다. 다른 일정의 시간은 바뀌지 않습니다.

## 모아에서 기본 AI 연결 선택하기

설정 → 다루와 AI에서 ChatGPT(Codex) 또는 Claude Code를 기본 연결로 선택합니다. 설치된 CLI에서 로그인해야 합니다. 터미널에서 Codex는 `codex login`, Claude Code는 `claude auth login`을 실행한 다음 모아에서 ‘로그인 상태 확인’을 누릅니다. 모아는 CLI가 관리하는 로그인 정보를 사용합니다.

각 연결에 모델 ID를 지정하면 모아가 그 CLI를 실행할 때 `--model`로 전달합니다. 비워 두면 CLI가 모델을 선택합니다. 각 화면에서 요청할 계정을 바꿀 수 있으며, 이때는 해당 계정에 저장한 모델 ID를 사용합니다. 외부 앱에서 진행하는 음성 면접은 그 앱에서 모델을 선택합니다.

## 외부 AI에서 모아 자료 읽고 수정하기

MCP 클라이언트에 다음 설정을 추가하고 클라이언트를 다시 시작합니다. 앱을 다른 폴더에 설치했다면 두 경로를 모두 수정합니다.

```json
{
  "mcpServers": {
    "moa": {
      "command": "/Applications/Moa.app/Contents/MacOS/Moa",
      "args": ["/Applications/Moa.app/Contents/Resources/mcp.cjs"],
      "env": { "ELECTRON_RUN_AS_NODE": "1" }
    }
  }
}
```

Codex의 TOML 설정에는 다음 내용을 추가합니다.

```toml
[mcp_servers.moa]
command = "/Applications/Moa.app/Contents/MacOS/Moa"
args = ["/Applications/Moa.app/Contents/Resources/mcp.cjs"]

[mcp_servers.moa.env]
ELECTRON_RUN_AS_NODE = "1"
```

‘지원 중인 공고를 찾아서 다음 면접 날짜를 알려 줘’라고 요청해 목록이 나오는지 확인합니다. 연결한 AI가 자료를 읽으면 해당 서비스에 내용이 전달될 수 있습니다. MCP는 요청한 문서의 본문에서 연락처를 가리지 않습니다.

| 도구                                          | 기능                                                                                                                     |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `moa_read_profile`                            | 저장한 지원 목표, 강점, 팀 문화 선호와 배운 점을 읽습니다.                                                               |
| `moa_record_interview`                        | 외부 면접의 질문, 답변, 피드백과 다음 준비 사항을 보관하도록 요청합니다. 같은 기록을 다시 보내도 중복 저장하지 않습니다. |
| `moa_list`                                    | 공고와 문서의 제목, ID, 버전 목록을 찾습니다.                                                                            |
| `moa_read_job`                                | 선택한 공고의 메모와 원문 링크를 읽습니다.                                                                               |
| `moa_read_document`                           | 선택한 버전의 텍스트를 읽습니다.                                                                                         |
| `moa_list_events`                             | 지정한 기간의 일정을 읽습니다.                                                                                           |
| `moa_upsert_event`                            | 제목과 날짜로 일정을 만들거나 ID로 일정을 수정합니다.                                                                    |
| `moa_add_version`                             | 검토 전이나 작성 중인 공고에 연결한 문서에 새 버전을 추가합니다. 제출본은 제외합니다.                                    |
| `moa_list_recommendations`                    | 검토 전, 거절한 공고, 보관한 공고 중 한 목록을 읽습니다.                                                                 |
| `moa_create_job` / `moa_update_job`           | 공고를 검토 전 목록에 등록하거나 기존 공고에서 요청한 필드만 수정합니다.                                                 |
| `moa_decide_recommendation`                   | 사용자가 지정한 공고를 승인하거나 거절하거나 다시 검토하도록 옮깁니다.                                                   |
| `moa_create_document` / `moa_update_document` | 공통 또는 회사 자료함에 문서를 만들거나, 제목을 고치거나, 새 본문 버전이나 Mac의 PDF 파일 버전을 추가합니다.             |
| `moa_copy_document`                           | 원본의 특정 버전을 회사 자료함에 복사하고 원본과 버전 ID를 연결합니다.                                                   |
| `moa_update_profile`                          | 내 지원 목표와 선호, 강점, 피하고 싶은 환경과 회고 중 지정한 항목을 수정합니다.                                          |
| `moa_list_changes`                            | 최근 편집 결과를 조회합니다. `requestId`를 지정하면 해당 요청의 처리 상태를 읽습니다.                                    |

쓰기 요청에 `queued: true`가 나오면 모아가 처리할 수신함에 요청을 저장했다는 뜻입니다. 모아를 열어 결과를 확인합니다. MCP로 추가한 일정은 다루에 전송하기 전에 모아에서 확인합니다.

음성 대화에서 MCP 도구를 사용할 수 있는지는 연결한 서비스에 따라 다릅니다. 도구가 보이지 않으면 모아의 질문지를 복사하거나 파일로 첨부하고, 면접 후 기록을 내보내 ‘면접 → 결과 가져오기’에서 저장합니다.

## 편집 요청 보내기

공고, 자료, 지원 기준을 편집할 때는 새 `requestId`를 지정합니다. 같은 작업을 재시도할 때 같은 ID와 입력값을 보내면 한 번만 반영됩니다. `client`에 `Claude`, `ChatGPT`, `Codex`, `기타` 중 하나를 넣으면 모아의 ‘설정 → 다루와 AI → 외부 AI 편집 기록’에 함께 표시됩니다.

자료 수정에는 마지막으로 읽은 `expectedVersionId`가 필요합니다. 그사이에 다른 버전이 저장됐거나 제출본으로 잠겼으면 최신 기록을 확인하세요.

아래 요청은 공통 자료 원본의 특정 버전을 회사별 사본으로 만듭니다. 각 도구의 `inputSchema`는 MCP의 `tools/list`에서 확인할 수 있습니다.

```json
{
  "name": "moa_copy_document",
  "arguments": {
    "requestId": "copy-resume-001",
    "client": "Claude",
    "sourceId": "원본 ID",
    "sourceVersionId": "읽은 버전 ID",
    "company": "예시 회사"
  }
}
```

## Mac의 PDF를 문서로 넣기

`moa_create_document`와 `moa_update_document`에 `text` 대신 `filePath`를 넣으면 Mac에 있는 PDF를 앱의 ‘파일 버전 추가’와 같은 버전으로 보관합니다. 원본 보기에서 레이아웃이 그대로 보이고, 읽을 수 있는 글은 본문으로 함께 저장합니다. 새 문서에서 `title`을 비우면 파일 이름을 제목으로 씁니다.

```json
{
  "name": "moa_update_document",
  "arguments": {
    "requestId": "cashnote-resume-pdf-002",
    "client": "Claude",
    "id": "문서 ID",
    "expectedVersionId": "읽은 버전 ID",
    "filePath": "/Users/이름/Desktop/캐시노트 이력서.pdf"
  }
}
```

MCP가 요청을 받을 때 PDF를 모아 보관함의 수신함에 복사합니다. 모아가 꺼져 있으면 다음에 열 때 반영하고, 그사이 원본을 옮기거나 지워도 됩니다. 다음 파일은 거절합니다.

- 전체 경로가 아니거나 확장자가 `.pdf`가 아닌 파일, 또는 내용이 PDF가 아닌 파일
- 64MB보다 크거나 비어 있는 파일
- 심볼릭 링크로 가리킨 파일과 모아 보관함 안의 파일
- `text`와 `filePath`를 함께 보낸 요청

제출본 잠금, `expectedVersionId` 확인, 같은 `requestId`의 중복 방지는 본문 요청과 같습니다. 본문 글을 읽지 못한 PDF도 원본은 보관하고 접수 결과에 `warning`으로 알려 줍니다.

`moa_decide_recommendation`은 사용자가 해당 공고에 대해 직접 선택한 `decision`과 `userConfirmed: true`를 함께 받습니다. `accepted`는 작성 중으로, `rejected`는 거절 목록으로, `pending`은 검토 전으로 옮깁니다. 공고를 자동으로 수집하거나 다른 필드를 고치는 작업에서는 지원 여부를 변경하지 않습니다.

요청 직후에는 `queued`로 접수됩니다. 모아가 반영하면 `applied`, 자료 버전이나 지원 상태가 달라 반영하지 못하면 `blocked`와 이유를 돌려줍니다. 설정에서는 최근 30건, `moa_list_changes`에서는 최근 100건을 읽을 수 있으며 이전 요청은 ID로 조회할 수 있습니다.
