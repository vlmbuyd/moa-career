# 비공개 업데이트 받기

Apple Silicon Mac에서 GitHub CLI에 로그인한 계정이 비공개 저장소 `vlmbuyd/moa-career`를 읽을 수 있어야 합니다. 터미널에서 `gh auth status`로 로그인 상태를 확인합니다. 업데이트를 설치하려면 현재 사용자가 `Moa.app`이 있는 폴더에 쓸 수 있어야 합니다.

모아는 더 높은 버전의 정식 릴리스가 있으면 Ed25519 서명과 압축 파일의 SHA-256 해시를 검사합니다. 압축을 풀고 앱의 식별자와 버전, macOS 코드 서명도 확인합니다. 검증을 마치면 앱을 종료할 때 설치합니다. 앱 창을 닫아도 백그라운드에서 실행 중이면 설치를 기다립니다.

개인용 빌드에는 Apple 개발자 공증이 없습니다. GitHub에서 수동으로 받은 앱은 macOS가 처음 열 때 차단할 수 있습니다.

## 새 버전 배포하기

1. `package.json`과 잠금 파일의 버전을 높입니다. 예를 들어 `npm version patch --no-git-tag-version`을 실행합니다.
2. `npm test`와 `npm run package`를 실행하고 빌드 결과를 확인합니다. 소스와 버전 변경을 비공개 저장소에 커밋하고 푸시합니다.
3. `node scripts/publish.cjs`를 실행합니다. 로컬에서 압축 파일과 서명 파일을 만들고 검증합니다.
4. 버전과 태그를 맞춰 세 파일을 같은 릴리스에 올립니다.

```sh
version=$(node -p "require('./package.json').version")
gh release create "v$version" \
  "release/Moa-$version-arm64.zip" release/moa-update.json release/moa-update.sig \
  --repo vlmbuyd/moa-career --target "$(git rev-parse HEAD)" \
  --title "Moa $version" --generate-notes
```

배포 전용 개인 키는 사용자 라이브러리의 `Application Support/Moa/Signing/release-ed25519.pem`에 보관합니다. 개인 키를 저장소나 릴리스에 올리지 마세요. 키를 잃으면 기존 설치본이 새 서명을 확인할 수 없으므로 공개 키를 교체한 빌드를 수동으로 설치해야 합니다.
