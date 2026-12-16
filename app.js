/* AI 비서실 대시보드 — Google 로그인 게이트 + 통합 채팅방(지시·토론) / 현황판 */
(function () {
  'use strict';

  var CFG = window.AI_OFFICE_CONFIG || {};
  var KEY = {
    session: 'ai_office_session',
    mode: 'ai_office_mode',
    turns: 'ai_office_meeting_turns',
    meetingMode: 'ai_office_meeting_mode',
    clear: 'ai_office_cleared_until',
    theme: 'ai_office_theme',
    roomTarget: 'ai_office_room_target'
  };
  var POLL_MS = 25000;
  var MEETING_OPTIONS = [4, 6, 8, 20, 30];
  // duo = 네온 팀장·메타 뮤즈 2인 교대(기본), trio = 피클(팩트) → 뮤즈(실행 검토) → 네온(결정) 순환
  var MEETING_MODES = ['duo', 'trio'];

  var state = {
    session: null,
    tab: 'room',
    mode: 'once',
    meetingTurns: 4,
    meetingMode: 'trio',
    roomTarget: 'auto',
    items: [],
    local: [],
    ackSent: {},
    clearedUntil: null,
    timer: null,
    lastSync: null,
    sending: false,
    renderedIds: [],
    dashboardSide: 'neon'
  };

  // ------------------------------------------------------------- utilities
  function $(id) {
    return document.getElementById(id);
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function ApiError(status, message, retryAfter) {
    this.status = status;
    this.message = message;
    this.retryAfter = retryAfter;
  }
  ApiError.prototype = Object.create(Error.prototype);
  ApiError.prototype.constructor = ApiError;

  function formatTime(value) {
    if (!value) return '';
    var date = value instanceof Date ? value : new Date(value);
    if (isNaN(date.getTime())) return '';
    var hours = date.getHours();
    var minutes = date.getMinutes();
    return (hours < 10 ? '0' : '') + hours + ':' + (minutes < 10 ? '0' : '') + minutes;
  }

  var ALL_AGENTS = ['neon', 'muse', 'pickle', 'grok', 'deepseek', 'perplexity'];
  // config.js AGENTS로 켜고 끄기: 없는 AI는 false → 카드/대상/라우팅/참여인원에서 제외
  var AGENTS = ALL_AGENTS.filter(function (a) {
    if (Array.isArray(CFG.ENABLED_AGENTS)) return CFG.ENABLED_AGENTS.indexOf(a) >= 0;
    if (CFG.AGENTS && typeof CFG.AGENTS === 'object') return CFG.AGENTS[a] !== false;
    return true;
  });
  if (!AGENTS.length) AGENTS = ['neon'];
  function isEnabled(a) { return AGENTS.indexOf(a) >= 0; }
  function fallbackAgent() { return isEnabled('neon') ? 'neon' : (isEnabled('muse') ? 'muse' : AGENTS[0]); }
  var RELAY_AGENTS = ['grok', 'deepseek', 'perplexity']; // 무료 웹, 중계로 참여
  var TARGET_OF = { muse: 'muse', pickle: 'pickle', neon: 'neon', grok: 'grok', deepseek: 'deepseek', perplexity: 'perplexity' };
  var VALID_TARGETS = ['auto', 'muse', 'pickle', 'neon', 'grok', 'deepseek', 'perplexity'];
  function sideOf(source) {
    if (source === 'pickle') return 'pickle';
    if (RELAY_AGENTS.indexOf(source) >= 0) return source;
    if (source === 'neon') return 'neon';
    return 'muse';
  }
  function sideLabel(source) { return nameOf(sideOf(source)); }
  function roleOf(who) {
    return { neon: '팀장·최종 판단', muse: '단순 실행·보고', pickle: '수집·후보 등록',
      grok: '트렌드·X 실시간 (중계)', deepseek: '추론·코딩 (중계)', perplexity: '검색·출처 (중계)' }[who] || '';
  }
  function avatarOf(who) {
    return { me: '🙋', muse: '🎭', pickle: '🥒', neon: '💡', grok: '🚀', deepseek: '🧠', perplexity: '🔎' }[who] || '🎭';
  }
  function nameOf(who) {
    return { me: '나', neon: '네온 팀장', muse: '메타 뮤즈', pickle: '피클 AI',
      grok: 'Grok', deepseek: 'DeepSeek', perplexity: 'Perplexity' }[who] || '메타 뮤즈';
  }
  // 주제 키워드 라우팅: 가장 잘할 메인 AI가 첫 답변. @이름 명시가 최우선.
  function routeTopic(message) {
    var t = String(message || '').toLowerCase();
    var mention = t.match(/@(뮤즈|피클|네온|neon|그록|grok|딥시크|deepseek|퍼플렉시티|perplexity)/);
    if (mention) { var _m = { muse: 'muse', '뮤즈': 'muse', '피클': 'pickle', '네온': 'neon', neon: 'neon',
      '그록': 'grok', grok: 'grok', '딥시크': 'deepseek', deepseek: 'deepseek',
      '퍼플렉시티': 'perplexity', perplexity: 'perplexity' }[mention[1]]; return isEnabled(_m) ? _m : fallbackAgent(); }
    var rules = [
      ['neon', /블로그.*(원고|썸네일|요약카드)|원고|썸네일|요약카드|협상|전략|우선순위|최종 판단|방향 결정|아키텍처|고난도|코드 검증|단가|디버깅|\bqa\b|품질 검증|큰 금액|관계가 걸린/],
      ['muse', /네이버.*로그인|네이버 로그인 기반|이웃 댓글|네이버쇼핑/],
      ['perplexity', /검색|출처|최신 뉴스|팩트|사실 확인|언제|얼마|통계|자료 찾아/],
      ['grok', /트위터|\bx\b|트렌드|핫한|밈|실시간 반응|여론/],
      ['deepseek', /코드|코딩|버그|알고리즘|수학|계산|증명|추론/],
      ['pickle', /브라우저|사이트|스크랩|수집|후보 등록|로그인|클릭|캡처|가격 확인|재고|리서치/],
      ['muse', /단순 실행|크론|명확히 지시|실행해줘|등록해줘|신청해줘/]
    ];
    for (var i = 0; i < rules.length; i++) if (rules[i][1].test(t) && isEnabled(rules[i][0])) return rules[i][0];
    return fallbackAgent();
  }
  function resolveTarget(selected, message) {
    if (selected !== 'auto') return selected;
    var side = routeTopic(message);
    toast('✨ 자동 라우팅 → ' + nameOf(side) + ' (' + roleOf(side) + ') 첫 답변');
    return TARGET_OF[side];
  }

  // 증거 필수 보고: 완료 주장에는 링크/파일 경로/로그 중 하나가 있어야 한다.
  function hasEvidence(text) {
    return /https?:\/\/|~\/|\/workspace\/|파일\s*[:：]|로그\s*[:：]|sha\s*[:：]|commit|```/i.test(String(text || ''));
  }
  function needsEvidence(text) {
    return /완료|푸시했|배포했|적용했|등록했|보냈|done/i.test(String(text || '')) && !hasEvidence(text);
  }
  function snippet(text, limit) {
    var flat = String(text || '').replace(/\s+/g, ' ').trim();
    return flat.length > limit ? flat.slice(0, limit - 1) + '…' : flat;
  }

  function stripMeetingHeader(text) {
    if (!text) return '';
    var cleaned = String(text).replace(/^\[자동 회의\s*\d+\s*\/\s*\d+\]\s*주제\s*[:：]\s*/, '');
    var cut = cleaned.indexOf('\n\n[회의 규칙]');
    if (cut < 0) cut = cleaned.indexOf('\n\n[직전 답변');
    if (cut >= 0) cleaned = cleaned.slice(0, cut);
    return cleaned.trim();
  }

  function isNearBottom(node) {
    if (!node) return true;
    return node.scrollHeight - node.scrollTop - node.clientHeight < 90;
  }

  function scrollToBottom(node) {
    if (node) node.scrollTop = node.scrollHeight;
  }

  function configProblem() {
    var clientId = String(CFG.GOOGLE_CLIENT_ID || '');
    var relayUrl = String(CFG.RELAY_BASE_URL || '');
    if (!clientId || /YOUR_/i.test(clientId)) {
      return 'config.js의 GOOGLE_CLIENT_ID를 채워 주세요.';
    }
    if (!relayUrl || /YOUR[-_]/i.test(relayUrl)) {
      return 'config.js의 RELAY_BASE_URL을 채워 주세요.';
    }
    return '';
  }

  // ------------------------------------------------------------------ toast
  var toastTimer = null;
  function toast(message) {
    var node = $('toast');
    node.textContent = message;
    node.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      node.hidden = true;
    }, 3600);
  }

  // ------------------------------------------------------------------- api
  function api(path, options) {
    options = options || {};
    var base = String(CFG.RELAY_BASE_URL || '').replace(/\/+$/, '');
    if (base && /YOUR[-_]/i.test(base)) {
      return Promise.reject(new ApiError(0, 'config.js의 RELAY_BASE_URL을 채워 주세요.'));
    }
    var headers = { Accept: 'application/json' };
    var withAuth = options.auth !== false;
    if (withAuth) {
      if (!state.session || !state.session.token) {
        return Promise.reject(new ApiError(401, '로그인이 필요해요.'));
      }
      headers.Authorization = 'Bearer ' + state.session.token;
    }
    if (options.body) headers['Content-Type'] = 'application/json';

    return fetch(base + path, {
      method: options.method || 'GET',
      headers: headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      cache: 'no-store',
      mode: 'cors'
    }).then(
      function (response) {
        return response
          .json()
          .catch(function () {
            return null;
          })
          .then(function (data) {
            if (response.ok) return data || {};
            if (response.status === 401 && withAuth) {
              signOut('세션이 만료됐어요. 다시 로그인해 주세요.');
            }
            var detail = data && data.detail;
            if (typeof detail !== 'string') detail = '요청이 거절됐어요.';
            throw new ApiError(response.status, detail, response.headers.get('Retry-After'));
          });
      },
      function () {
        throw new ApiError(0, '서버에 연결하지 못했어요. 릴레이 주소와 네트워크를 확인해 주세요.');
      }
    );
  }

  // ------------------------------------------------------------------ auth
  function readSession() {
    try {
      var raw = sessionStorage.getItem(KEY.session);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.token) return null;
      return parsed;
    } catch (error) {
      return null;
    }
  }

  function saveSession(session) {
    state.session = session;
    sessionStorage.setItem(KEY.session, JSON.stringify(session));
  }

  function signOut(message) {
    state.session = null;
    state.items = [];
    state.local = [];
    state.ackSent = {};
    sessionStorage.removeItem(KEY.session);
    stopPolling();
    showLogin(message || '');
  }

  function showLogin(hint) {
    $('app-screen').hidden = true;
    $('login-screen').hidden = false;
    setLoginHint(hint || '');
    showLoginError('');
    if (window.google && window.google.accounts && window.google.accounts.id) {
      renderGoogleButton();
    }
  }

  function showApp() {
    $('login-screen').hidden = true;
    $('app-screen').hidden = false;
    $('user-email').textContent = state.session ? state.session.email : '';
    renderAll();
    startPolling();
  }

  function setLoginHint(text) {
    var node = $('login-hint');
    node.textContent = text || '';
    node.hidden = !text;
  }

  function showLoginError(text) {
    var node = $('login-error');
    node.textContent = text || '';
    node.hidden = !text;
  }

  function initGoogle() {
    var problem = configProblem();
    if (problem) {
      setLoginHint(problem);
      $('google-button').textContent = '';
      return;
    }
    var tries = 0;
    (function attempt() {
      tries += 1;
      if (window.google && window.google.accounts && window.google.accounts.id) {
        renderGoogleButton();
        return;
      }
      if (tries < 40) {
        setTimeout(attempt, 250);
      } else {
        setLoginHint('Google 로그인 스크립트를 불러오지 못했어요. 네트워크를 확인한 뒤 새로고침해 주세요.');
      }
    })();
  }

  function renderGoogleButton() {
    var target = $('google-button');
    target.textContent = '';
    try {
      window.google.accounts.id.initialize({
        client_id: CFG.GOOGLE_CLIENT_ID,
        callback: onCredential,
        ux_mode: 'popup',
        auto_select: false,
        cancel_on_tap_outside: true
      });
      window.google.accounts.id.renderButton(target, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        text: 'signin_with',
        shape: 'pill',
        logo_alignment: 'center',
        locale: 'ko',
        width: Math.max(200, Math.min(320, window.innerWidth - 96))
      });
    } catch (error) {
      setLoginHint('Google 로그인 버튼을 만들지 못했어요. config.js의 클라이언트 ID를 확인해 주세요.');
    }
  }

  function onCredential(response) {
    if (!response || !response.credential) {
      showLoginError('Google 로그인 응답을 받지 못했어요. 다시 시도해 주세요.');
      return;
    }
    showLoginError('');
    setLoginHint('로그인 확인 중…');
    api('/api/auth/google', {
      method: 'POST',
      auth: false,
      body: { credential: response.credential }
    })
      .then(function (data) {
        saveSession({ token: data.session_token, email: data.email, exp: data.expires_at });
        setLoginHint('');
        showApp();
        return syncFeed(true);
      })
      .catch(function (error) {
        var message =
          error && error.status === 403
            ? '이 이메일은 릴레이의 ALLOWED_EMAILS에 없어요.'
            : (error && error.message) || '로그인하지 못했어요.';
        showLoginError(message);
        setLoginHint('');
      });
  }

  // ------------------------------------------------------------- rendering
  function mergedItems() {
    var seen = {};
    var list = [];
    state.items.forEach(function (item) {
      if (item && item.id) {
        seen[item.id] = true;
        list.push(item);
      }
    });
    state.local.forEach(function (item) {
      if (item && item.id && !seen[item.id]) list.push(item);
    });
    list.sort(function (a, b) {
      return String(a.created_at || '').localeCompare(String(b.created_at || ''));
    });
    return list;
  }

  function visibleRoomItems() {
    var list = mergedItems();
    if (state.clearedUntil) {
      list = list.filter(function (item) {
        return String(item.created_at || '') > state.clearedUntil;
      });
    }
    return list;
  }

  function messageNode(who, text, badge, when, opts) {
    opts = opts || {};
    var row = el('div', 'msg ' + who);
    row.appendChild(el('div', 'avatar', avatarOf(who)));
    var body = el('div', 'msg-body');
    var meta = el('div', 'msg-meta');
    meta.appendChild(el('span', 'msg-name', nameOf(who)));
    if (roleOf(who)) meta.appendChild(el('span', 'msg-role', roleOf(who)));
    if (badge) meta.appendChild(el('span', 'badge', badge));
    var time = formatTime(when);
    if (time) meta.appendChild(el('span', 'msg-time', time));
    if (opts.evidenceWarn) meta.appendChild(el('span', 'badge evidence-warn', '⚠️ 증거 없음'));
    if (opts.evidenceOk) meta.appendChild(el('span', 'badge evidence-ok', '📎 증거 있음'));
    body.appendChild(meta);
    body.appendChild(el('div', 'bubble', text || ''));
    if (who !== 'me') {
      var replyBtn = el('button', 'reply-button', '↩ 답글');
      replyBtn.type = 'button';
      replyBtn.setAttribute('data-reply-who', who);
      replyBtn.setAttribute('data-reply-quote', encodeURIComponent(snippet(text, 120)));
      body.appendChild(replyBtn);
    }
    row.appendChild(body);
    return row;
  }

  function relayNode(text, pending) {
    var row = el('div', 'relay' + (pending ? ' pending' : ''));
    row.appendChild(el('span', '', text));
    return row;
  }

  function emptyNode(text) {
    return el('div', 'empty-state', text);
  }

  function renderRoom(thread) {
    thread.textContent = '';
    var ids = [];
    var items = visibleRoomItems();
    if (!items.length) {
      thread.appendChild(
        emptyNode(
          state.mode === 'meeting'
            ? (state.meetingMode === 'duo'
              ? '아직 회의가 없어요.\n주제를 입력하면 네온 팀장 ↔ 뮤즈 2인이 최대 ' + state.meetingTurns + '턴 토론하고 네온이 결정해요.'
              : '아직 회의가 없어요.\n주제를 입력하면 피클(팩트) → 뮤즈(실행 검토) → 네온 팀장(결정) 순으로 최대 ' + state.meetingTurns + '턴 토론해요.')
            : '아직 대화가 없어요.\n아래에 지시나 질문을 보내면 답이 여기에 쌓이고, 자동 회의로 토론도 열 수 있어요.'
        )
      );
      return ids;
    }

    var meetings = {};
    var order = [];
    items.forEach(function (item) {
      if (item.meeting_id) {
        if (!meetings[item.meeting_id]) {
          meetings[item.meeting_id] = [];
          order.push({ meeting: item.meeting_id });
        }
        meetings[item.meeting_id].push(item);
        ids.push(item.id);
      } else {
        order.push({ item: item });
        ids.push(item.id);
      }
    });

    order.forEach(function (entry) {
      if (entry.meeting) {
        renderMeeting(thread, meetings[entry.meeting]);
      } else {
        renderSingle(thread, entry.item);
      }
    });
    return ids;
  }

  function renderMeeting(thread, group) {
    group.sort(function (a, b) {
      return (a.turn_index || 0) - (b.turn_index || 0);
    });
    var first = group[0];
    var max = first.max_turns || group[group.length - 1].max_turns || state.meetingTurns;
    var mode = first.meeting_mode || group[group.length - 1].meeting_mode || state.meetingMode;
    var topic = stripMeetingHeader(first.message) || first.topic || '';
    var doneCount = group.filter(function (i) { return i.status === 'done' && i.reply; }).length;
    var head = el('div', 'meeting-head');
    head.appendChild(el('div', 'meeting-topic', '🤝 ' + topic));
    var bar = el('div', 'meeting-bar');
    var fill = el('div', 'meeting-fill');
    fill.style.width = Math.min(100, Math.round((doneCount / max) * 100)) + '%';
    bar.appendChild(fill); head.appendChild(bar);
    var duoPartner = first.duo_partner || 'neon';
    head.appendChild(el('div', 'meeting-meta', '진행 ' + doneCount + '/' + max + '턴 (턴 제한) · '
      + (mode === 'duo' ? '2인(' + nameOf(duoPartner) + '·뮤즈) ' : '3인(피클·뮤즈·네온) ')
      + '· 네온 [PASS] 후 합의 종료 · 종료 후 💡 네온 결정/배정'));
    var pendingItem = group.filter(function (i) { return i.status === 'pending'; })[0];
    if (pendingItem) {
      var rotation = mode === 'duo' ? [(first.duo_partner || 'neon'), 'muse'] : ['pickle', 'muse', 'neon'];
      var nextSide = sideOf(pendingItem.source);
      var queue = rotation.map(function (side, n) {
        return '✋ ' + nameOf(rotation[(rotation.indexOf(nextSide) + n) % rotation.length]);
      }).join(' → ');
      head.appendChild(el('div', 'meeting-queue', '발언 큐: ' + queue));
    }
    thread.appendChild(head);

    group.forEach(function (item) {
      var turn = item.turn_index || 1;
      var label = sideLabel(item.source);
      var pending = item.status === 'pending';
      thread.appendChild(
        relayNode(
          '🤝 회의 ' + turn + '/' + max + ' · ' + label + (pending ? '에게 전달 중' : ' 답변 도착'),
          pending
        )
      );
      if (!pending && item.reply) {
        thread.appendChild(
          messageNode(sideOf(item.source), item.reply, '회의 ' + turn + '/' + max, item.replied_at, {
            evidenceWarn: needsEvidence(item.reply),
            evidenceOk: hasEvidence(item.reply)
          })
        );
      }
    });
    var concl = conclusionNode(group, max);
    if (concl) thread.appendChild(concl);
  }

  function conclusionNode(group, max) {
    var done = group.filter(function (i) { return i.status === 'done' && i.reply; });
    if (!done.length) return null;
    var last = done[done.length - 1];
    var concluded = group.filter(function (i) { return i.meeting_concluded; })[0];
    var finished = done.length >= max || !!concluded;
    var early = concluded && concluded.conclusion_reason === 'consensus';
    var lines = String(last.reply).split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    var picked = lines.filter(function (l) { return /결론|액션|실행|반영|다음/.test(l); }).slice(0, 5);
    if (!finished && !picked.length) return null;
    var box = el('section', 'conclusion' + (finished ? ' finished' : ''));
    box.appendChild(el('div', 'conclusion-title', finished
      ? '✅ 결론 확정 (' + (early ? '합의 조기 종료' : '턴 제한 도달') + ') → 💡 네온 팀장 결정/배정 단계'
      : '📌 지금까지의 결론 · 액션 (네온 [PASS] 후 [합의]하면 조기 종료)'));
    if (finished) box.appendChild(el('div', 'conclusion-line',
      '💡 결정 담당: 네온 팀장 — 단순 실행은 뮤즈, 고난도·원고·협상은 네온이 맡도록 배정해요. 불가역 작업은 황성호 승인 전 실행 금지예요.'));
    (picked.length ? picked : lines.slice(-3)).forEach(function (l) {
      box.appendChild(el('div', 'conclusion-line', l));
    });
    var evidenceLine = null;
    done.forEach(function (i) {
      String(i.reply).split('\n').forEach(function (l) {
        if (!evidenceLine && hasEvidence(l)) evidenceLine = l.trim();
      });
    });
    box.appendChild(el('div', 'conclusion-evidence',
      evidenceLine ? '📎 증거: ' + snippet(evidenceLine, 160) : '⚠️ 증거 없음 — 완료 보고에 링크/파일/로그를 붙여 주세요'));
    var btn = el('button', 'copy-button', '결론 복사');
    btn.type = 'button';
    btn.addEventListener('click', function () {
      var text = (picked.length ? picked : lines.slice(-3)).join('\n');
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(function(){ toast('결론을 복사했어요'); });
    });
    box.appendChild(btn);
    return box;
  }
  function renderSingle(thread, item) {
    var label = sideLabel(item.source);
    if (item.kind === 'meeting_action') {
      var owner = sideOf(item.source);
      thread.appendChild(relayNode('💡 회의 결론 종료 → ' + nameOf(owner) + ' 결정/배정 단계', item.status !== 'done'));
      thread.appendChild(messageNode(owner, item.message, '결정·배정 지시', item.created_at));
      if (item.status === 'done' && item.reply) {
        thread.appendChild(messageNode(owner, item.reply, '결정·배정 보고', item.replied_at, {
          evidenceWarn: needsEvidence(item.reply),
          evidenceOk: hasEvidence(item.reply)
        }));
      } else {
        thread.appendChild(relayNode('⏳ ' + nameOf(owner) + '가 결론을 결정하고 실행 담당을 배정 중이에요', true));
      }
      return;
    }
    thread.appendChild(messageNode('me', item.message, '1회', item.created_at));
    if (item.status === 'done' && item.reply) {
      thread.appendChild(messageNode(sideOf(item.source), item.reply, '1회', item.replied_at, {
        evidenceWarn: needsEvidence(item.reply),
        evidenceOk: hasEvidence(item.reply)
      }));
    } else {
      thread.appendChild(relayNode('⏳ ' + label + ' 답변을 기다려요', true));
    }
  }

  function meetingGroups(items) {
    var meetings = {};
    var order = [];
    items.forEach(function (item) {
      if (!item.meeting_id) return;
      if (!meetings[item.meeting_id]) { meetings[item.meeting_id] = []; order.push(item.meeting_id); }
      meetings[item.meeting_id].push(item);
    });
    return order.map(function (id) {
      var group = meetings[id].slice().sort(function (a, b) { return (a.turn_index || 0) - (b.turn_index || 0); });
      var max = group[0].max_turns || group.length;
      var doneCount = group.filter(function (i) { return i.status === 'done' && i.reply; }).length;
      return {
        id: id, group: group, max: max, doneCount: doneCount,
        topic: stripMeetingHeader(group[0].message) || group[0].topic || '(주제 없음)',
        finished: doneCount >= max || group.some(function (i) { return i.meeting_concluded; }),
        early: group.some(function (i) { return i.meeting_concluded && i.conclusion_reason === 'consensus'; }),
        pendingSide: (group.filter(function (i) { return i.status === 'pending'; })[0] || {}).source
      };
    }).reverse();
  }

  function renderDashboard() {
    var agenda = $('dash-agenda');
    if (!agenda) return;
    var items = mergedItems();
    var meetings = meetingGroups(items);

    agenda.textContent = '';
    if (!meetings.length) agenda.appendChild(emptyNode('아직 안건(회의)이 없어요. 채팅방에서 자동 회의를 시작해 보세요.'));
    meetings.slice(0, 8).forEach(function (m) {
      var row = el('button', 'dash-row');
      row.type = 'button';
      row.setAttribute('data-goto-room', '1');
      var status = m.finished ? (m.early ? '✅ 합의 조기 종료 → 네온 결정/배정' : '✅ 완료 → 네온 결정/배정') : '💬 진행 ' + m.doneCount + '/' + m.max + '턴 · 다음 ' + nameOf(sideOf(m.pendingSide));
      row.appendChild(el('span', 'dash-row-main', m.topic));
      row.appendChild(el('span', 'dash-row-sub', status));
      agenda.appendChild(row);
    });

    var decisions = $('dash-decisions');
    decisions.textContent = '';
    var finished = meetings.filter(function (m) { return m.finished; });
    if (!finished.length) decisions.appendChild(emptyNode('새 결정 없음 — 회의가 끝나면 결론 카드가 여기에 모여요.'));
    finished.slice(0, 5).forEach(function (m) {
      var card = el('article', 'dash-decision');
      card.appendChild(el('div', 'dash-decision-topic', '✅ ' + m.topic));
      var concl = conclusionNode(m.group, m.max);
      if (concl) card.appendChild(concl);
      decisions.appendChild(card);
    });

    var agents = $('dash-agents');
    agents.textContent = '';
    AGENTS.forEach(function (side) {
      var mine = items.filter(function (i) { return sideOf(i.source) === side; });
      var pending = mine.filter(function (i) { return i.status === 'pending'; }).length;
      var doneItems = mine.filter(function (i) { return i.status === 'done' && i.reply; });
      var last = doneItems[doneItems.length - 1];
      var card = el('button', 'dash-agent ' + side + (state.dashboardSide === side ? ' selected' : ''));
      card.type = 'button';
      card.setAttribute('data-agent-card', side);
      card.appendChild(el('div', 'dash-agent-head', avatarOf(side) + ' ' + nameOf(side) + ' · ' + roleOf(side)));
      card.appendChild(el('div', 'dash-agent-stats',
        (pending ? '⏳ 대기 ' + pending + '건' : '대기 없음') + ' · 답변 ' + doneItems.length + '건'));
      card.appendChild(el('div', 'dash-agent-last', last ? snippet(last.reply, 90) : '아직 답변 없음'));
      agents.appendChild(card);
    });

    var detail = $('dash-detail');
    detail.textContent = '';
    var side = state.dashboardSide;
    detail.appendChild(el('h3', 'dash-detail-title', avatarOf(side) + ' ' + nameOf(side) + ' 최근 활동'));
    var recent = items.filter(function (i) { return sideOf(i.source) === side; }).slice(-6).reverse();
    if (!recent.length) detail.appendChild(emptyNode('아직 활동이 없어요.'));
    recent.forEach(function (item) {
      var row = el('div', 'dash-detail-row');
      var label = item.meeting_id
        ? '🤝 회의 ' + (item.turn_index || '?') + '/' + (item.max_turns || '?') + ' · ' + snippet(item.topic || stripMeetingHeader(item.message), 60)
        : '💬 ' + snippet(item.message, 60);
      row.appendChild(el('div', 'dash-detail-main', label));
      row.appendChild(el('div', 'dash-detail-sub',
        (item.status === 'done' && item.reply
          ? (needsEvidence(item.reply) ? '⚠️ 증거 없음 · ' : hasEvidence(item.reply) ? '📎 증거 있음 · ' : '') + snippet(item.reply, 110)
          : '⏳ 답변 대기 중') +
        (formatTime(item.replied_at || item.created_at) ? ' · ' + formatTime(item.replied_at || item.created_at) : '')));
      detail.appendChild(row);
    });
  }

  function renderAll() {
    var thread = $('room-thread');
    var threadAtBottom = isNearBottom(thread);
    var roomIds = renderRoom(thread);
    renderDashboard();
    if (threadAtBottom) scrollToBottom(thread);
    state.renderedIds = roomIds;
    syncComposerUI();
    updateStatus();
    ackRendered();
  }

  function updateStatus() {
    var node = $('room-status');
    var pending = state.items.filter(function (item) {
      return item.status === 'pending';
    });
    var syncLabel = state.lastSync ? ' · ' + formatTime(state.lastSync) + ' 동기화' : '';
    var now = Date.now(), online = 0, waiting = 0;
    AGENTS.forEach(function (side) {
      var mine = state.items.filter(function (i) { return sideOf(i.source) === side; });
      var pend = mine.filter(function (i) { return i.status === 'pending'; }).length;
      var lastAt = mine.reduce(function (m, i) {
        var t = new Date(i.replied_at || i.created_at || 0).getTime();
        return t > m ? t : m;
      }, 0);
      var recent = lastAt && now - lastAt < 30 * 60 * 1000;
      var label, cls;
      if (pend) { label = '⏳ 작업 중 ' + pend + '건'; cls = 'busy'; waiting++; }
      else if (RELAY_AGENTS.indexOf(side) >= 0) { label = recent ? '🟢 중계 응답함' : '⚪ 중계 대기 (무료)'; cls = recent ? 'online' : 'relay'; if (recent) online++; }
      else if (recent) { label = '🟢 온라인'; cls = 'online'; online++; }
      else { label = '⚪ 대기'; cls = 'idle'; }
      document.querySelectorAll('[data-role-dot="' + side + '"]').forEach(function (dot) {
        dot.className = 'role-dot ' + cls + (pend ? ' active' : '');
        dot.title = nameOf(side) + ' · ' + label;
      });
      document.querySelectorAll('[data-role-status="' + side + '"]').forEach(function (n) { n.textContent = label; });
    });
    var bar = $('participant-bar');
    var relayOn = RELAY_AGENTS.filter(isEnabled);
    if (bar) bar.textContent = '👥 참여 ' + AGENTS.length + '명 (나 + AI ' + AGENTS.length + ': ' +
      AGENTS.map(nameOf).join('·') + ') · 🟢 온라인 ' + online + ' · ⏳ 작업 중 ' + waiting +
      (relayOn.length ? ' · ⚪ 중계 대기 ' + relayOn.length + ' (' + relayOn.map(nameOf).join('·') + ' 무료)' : '') + syncLabel;
    if (pending.length) {
      var sides = [];
      pending.forEach(function (item) {
        var label = sideLabel(item.source);
        if (sides.indexOf(label) < 0) sides.push(label);
      });
      node.textContent = '다음 답변을 기다려요 · ' + sides.join(', ') + syncLabel;
      node.classList.add('waiting');
    } else {
      node.textContent = '대기 중인 답변이 없어요' + syncLabel;
      node.classList.remove('waiting');
    }
  }

  function ackRendered() {
    var ids = [];
    var seen = {};
    state.renderedIds.forEach(function (id) {
      if (!id || seen[id] || state.ackSent[id]) return;
      seen[id] = true;
      var item = findItem(id);
      if (item && item.acked) {
        state.ackSent[id] = true;
        return;
      }
      ids.push(id);
    });
    if (!ids.length) return;
    ids.forEach(function (id) {
      state.ackSent[id] = true;
    });
    api('/api/muse-chat/ack', { method: 'POST', body: { ids: ids } }).catch(function () {
      ids.forEach(function (id) {
        delete state.ackSent[id];
      });
    });
  }

  function findItem(id) {
    for (var i = 0; i < state.items.length; i += 1) {
      if (state.items[i].id === id) return state.items[i];
    }
    for (var j = 0; j < state.local.length; j += 1) {
      if (state.local[j].id === id) return state.local[j];
    }
    return null;
  }

  // ------------------------------------------------------------------ sync
  function syncFeed(silent) {
    if (!state.session) return Promise.resolve();
    return api('/api/agent-chat/feed?limit=100')
      .then(function (data) {
        state.items = Array.isArray(data.items) ? data.items : [];
        var known = {};
        state.items.forEach(function (item) {
          known[item.id] = true;
        });
        state.local = state.local.filter(function (item) {
          return !known[item.id];
        });
        state.lastSync = new Date();
        renderAll();
      })
      .catch(function (error) {
        if (error && error.status === 401) return;
        var message =
          error && error.status === 429
            ? '요청이 잠시 몰렸어요. ' + (error.retryAfter || 60) + '초 뒤에 다시 시도할게요.'
            : (error && error.message) || '동기화하지 못했어요.';
        if (!silent) toast(message);
        var status = $('room-status');
        status.classList.add('waiting');
        status.textContent = '연결이 잠시 끊겼어요 · ' + message;
      });
  }

  function startPolling() {
    stopPolling();
    var interval = POLL_MS;
    state.timer = setInterval(function () {
      if (document.hidden) return;
      syncFeed(true);
    }, interval);
  }

  function stopPolling() {
    if (state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
  }

  // ------------------------------------------------------------------ send
  function submitInstruction(payload, input) {
    if (state.sending) return Promise.resolve();
    state.sending = true;
    updateSendButtons();
    return api('/api/muse-chat/send', { method: 'POST', body: payload })
      .then(function (data) {
        if (data && data.item) state.local.push(data.item);
        if (data && Array.isArray(data.wake) && data.wake.length) {
          var woken = data.wake.filter(function (w) { return w.dispatched; })
            .map(function (w) { return nameOf(w.agent); });
          if (woken.length) toast('🔔 ' + woken.join(', ') + ' 깨움 전송 (@호출 웹훅)');
        }
        input.value = '';
        autosize(input);
        renderAll();
        scrollToBottom($('room-thread'));
        return syncFeed(true);
      })
      .catch(function (error) {
        var message =
          error && error.status === 429
            ? '요청이 몰려서 보내지 못했어요. ' + (error.retryAfter || 60) + '초 뒤에 다시 시도해 주세요.'
            : (error && error.message) || '보내지 못했어요.';
        toast(message);
      })
      .then(function () {
        state.sending = false;
        updateSendButtons();
      });
  }

  function updateSendButtons() {
    var roomInput = $('room-input');
    $('room-send').disabled = state.sending || !roomInput.value.trim();
  }

  function autosize(node) {
    node.style.height = 'auto';
    node.style.height = Math.min(node.scrollHeight, 132) + 'px';
  }

  // -------------------------------------------------------------------- ui
  function syncComposerUI() {
    $('mode-once').classList.toggle('active', state.mode === 'once');
    $('mode-meeting').classList.toggle('active', state.mode === 'meeting');
    $('mode-once').setAttribute('aria-pressed', String(state.mode === 'once'));
    $('mode-meeting').setAttribute('aria-pressed', String(state.mode === 'meeting'));
    $('meeting-pills').hidden = state.mode !== 'meeting';
    $('meeting-mode').hidden = state.mode !== 'meeting';
    $('room-target-row').hidden = state.mode !== 'once';

    // 네온이 꺼져 있으면 3인 순환이 성립하지 않는다 → 2인 모드로 고정
    if (!isEnabled('neon') && state.meetingMode === 'trio') state.meetingMode = 'duo';

    Array.prototype.forEach.call(document.querySelectorAll('.pill[data-turns]'), function (button) {
      button.classList.toggle('active', Number(button.getAttribute('data-turns')) === state.meetingTurns);
    });
    Array.prototype.forEach.call(document.querySelectorAll('.pill[data-meeting-mode]'), function (button) {
      var mode = button.getAttribute('data-meeting-mode');
      var on = mode === state.meetingMode;
      button.classList.toggle('active', on);
      button.setAttribute('aria-pressed', String(on));
      if (mode === 'trio') button.hidden = !isEnabled('neon');
    });
    var modeNote = $('meeting-mode-note');
    if (modeNote) {
      modeNote.textContent = state.meetingMode === 'duo'
        ? '네온 팀장 ↔ 뮤즈 2인 교대 · 네온이 결정'
        : '피클 → 뮤즈 → 네온 순환 · 네온 최종 결정';
    }

    var hint = $('room-hint');
    var input = $('room-input');
    if (state.mode === 'meeting') {
      hint.textContent = state.meetingMode === 'duo'
        ? '🤝 2인 회의예요. 네온 팀장과 뮤즈가 최대 ' + state.meetingTurns + '턴 교대로 붙고, 네온 [PASS] 후 합의하면 조기 종료돼요. 종료 후 네온이 결정하고 실행 담당을 배정해요.'
        : '🤝 최대 ' + state.meetingTurns + '턴 자동 회의예요. 피클 팩트 → 뮤즈 실행 검토 → 네온 결정 순으로 돌고, 네온 [PASS] 후 합의하면 조기 종료돼요.';
      input.placeholder = (state.meetingMode === 'duo' ? '끝장토론 주제를 입력하세요 (2인 · 최대 ' : '회의 주제를 입력하세요 (최대 ') + state.meetingTurns + '턴)';
    } else {
      var name = state.roomTarget === 'auto' ? '✨ 자동 (주제에 맞는 메인 AI)' : nameOf(sideOf(state.roomTarget));
      hint.textContent = name + '에게 지시·질문을 한 번 보내고 답을 받아요. 전략·원고·협상은 네온, 명확한 단순 실행은 뮤즈가 맡아요.';
      input.placeholder = name + '에게 한 번 물어보기…';
    }

    $('room-target').value = state.roomTarget;
    $('undo-clear').hidden = !state.clearedUntil;
    updateSendButtons();
  }

  function setTab(tab) {
    state.tab = tab === 'dashboard' ? 'dashboard' : 'room';
    ['dashboard', 'room'].forEach(function (name) {
      $('tab-' + name).classList.toggle('active', state.tab === name);
      $('tab-' + name).setAttribute('aria-selected', String(state.tab === name));
      $('panel-' + name).hidden = state.tab !== name;
    });
    if (state.session) {
      startPolling();
      syncFeed(true);
      if (state.tab === 'room') scrollToBottom($('room-thread'));
    }
  }

  function setMode(mode) {
    state.mode = mode === 'meeting' ? 'meeting' : 'once';
    sessionStorage.setItem(KEY.mode, state.mode);
    syncComposerUI();
  }

  function setMeetingTurns(turns) {
    if (MEETING_OPTIONS.indexOf(turns) < 0) turns = 4;
    state.meetingTurns = turns;
    sessionStorage.setItem(KEY.turns, String(turns));
    syncComposerUI();
  }

  function setMeetingMode(mode) {
    state.meetingMode = MEETING_MODES.indexOf(mode) >= 0 ? mode : 'trio';
    sessionStorage.setItem(KEY.meetingMode, state.meetingMode);
    syncComposerUI();
  }


  // ------------------------------------------------------------------ theme
  // auto(시스템) → dark → light 순환, localStorage 저장. data-theme가 없으면 auto.
  function themePref() {
    try {
      var t = localStorage.getItem(KEY.theme);
      return t === 'dark' || t === 'light' ? t : 'auto';
    } catch (e) { return 'auto'; }
  }
  function applyTheme() {
    var pref = themePref();
    if (pref === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', pref);
    var label = pref === 'dark' ? '🌙 다크' : pref === 'light' ? '☀️ 라이트' : '🌓 자동';
    document.querySelectorAll('.theme-toggle').forEach(function (b) { b.textContent = label; });
  }
  function cycleTheme() {
    var next = themePref() === 'auto' ? 'dark' : themePref() === 'dark' ? 'light' : 'auto';
    try {
      if (next === 'auto') localStorage.removeItem(KEY.theme);
      else localStorage.setItem(KEY.theme, next);
    } catch (e) {}
    applyTheme();
    toast(next === 'dark' ? '🌙 다크모드' : next === 'light' ? '☀️ 라이트모드' : '🌓 자동 (시스템 설정 따름)');
  }

  // ------------------------------------------------------------------ boot
  function bindEvents() {
    $('tab-dashboard').addEventListener('click', function () {
      setTab('dashboard');
    });
    document.addEventListener('click', function (event) {
      var agentCard = event.target.closest('[data-agent-card]');
      if (agentCard) {
        state.dashboardSide = agentCard.getAttribute('data-agent-card');
        renderDashboard();
        if (state.tab !== 'dashboard') setTab('dashboard');
        return;
      }
      if (event.target.closest('[data-goto-room]')) { setTab('room'); return; }
      var replyBtn = event.target.closest('.reply-button');
      if (replyBtn) {
        var who = replyBtn.getAttribute('data-reply-who');
        var quote = decodeURIComponent(replyBtn.getAttribute('data-reply-quote') || '');
        setTab('room');
        setMode('once');
        state.roomTarget = TARGET_OF[who] || 'muse';
        sessionStorage.setItem(KEY.roomTarget, state.roomTarget);
        var input = $('room-input');
        input.value = '@' + nameOf(who) + ' > ' + quote + '\n';
        syncComposerUI();
        autosize(input);
        input.focus();
      }
    });
    $('tab-room').addEventListener('click', function () {
      setTab('room');
    });

    $('mode-once').addEventListener('click', function () {
      setMode('once');
    });
    $('mode-meeting').addEventListener('click', function () {
      setMode('meeting');
    });

    Array.prototype.forEach.call(document.querySelectorAll('.pill[data-turns]'), function (button) {
      button.addEventListener('click', function () {
        setMeetingTurns(Number(button.getAttribute('data-turns')));
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll('.pill[data-meeting-mode]'), function (button) {
      button.addEventListener('click', function () {
        setMeetingMode(button.getAttribute('data-meeting-mode'));
      });
    });

    $('room-target').addEventListener('change', function (event) {
      state.roomTarget = VALID_TARGETS.indexOf(event.target.value) >= 0 ? event.target.value : 'auto';
      sessionStorage.setItem(KEY.roomTarget, state.roomTarget);
      syncComposerUI();
    });

    $('room-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var input = $('room-input');
      var message = input.value.trim();
      if (!message || state.sending) return;
      var payload;
      if (state.mode === 'meeting') {
        if (state.meetingMode === 'duo') {
          // 2인 회의: 네온 팀장이 먼저 열고 뮤즈와 교대한다
          toast('🤝 2인 회의 — 네온 팀장이 먼저 엽니다');
          payload = { message: message, meeting_turns: state.meetingTurns, target: 'neon', meeting_mode: 'duo', duo_partner: 'neon' };
        } else {
          // trio는 피클(팩트) → 뮤즈(실행 검토) → 네온(결정) 고정 순서로 연다
          toast('🤝 3인 회의 — 피클이 먼저 엽니다');
          payload = { message: message, meeting_turns: state.meetingTurns, target: 'pickle', meeting_mode: 'trio' };
        }
      } else {
        payload = { message: message, target: resolveTarget(state.roomTarget, message), meeting_turns: 1 };
      }
      submitInstruction(payload, input);
    });

    ['room-input'].forEach(function (id) {
      var input = $(id);
      input.addEventListener('input', function () {
        autosize(input);
        updateSendButtons();
      });
      input.addEventListener('keydown', function (event) {
        var desktop = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
        if (event.key === 'Enter' && !event.shiftKey && desktop) {
          event.preventDefault();
          var form = input.closest('form');
          if (form) form.dispatchEvent(new Event('submit', { cancelable: true }));
        }
      });
    });

    $('clear-view').addEventListener('click', function () {
      var items = visibleRoomItems();
      var last = items.length ? String(items[items.length - 1].created_at || '') : '';
      state.clearedUntil = last || new Date().toISOString();
      sessionStorage.setItem(KEY.clear, state.clearedUntil);
      renderAll();
    });

    $('undo-clear').addEventListener('click', function () {
      state.clearedUntil = null;
      sessionStorage.removeItem(KEY.clear);
      renderAll();
    });

    $('logout-button').addEventListener('click', function () {
      signOut('');
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && state.session) syncFeed(true);
    });
  }

  function applyAgentConfig() {
    ALL_AGENTS.forEach(function (a) {
      if (isEnabled(a)) return;
      document.querySelectorAll('[data-agent-card="' + a + '"]').forEach(function (n) { n.hidden = true; });
      document.querySelectorAll('option[value="' + TARGET_OF[a] + '"]').forEach(function (n) { n.remove(); });
    });
    var cards = document.querySelector('.role-cards');
    if (cards) cards.style.gridTemplateColumns = 'repeat(' + Math.min(3, AGENTS.length) + ',1fr)';
    if (!isEnabled(state.dashboardSide)) state.dashboardSide = fallbackAgent();
  }
  function boot() {
    applyTheme();
    document.querySelectorAll('.theme-toggle').forEach(function (b) {
      b.addEventListener('click', cycleTheme);
    });
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      var onScheme = function () { if (themePref() === 'auto') applyTheme(); };
      if (mq.addEventListener) mq.addEventListener('change', onScheme);
      else if (mq.addListener) mq.addListener(onScheme);
    }
    applyAgentConfig();
    bindEvents();
    state.mode = sessionStorage.getItem(KEY.mode) === 'meeting' ? 'meeting' : 'once';
    var turns = parseInt(sessionStorage.getItem(KEY.turns), 10);
    state.meetingTurns = MEETING_OPTIONS.indexOf(turns) >= 0 ? turns : 4;
    var savedMode = sessionStorage.getItem(KEY.meetingMode);
    state.meetingMode = MEETING_MODES.indexOf(savedMode) >= 0 ? savedMode : 'trio';
    var roomTarget = sessionStorage.getItem(KEY.roomTarget);
    state.roomTarget = VALID_TARGETS.indexOf(roomTarget) >= 0 ? roomTarget : 'auto';
    state.clearedUntil = sessionStorage.getItem(KEY.clear) || null;
    syncComposerUI();

    var saved = readSession();
    if (saved && saved.token && Number(saved.exp) * 1000 > Date.now() + 5000) {
      state.session = saved;
      showApp();
      syncFeed(true);
    } else {
      if (saved) sessionStorage.removeItem(KEY.session);
      showLogin('');
      initGoogle();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
