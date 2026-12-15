// 화면 코드: Supabase 를 직접 부르지 않고 백엔드 /api 로만 요청합니다.
// 로그인 토큰은 httpOnly 쿠키에 있어 이 코드에서는 볼 수 없습니다 (브라우저가 알아서 같이 보냄).
const state = { view: 'all', q: '', tag: '', authMode: 'login' };

const $ = (sel) => document.querySelector(sel);
const listEl = $('#list');
const statusEl = $('#status');
const tagBarEl = $('#tag-bar');
const formError = $('#form-error');

// ---------- API 호출 ----------
class AuthRequired extends Error {}

async function api(path, options = {}) {
  const method = options.method || 'GET';
  const res = await fetch('/api' + path, {
    method,
    // 읽기 외의 요청은 항상 JSON 으로 (백엔드가 그 외는 거절함)
    headers: method === 'GET' ? undefined : { 'Content-Type': 'application/json' },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/auth/login') && !path.startsWith('/auth/signup')) {
    showAuth(data.error);
    throw new AuthRequired(data.error);
  }
  if (!res.ok) throw new Error(data.error || `요청 실패 (${res.status})`);
  return data;
}

// ---------- 화면 전환 ----------
function showAuth(message) {
  $('#boot').hidden = true;
  $('#app-view').hidden = true;
  $('#auth-view').hidden = false;
  $('#auth-error').textContent = message && message !== '로그인이 필요합니다.' ? message : '';
  $('#email').focus();
}

// mode: 'local' = 내 컴퓨터 SQLite(로그인 없음), 'supabase' = 클라우드 + 로그인
function showApp(email, mode = 'supabase', startedAt = '') {
  $('#server-info').textContent = startedAt ? `서버 시작: ${startedAt}` : '';
  $('#boot').hidden = true;
  $('#auth-view').hidden = true;
  $('#app-view').hidden = false;
  const local = mode === 'local';
  $('#mode-badge').textContent = local ? '로컬 SQLite (todo.db)' : 'Supabase 클라우드';
  $('#mode-badge').className = 'badge ' + (local ? 'local' : 'cloud');
  $('#user-email').textContent = local ? '' : email;
  $('#logout').hidden = local;
  refresh();
}

function setAuthMode(mode) {
  state.authMode = mode;
  const signup = mode === 'signup';
  $('#auth-title').textContent = signup ? '회원가입' : '로그인';
  $('#auth-submit').textContent = signup ? '가입하기' : '로그인';
  $('#auth-switch-text').textContent = signup ? '이미 계정이 있나요?' : '계정이 없나요?';
  $('#auth-switch').textContent = signup ? '로그인' : '회원가입';
  $('#password').autocomplete = signup ? 'new-password' : 'current-password';
  $('#auth-error').textContent = '';
}

$('#auth-switch').addEventListener('click', () => {
  setAuthMode(state.authMode === 'login' ? 'signup' : 'login');
  $('#auth-info').textContent = '';
});

$('#auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('#email').value.trim();
  const password = $('#password').value;
  const err = $('#auth-error');
  const info = $('#auth-info');
  err.textContent = '';
  info.textContent = '';
  if (!email || !email.includes('@')) { err.textContent = '이메일을 입력하세요.'; return; }
  if (password.length < 6) { err.textContent = '비밀번호는 6자 이상이어야 합니다.'; return; }

  const btn = $('#auth-submit');
  btn.disabled = true;
  try {
    const path = state.authMode === 'signup' ? '/auth/signup' : '/auth/login';
    const data = await api(path, { method: 'POST', body: { email, password } });
    $('#password').value = '';
    if (data.needsConfirmation) {
      setAuthMode('login');
      info.textContent = `${data.email} 로 인증 메일을 보냈습니다. 메일의 링크를 누른 뒤 로그인하세요.`;
      return;
    }
    showApp(data.email, 'supabase');
  } catch (ex) {
    err.textContent = ex.message;
  } finally {
    btn.disabled = false;
  }
});

$('#logout').addEventListener('click', async () => {
  try { await api('/auth/logout', { method: 'POST' }); } catch { /* 쿠키는 서버가 지움 */ }
  listEl.replaceChildren();
  tagBarEl.replaceChildren();
  Object.assign(state, { view: 'all', q: '', tag: '' });
  $('#search').value = '';
  document.querySelectorAll('.seg button').forEach((x) => x.classList.toggle('active', x.dataset.view === 'all'));
  setAuthMode('login');
  showAuth();
});

// ---------- 날짜 ----------
function todayStr() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function dueLabel(due, done) {
  const diff = Math.round((new Date(due) - new Date(todayStr())) / 86400000);
  if (diff === 0) return { text: '오늘 마감', cls: done ? '' : 'today' };
  if (diff === 1) return { text: '내일 마감', cls: '' };
  if (diff < 0) return { text: `${due} (${-diff}일 지남)`, cls: done ? '' : 'overdue' };
  return { text: `${due} 마감 (D-${diff})`, cls: '' };
}

