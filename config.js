// AI 비서실 대시보드 설정 — 공개 값만 둡니다. 비밀값(공용 키·세션 시크릿)은 절대 넣지 마세요.
// 두 값을 채운 뒤 GitHub Pages에 올리면 됩니다.
window.AI_OFFICE_CONFIG = {
  // Google Cloud → OAuth 클라이언트(웹 애플리케이션)의 클라이언트 ID
  GOOGLE_CLIENT_ID: "363949160131-gfertb7rbr1ugvcj57d5ns2rnahnjlgj.apps.googleusercontent.com",
  // Render에 올린 릴레이 주소 (끝에 / 없이)
  RELAY_BASE_URL: "https://ai-office-relay-qp04.onrender.com",
  // ★ 있는 AI만 true. 없는 AI는 false로 끄면 카드·대상·라우팅·참여인원에서 빠집니다.
  //    예) Gemini(gembridge) 안 쓰면 gemini: false. 릴레이 서버 환경변수
  //    ENABLED_AGENTS=muse,pickle 처럼 같은 목록으로 맞춰 주세요.
  AGENTS: {
    muse: true,        // 메타 뮤즈 (실행·기획)
    pickle: true,      // 피클 AI (수집·브라우저)
    neon: true,        // 네온 (전략 비판·코드 검증, trio 검증 게이트)
    gemini: true,      // Gemini (전략·비판) — gembridge 필요
    grok: true,        // Grok (트렌드·X, 무료 중계)
    deepseek: true,    // DeepSeek (추론·코딩, 무료 중계)
    perplexity: true   // Perplexity (검색·출처, 무료 중계)
  }
};
