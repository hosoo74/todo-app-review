// 입력 검사 (로컬 SQLite 서버와 Supabase 서버가 함께 씀)
export class BadRequest extends Error {}

export function parseId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new BadRequest('잘못된 id 입니다.');
  return id;
}

export function cleanTitle(v) {
  if (typeof v !== 'string' || !v.trim()) throw new BadRequest('할 일 제목을 입력하세요.');
  if (v.trim().length > 200) throw new BadRequest('제목은 200자 이하로 입력하세요.');
  return v.trim();
}

export function cleanMemo(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string') throw new BadRequest('메모 형식이 잘못되었습니다.');
  if (v.length > 2000) throw new BadRequest('메모는 2000자 이하로 입력하세요.');
  return v.trim() || null;
}

export function cleanDueDate(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    throw new BadRequest('마감일은 YYYY-MM-DD 형식이어야 합니다.');
  }
  const d = new Date(v + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) {
    throw new BadRequest('존재하지 않는 날짜입니다.');
  }
  return v;
}

export function cleanTags(v) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new BadRequest('태그는 배열이어야 합니다.');
  const seen = new Map();
  for (const raw of v) {
    if (typeof raw !== 'string') throw new BadRequest('태그는 글자여야 합니다.');
    const name = raw.trim().replace(/^#/, '');
    if (!name) continue;
    if (name.length > 30) throw new BadRequest('태그는 30자 이하로 입력하세요.');
    if (!seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
  }
  if (seen.size > 10) throw new BadRequest('태그는 10개까지 붙일 수 있습니다.');
  return [...seen.values()];
}

// PATCH 본문에서 바꿀 항목만 골라 검사
export function readPatch(body = {}) {
  const patch = {};
  if ('title' in body) patch.title = cleanTitle(body.title);
  if ('memo' in body) patch.memo = cleanMemo(body.memo);
  if ('due_date' in body) patch.due_date = cleanDueDate(body.due_date);
  if ('tags' in body) patch.tags = cleanTags(body.tags);
  if ('is_done' in body) {
    if (typeof body.is_done !== 'boolean') throw new BadRequest('is_done 은 true/false 여야 합니다.');
    patch.is_done = body.is_done;
  }
  if (Object.keys(patch).length === 0) throw new BadRequest('바꿀 내용이 없습니다.');
  return patch;
}

// 다른 사이트가 이 API 를 부르지 못하게: 읽기 외에는 같은 주소에서 온 JSON 요청만 받음
export function sameOriginJsonOnly(port) {
  const allowed = new Set([`http://localhost:${port}`, `http://127.0.0.1:${port}`]);
  return (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    const origin = req.get('origin');
    if (origin && !allowed.has(origin)) return res.status(403).json({ error: '허용되지 않은 출처입니다.' });
    if (!(req.get('content-type') || '').startsWith('application/json')) {
      return res.status(415).json({ error: 'JSON 요청만 받습니다.' });
    }
    next();
  };
}

export function errorHandler(err, req, res, next) {
  if (err instanceof BadRequest) return res.status(400).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON 형식이 잘못되었습니다.' });
  console.error(err);
  res.status(500).json({ error: '서버 오류가 발생했습니다.' });
}
