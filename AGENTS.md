# AI 비서실 공동 작업

이 저장소는 공개됩니다. 고객 자료, 대화 기록, 토큰, 서버 환경 파일을 이슈나 커밋에 넣지 마세요.

1. 새 복제본에서 한 번씩 Node.js와 Git을 준비하고 `git config --local core.hooksPath .githooks`를 실행합니다. 이 복제본에서 main 직접 푸시를 차단하고 푸시 전에 검사합니다.
2. 작업 전 `git status --short`로 기존 변경을 확인합니다. 깨끗한 상태에서 `git fetch origin` 후 `git switch -c neon/topic origin/main` 또는 `git switch -c codex/topic origin/main`을 실행합니다. topic은 작업별로 다르게 정합니다.
3. 이슈에 담당자와 수정 범위를 기록하고 파일이 겹치면 먼저 조율합니다. 화면 변경 시 preview도 확인하고 index.html의 변경된 JS와 CSS 버전을 갱신합니다.
4. `node scripts/check.mjs`를 실행하고 의도한 파일만 커밋합니다. `git push -u origin HEAD` 후 main 대상 초안 PR을 열고 상대에게 검토를 요청합니다.
5. 자동 검사와 화면 확인 결과를 PR에 남깁니다. 네온의 검토와 담당자의 배포 승인 후 병합합니다. main은 GitHub Pages 배포용입니다.

검사는 일부 키 형식만 탐지합니다. 공개 전 변경 내용을 직접 검토하세요.
