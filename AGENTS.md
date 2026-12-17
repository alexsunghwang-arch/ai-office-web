# AI 비서실 공동 작업

이 저장소는 공개됩니다. 고객 자료, 대화 기록, 토큰, 서버 환경 파일을 이슈나 커밋에 넣지 마세요.

1. 새 복제본에서 한 번씩 Node.js와 Git을 준비하고 `git config --local core.hooksPath .githooks`를 실행합니다. 이 복제본에서 main 직접 푸시를 차단하고 푸시 전에 검사합니다.
2. 작업 전 `git status --short`로 기존 변경을 확인합니다. 깨끗한 상태에서 `git fetch origin` 후 `git switch -c neon/topic origin/main` 또는 `git switch -c codex/topic origin/main`을 실행합니다. topic은 작업별로 다르게 정합니다.
3. 이슈에 담당자와 수정 범위를 기록하고 파일이 겹치면 먼저 조율합니다. 화면 변경 시 preview도 확인하고 index.html의 변경된 JS와 CSS 버전을 갱신합니다.
4. `node scripts/check.mjs`를 실행하고 의도한 파일만 커밋합니다. `git push -u origin HEAD` 후 main 대상 초안 PR을 열고 상대에게 검토를 요청합니다.
5. 자동 검사와 화면 확인 결과를 PR에 남깁니다. 네온의 검토와 담당자의 배포 승인 후 병합합니다. main은 GitHub Pages 배포용입니다.

검사는 일부 키 형식만 탐지합니다. 공개 전 변경 내용을 직접 검토하세요.

## 자동 배정과 초안 PR

설정 PR 병합 후 아래 절차를 우선합니다. 저장소 소유자가 Issues → AI 비서실 업무에서 역할을 선택합니다. 네온은 기획·검토, Codex는 개발, 뮤즈는 콘텐츠·실행, 피클은 자료 조사 담당입니다.

- Settings → Secrets and variables → Actions → Variables에 OFFICE_TEAM을 등록합니다. 값은 역할을 키로, 확인된 GitHub 사용자명을 값으로 둔 JSON 객체입니다. 예시 `{"muse":"example-user"}`. 토큰은 넣지 않습니다. 미등록 역할은 라벨만 붙습니다. 역할 변경 시 이전 담당자는 직접 해제합니다.
- Settings → Actions → General에서 Actions의 PR 생성 허용 여부를 확인합니다. GitHub 계정 배정만으로 에이전트가 실행되지는 않습니다. 각 도구에 이슈 수신과 작업 실행이 별도로 필요합니다.
- 브랜치는 역할/이슈번호-영문주제 형식으로 만듭니다. 예시 `git switch -c muse/42-login-copy origin/main`. 한 이슈에 역할 하나를 사용하고 여러 역할은 별도 이슈로 나눕니다.
- 같은 저장소에 푸시하면 검사 성공 후 열린 이슈의 역할 라벨과 대조해 초안 PR을 만듭니다. 기존 PR이 있으면 다시 만들지 않습니다. 닫힌 PR은 필요시 직접 다시 엽니다. 실패 시 Actions → Team routing을 확인합니다.
- 첫 시험은 공개 가능한 문서 수정으로 진행합니다. 라벨, 담당자, 검사, 초안 생성, 추가 푸시 후 중복 여부를 확인합니다. 브랜치명은 신원 증명이 아닙니다. 검토와 병합은 사람이 담당합니다.
