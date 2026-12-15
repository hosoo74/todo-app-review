// .env 파일을 읽어 process.env 에 넣습니다 (Node 내장 기능, 추가 라이브러리 없음).
// 서버 파일에서 가장 먼저 import 해야 다른 모듈이 설정값을 볼 수 있습니다.
try {
  process.loadEnvFile('.env');
} catch (err) {
  if (err.code !== 'ENOENT') throw err;
  console.warn('[env] .env 파일이 없어 기본값을 씁니다. (.env.example 을 복사해 만드세요)');
}

// 서버가 켜진 시각 (화면 아래에 표시 → 껐다 켰는지 확인용)
const d = new Date();
const pad = (n) => String(n).padStart(2, '0');
export const STARTED_AT =
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
  `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