// ---------- 그리기 ----------
function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const c of [].concat(children)) if (c) node.append(c);
  return node;
}

function renderTodo(todo) {
  const check = el('input', { type: 'checkbox', checked: todo.is_done, title: '완료 표시' });
  check.setAttribute('aria-label', `${todo.title} 완료`);
  check.addEventListener('change', () => toggleDone(todo, check));

  const meta = el('div', { className: 'meta' });
  if (todo.due_date) {
    const { text, cls } = dueLabel(todo.due_date, todo.is_done);
    meta.append(el('span', { className: `due ${cls}`, textContent: text }));
  }
  for (const t of todo.tags) {
    const chip = el('button', { type: 'button', className: 'chip', textContent: '#' + t.name });
    chip.addEventListener('click', () => setTag(t.name));
    meta.append(chip);
  }

  const body = el('div', {}, [
    el('div', { className: 'title', textContent: todo.title }),
    todo.memo ? el('div', { className: 'memo', textContent: todo.memo }) : null,
    meta.childElementCount ? meta : null,
  ]);

  const del = el('button', { type: 'button', className: 'del', textContent: '삭제' });
  del.setAttribute('aria-label', `${todo.title} 삭제`);
  del.addEventListener('click', () => removeTodo(todo));

  return el('li', { className: 'item' + (todo.is_done ? ' done' : '') }, [check, body, del]);
}

function renderTags(tags) {
  tagBarEl.replaceChildren();
  const used = tags.filter((t) => t.todo_count > 0 || t.name === state.tag);
  if (used.length === 0) return;
  const all = el('button', { type: 'button', className: 'chip' + (state.tag ? '' : ' active'), textContent: '모든 태그' });
  all.addEventListener('click', () => setTag(''));
  tagBarEl.append(all);
  for (const t of used) {
    const chip = el('button', {
      type: 'button',
      className: 'chip' + (t.name === state.tag ? ' active' : ''),
      textContent: `#${t.name} ${t.todo_count}`,
    });
    chip.addEventListener('click', () => setTag(t.name === state.tag ? '' : t.name));
    tagBarEl.append(chip);
  }
}

async function refresh() {
  const params = new URLSearchParams();
  if (state.view !== 'all') params.set('view', state.view);
  if (state.q) params.set('q', state.q);
  if (state.tag) params.set('tag', state.tag);
  try {
    const [todos, tags] = await Promise.all([api('/todos?' + params), api('/tags')]);
    renderTags(tags);
    listEl.replaceChildren(...todos.map(renderTodo));
    const left = todos.filter((t) => !t.is_done).length;
    if (todos.length === 0) {
      statusEl.textContent = state.q || state.tag || state.view === 'today'
        ? '조건에 맞는 할 일이 없습니다.'
        : '할 일이 없습니다. 위에서 추가해 보세요.';
    } else {
      statusEl.textContent = `${todos.length}개 중 ${left}개 남음`;
    }
  } catch (err) {
    if (!(err instanceof AuthRequired)) statusEl.textContent = '불러오기 실패: ' + err.message;
  }
}

// ---------- 동작 ----------
async function toggleDone(todo, check) {
  check.disabled = true;
  try {
    await api(`/todos/${todo.id}`, { method: 'PATCH', body: { is_done: check.checked } });
    await refresh();
  } catch (err) {
    check.checked = !check.checked;
    check.disabled = false;
    if (!(err instanceof AuthRequired)) alert(err.message);
  }
}

async function removeTodo(todo) {
  if (!confirm(`"${todo.title}" 을(를) 삭제할까요?`)) return;
  try {
    await api(`/todos/${todo.id}`, { method: 'DELETE' });
    await refresh();
  } catch (err) {
    if (!(err instanceof AuthRequired)) alert(err.message);
  }
}

function setTag(name) {
  state.tag = name;
  refresh();
}

$('#add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = $('#title').value.trim();
  if (!title) {
    formError.textContent = '할 일을 입력하세요.';
    $('#title').focus();
    return;
  }
  const tags = $('#tags').value.split(',').map((s) => s.trim()).filter(Boolean);
  const btn = e.submitter;
  btn.disabled = true;
  try {
    await api('/todos', {
      method: 'POST',
      body: { title, due_date: $('#due').value || null, memo: $('#memo').value, tags },
    });
    e.target.reset();
    formError.textContent = '';
    $('#title').focus();
    await refresh();
  } catch (err) {
    if (!(err instanceof AuthRequired)) formError.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

$('#title').addEventListener('input', () => { formError.textContent = ''; });

document.querySelectorAll('.seg button').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('.seg button').forEach((x) => x.classList.toggle('active', x === b));
    state.view = b.dataset.view;
    refresh();
  });
});

let searchTimer;
$('#search').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.q = e.target.value.trim();
    refresh();
  }, 250);
});

// ---------- 시작: 로그인 상태 확인 ----------
api('/auth/me')
  .then((me) => showApp(me.email, me.mode, me.started_at))
  .catch((err) => { if (!(err instanceof AuthRequired)) showAuth(err.message); });
