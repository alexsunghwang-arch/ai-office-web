# ai-office-web

네온 팀장 + 메타 뮤즈 + 피클 AI 'AI 비서실' 대시보드 (GitHub Pages용 정적 프론트엔드). 네온이 최종 판단·전략/협상·블로그 원고/썸네일을 맡고, 뮤즈는 명확한 단순 실행·크론·보고, 피클은 수집·후보 등록을 맡는다.

## 설정 (config.js)

공개 값 2개만 넣습니다. **비밀값(공용 키·세션 시크릿)은 절대 넣지 않습니다.**

```js
window.AI_OFFICE_CONFIG = {
  GOOGLE_CLIENT_ID: "000000000000-xxxx.apps.googleusercontent.com",
  RELAY_BASE_URL: "https://your-service.onrender.com"
};
```

## GitHub Pages

1. 저장소 Settings → Pages → Source: `Deploy from a branch`, Branch: `main`, Folder: `/ (root)`.
2. 주소는 `https://<아이디>.github.io/ai-office-web/` 입니다.
3. Google Cloud OAuth 클라이언트의 **승인된 JavaScript 원본**에 이 주소를 넣고, Render의 `ALLOWED_ORIGINS`에도 같은 주소를 넣습니다.

## 화면

- **Google 로그인 게이트**: 세션 토큰은 `sessionStorage`에만 저장하고, 401이 오면 로그인 화면으로 돌아갑니다.
- **통합 채팅방** (지시+토론 한 방): `💬 1회 지시·질문 / 🤝 자동 회의` 토글, 대상은 자동 라우팅 또는 AI 지정. 회의는 `4턴 / 6턴 / 8턴 / 20턴 / 30턴`(기본 4턴, sessionStorage 저장)과 **참여 모드 `2인 · 네온·뮤즈` / `3인 · 피클·뮤즈·네온`**(기본 3인, sessionStorage 저장, `meeting_mode: duo|trio`, duo는 `duo_partner: neon`으로 전송). 2인은 네온 결정·뮤즈 실행 검토, 3인은 피클 팩트 → 뮤즈 실행 검토 → 네온 결정 순이다. 회의 종료 후에는 네온 팀장이 결정하고 실행 담당을 배정한다. 25초마다 동기화, 화면에 뜬 항목은 즉시 ack. '정리·되돌리기'는 화면에서만 동작합니다.
- **현황판**: 안건 리스트 · 결론 카드 · AI별 현황.
- **다크모드**: 기본은 시스템 설정(`prefers-color-scheme`) 자동, 헤더/로그인 화면 토글로 자동 → 🌙 다크 → ☀️ 라이트 순환 (localStorage 저장).
- 색: 나(오른쪽 `#FEE500`) · 네온 팀장(왼쪽 하늘) · 메타 뮤즈(왼쪽 연보라) · 피클 AI(왼쪽 민트).
- 1턴 머리말 `[자동 회의 n/N] 주제:`는 떼고 주제만, 2턴 이후 중계문은 가운데 한 줄 배지로 접어 보여 줍니다.

## 레이아웃 확인

`preview/` 폴더는 390px 모바일 뷰포트 확인용 정적 목업입니다(로그인·데이터 없음, 비밀값 없음).
배포 후 `https://<아이디>.github.io/ai-office-web/preview/` 를 열면 390×844 프레임 두 개로 로그인 화면과 채팅방을 나란히 볼 수 있습니다.

## AI 켜고 끄기 (있는 AI만 쓰기)

`config.js`의 `AGENTS`에서 없는 AI를 `false`로 끄면 카드·대상 선택·자동 라우팅·참여인원에서 빠집니다.
예) 네온를 안 쓰면 `neon: false`.
릴레이 서버도 환경변수 `ENABLED_AGENTS=muse,pickle,neon,grok,deepseek,perplexity`처럼 같은 목록으로 맞춰야 회의 순환에서 제외됩니다.
