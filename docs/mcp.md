# 다루에 취업 일정 보내기

다루를 응용 프로그램 폴더에 설치한 Mac에서 모아가 다루의 MCP 서버를 실행합니다. 다루가 꺼져 있어도 작동합니다.

다루 0.23.0 이상은 모아의 로컬 보관함에서 마감이 7일 이내인 채용 공고를 15분마다 읽습니다. 관심 기업과 서류 작성 단계만 대상입니다. 다루에서 완료하거나 직접 수정한 기록은 덮어쓰지 않습니다. 다루의 할 일을 모아로 가져오는 기능은 제거했습니다. 이전에 가져온 수정하지 않은 사본은 백업 후 모아에서만 정리합니다.

모아에서 다루로 일정을 보내면 두 앱이 같은 다루 ID를 사용합니다. 시간이 겹칠 때는 경고를 읽고 저장 여부를 결정합니다. 다른 일정의 시간은 바뀌지 않습니다.

## Claude와 Codex에서 모아 자료 읽기

MCP 클라이언트에 다음 설정을 추가하고 클라이언트를 다시 시작합니다. 앱을 다른 폴더에 설치했다면 두 경로를 모두 수정합니다.

```json
{
  "mcpServers": {
    "moa": {
      "command": "/Applications/Moa.app/Contents/MacOS/Moa",
      "args": ["/Applications/Moa.app/Contents/Resources/mcp.cjs"],
      "env": {"ELECTRON_RUN_AS_NODE": "1"}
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

| 도구 | 기능 |
| --- | --- |
| `moa_list` | 공고와 문서의 제목, ID, 버전 목록을 찾습니다. |
| `moa_read_job` | 선택한 공고의 메모와 원문 링크를 읽습니다. |
| `moa_read_document` | 선택한 버전의 텍스트를 읽습니다. |
| `moa_list_events` | 지정한 기간의 일정을 읽습니다. |
| `moa_upsert_event` | 제목과 날짜로 일정을 만들거나 ID로 일정을 수정합니다. |
| `moa_add_version` | ‘관심 기업’이나 ‘서류 작성’ 단계의 공고에 연결한 문서에 새 버전을 추가합니다. 제출본은 제외합니다. |

쓰기 요청에 `queued: true`가 나오면 모아가 처리할 수신함에 요청을 저장했다는 뜻입니다. 모아를 열어 결과를 확인합니다. MCP로 추가한 일정은 다루에 전송하기 전에 모아에서 확인합니다.
