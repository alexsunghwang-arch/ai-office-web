/* AI 비서실 대시보드 — Google 로그인 게이트 + 비서실 지시 / 에이전트 채팅방 */
(function () {
  'use strict';

  var CFG = window.AI_OFFICE_CONFIG || {};
  var KEY = {
    session: 'ai_office_session',
    mode: 'ai_office_mode',
    turns: 'ai_office_meeting_turns',
    clear: 'ai_office_cleared_until',
    officeTarget: 'ai_office_office_target',
    roomTarget: 'ai_office_room_target'
  };
  var POLL_MS = { office: 25000, room: 28000 };
  var MEETING_OPTIONS = [4, 6, 8];

  var state = {
    session: null,
    tab: 'office',
    mode: 'once',
    meetingTurns: 4,
    officeTarget: 'pickle',
    roomTarget: 'pickle',
    items: [],
    local: [],
    ackSent: {},
    clearedUntil: null,
    timer: null,
    lastSync: null,
    sending: false,
    renderedIds: []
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

  function sideOf(source) {
    if (source === 'pickle') return 'pickle';
    if (String(source || '').indexOf('gemini') === 0) return 'gemini';
    return 'muse';
  }
  function sideLabel(source) {
    var side = sideOf(source);
    return side === 'pickle' ? '피클AI' : side === 'gemini' ? 'Gemini' : '메타 뮤즈';
  }
  function roleOf(who) {
    if (who === 'pickle') return '수집·브라우저';
    if (who === 'gemini') return '전략·비판';
    if (who === 'muse') return '실행·기획';
    return '';
  }
  function avatarOf(who) {
    if (who === 'me') return '🙋';
    if (who === 'pickle') return '🥒';
    if (who === 'gemini') return '✨';
    return '🎭';
  }
  function nameOf(who) {
    if (who === 'me') return '나';
    if (who === 'pickle') return '피클 AI';
    if (who === 'gemini') return 'Gemini';
    return '메타 뮤즈';
  }

  function stripMeetingHeader(text) {
    if (!text) return '';
    var cleaned = String(text).replace(/^\[자동 회의\s*\d+\s*\/\s*\d+\]\s*주제\s*[:：]\s*/, '');
    var cut = cleaned.indexOf('\n\n[직전 답변');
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

  function messageNode(who, text, badge, when) {
    var row = el('div', 'msg ' + who);
    row.appendChild(el('div', 'avatar', avatarOf(who)));
    var body = el('div', 'msg-body');
    var meta = el('div', 'msg-meta');
    meta.appendChild(el('span', 'msg-name', nameOf(who)));
    if (roleOf(who)) meta.appendChild(el('span', 'msg-role', roleOf(who)));
    if (badge) meta.appendChild(el('span', 'badge', badge));
    var time = formatTime(when);
    if (time) meta.appendChild(el('span', 'msg-time', time));
    body.appendChild(meta);
    body.appendChild(el('div', 'bubble', text || ''));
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
            ? '아직 회의가 없어요.\n주제를 입력하면 뮤즈(실행) → 피클(수집) → Gemini(전략) 순으로 최대 ' + state.meetingTurns + '턴 토론해요.'
            : '아직 대화가 없어요.\n아래에 질문을 보내면 답이 여기에 쌓여요.'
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
    var topic = stripMeetingHeader(first.message) || first.topic || '';
    var doneCount = group.filter(function (i) { return i.status === 'done' && i.reply; }).length;
    var head = el('div', 'meeting-head');
    head.appendChild(el('div', 'meeting-topic', '🤝 ' + topic));
    var bar = el('div', 'meeting-bar');
    var fill = el('div', 'meeting-fill');
    fill.style.width = Math.min(100, Math.round((doneCount / max) * 100)) + '%';
    bar.appendChild(fill); head.appendChild(bar);
    head.appendChild(el('div', 'meeting-meta', '진행 ' + doneCount + '/' + max + '턴 · 뮤즈 실행 → 피클 수집 → Gemini 전략'));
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
          messageNode(sideOf(item.source), item.reply, '회의 ' + turn + '/' + max, item.replied_at)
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
    var finished = done.length >= max;
    var lines = String(last.reply).split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    var picked = lines.filter(function (l) { return /결론|액션|실행|반영|다음/.test(l); }).slice(0, 5);
    if (!finished && !picked.length) return null;
    var box = el('section', 'conclusion' + (finished ? ' finished' : ''));
    box.appendChild(el('div', 'conclusion-title', finished ? '✅ 결론 · 실행 액션 (뮤즈 반영)' : '📌 지금까지의 결론 · 액션'));
    (picked.length ? picked : lines.slice(-3)).forEach(function (l) {
      box.appendChild(el('div', 'conclusion-line', l));
    });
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
    thread.appendChild(messageNode('me', item.message, '1회', item.created_at));
    if (item.status === 'done' && item.reply) {
      thread.appendChild(messageNode(sideOf(item.source), item.reply, '1회', item.replied_at));
    } else {
      thread.appendChild(relayNode('⏳ ' + label + ' 답변을 기다려요', true));
    }
  }

  function renderOffice(list) {
    var ids = [];
    list.textContent = '';
    var items = mergedItems().filter(function (item) {
      return !item.meeting_id;
    });
    if (!items.length) {
      list.appendChild(
        emptyNode('아직 지시가 없어요.\n아래에서 뮤즈·피클·Gemini 중 골라 한 번 보내 보세요.')
      );
      return ids;
    }
    items.forEach(function (item) {
      ids.push(item.id);
      var card = el('article', 'instruction');
      var top = el('div', 'instruction-top');
      top.appendChild(el('span', 'chip ' + sideOf(item.source), sideLabel(item.source)));
      var done = item.status === 'done';
      top.appendChild(el('span', 'chip ' + (done ? 'done' : 'pending'), done ? '답변 도착' : '대기 중'));
      var time = formatTime(item.status === 'done' ? item.replied_at : item.created_at);
      if (time) top.appendChild(el('span', 'instruction-time', time));
      card.appendChild(top);
      card.appendChild(el('div', 'instruction-text', item.message));
      if (done && item.reply) {
        card.appendChild(el('div', 'instruction-reply', item.reply));
      } else {
        card.appendChild(
          el('div', 'instruction-waiting', '⏳ ' + sideLabel(item.source) + ' 답변을 기다리고 있어요')
        );
      }
      list.appendChild(card);
    });
    return ids;
  }

  function renderAll() {
    var thread = $('room-thread');
    var officeList = $('office-list');
    var threadAtBottom = isNearBottom(thread);
    var officeAtBottom = isNearBottom(officeList);

    var roomIds = renderRoom(thread);
    var officeIds = renderOffice(officeList);

    if (threadAtBottom) scrollToBottom(thread);
    if (officeAtBottom) scrollToBottom(officeList);

    state.renderedIds = roomIds.concat(officeIds);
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
    document.querySelectorAll('[data-role-dot]').forEach(function (dot) {
      var side = dot.getAttribute('data-role-dot');
      dot.classList.toggle('active', pending.some(function (i) { return sideOf(i.source) === side; }));
    });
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
    var interval = state.tab === 'room' ? POLL_MS.room : POLL_MS.office;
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
        input.value = '';
        autosize(input);
        renderAll();
        scrollToBottom(state.tab === 'room' ? $('room-thread') : $('office-list'));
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
    var officeInput = $('office-input');
    var roomInput = $('room-input');
    $('office-send').disabled = state.sending || !officeInput.value.trim();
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
    $('room-target-row').hidden = state.mode !== 'once';

    Array.prototype.forEach.call(document.querySelectorAll('.pill'), function (button) {
      button.classList.toggle('active', Number(button.getAttribute('data-turns')) === state.meetingTurns);
    });

    var hint = $('room-hint');
    var input = $('room-input');
    if (state.mode === 'meeting') {
      hint.textContent =
        '🤝 최대 ' + state.meetingTurns + '턴 자동 회의예요. 뮤즈(실행) → 피클(수집) → Gemini(전략) 순환 후 결론을 뮤즈가 반영해요.';
      input.placeholder = '회의 주제를 입력하세요 (최대 ' + state.meetingTurns + '턴)';
    } else {
      var name = state.roomTarget === 'pickle' ? '피클 AI' : state.roomTarget === 'gemini-1' ? 'Gemini' : '메타 뮤즈';
      hint.textContent = name + '에게 한 번 묻고 답을 받아요.';
      input.placeholder = name + '에게 한 번 물어보기…';
    }

    $('room-target').value = state.roomTarget;
    $('office-target').value = state.officeTarget;
    $('undo-clear').hidden = !state.clearedUntil;
    updateSendButtons();
  }

  function setTab(tab) {
    state.tab = tab === 'room' ? 'room' : 'office';
    $('tab-office').classList.toggle('active', state.tab === 'office');
    $('tab-room').classList.toggle('active', state.tab === 'room');
    $('tab-office').setAttribute('aria-selected', String(state.tab === 'office'));
    $('tab-room').setAttribute('aria-selected', String(state.tab === 'room'));
    $('panel-office').hidden = state.tab !== 'office';
    $('panel-room').hidden = state.tab !== 'room';
    if (state.session) {
      startPolling();
      syncFeed(true);
      scrollToBottom(state.tab === 'room' ? $('room-thread') : $('office-list'));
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

  // ------------------------------------------------------------------ boot
  function bindEvents() {
    $('tab-office').addEventListener('click', function () {
      setTab('office');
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

    Array.prototype.forEach.call(document.querySelectorAll('.pill'), function (button) {
      button.addEventListener('click', function () {
        setMeetingTurns(Number(button.getAttribute('data-turns')));
      });
    });

    $('room-target').addEventListener('change', function (event) {
      state.roomTarget = ['pickle','gemini-1'].indexOf(event.target.value) >= 0 ? event.target.value : 'muse';
      sessionStorage.setItem(KEY.roomTarget, state.roomTarget);
      syncComposerUI();
    });

    $('office-target').addEventListener('change', function (event) {
      state.officeTarget = ['pickle','gemini-1'].indexOf(event.target.value) >= 0 ? event.target.value : 'muse';
      sessionStorage.setItem(KEY.officeTarget, state.officeTarget);
    });

    $('office-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var input = $('office-input');
      var message = input.value.trim();
      if (!message || state.sending) return;
      submitInstruction(
        { message: message, target: state.officeTarget, meeting_turns: 1 },
        input
      );
    });

    $('room-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var input = $('room-input');
      var message = input.value.trim();
      if (!message || state.sending) return;
      var payload;
      if (state.mode === 'meeting') {
        payload = { message: message, meeting_turns: state.meetingTurns, target: 'muse' };
      } else {
        payload = { message: message, target: state.roomTarget, meeting_turns: 1 };
      }
      submitInstruction(payload, input);
    });

    ['office-input', 'room-input'].forEach(function (id) {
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

  function boot() {
    bindEvents();
    state.mode = sessionStorage.getItem(KEY.mode) === 'meeting' ? 'meeting' : 'once';
    var turns = parseInt(sessionStorage.getItem(KEY.turns), 10);
    state.meetingTurns = MEETING_OPTIONS.indexOf(turns) >= 0 ? turns : 4;
    var officeTarget = sessionStorage.getItem(KEY.officeTarget);
    var roomTarget = sessionStorage.getItem(KEY.roomTarget);
    state.officeTarget = ['muse','gemini-1'].indexOf(officeTarget) >= 0 ? officeTarget : 'pickle';
    state.roomTarget = ['muse','gemini-1'].indexOf(roomTarget) >= 0 ? roomTarget : 'pickle';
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
