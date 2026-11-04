import { createHash, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import { handleAsk, handleAskStream, handleHealth, readConfig, sendJson } from './llmCore.ts';

/**
 * 독립 실행 LLM API 서버
 *   npm run api
 *
 * 엔드포인트
 *   GET  /api/health  Ollama 연결과 모델 설치 여부 확인 (인증 불필요)
 *   POST /api/ask     { question, history?: [{question, answer}], memo? } → { answer, model }
 *   POST /api/ask/stream  요청은 /api/ask 와 같고, 답변을 생성되는 대로 NDJSON 으로 전송
 *                     {"delta":"..."} … {"done":true,"model":"..."} (오류: {"error":"..."})
 *
 * 설정 (.env.local 또는 환경 변수, 모두 선택)
 *   API_PORT            기본 8787
 *   API_HOST            기본 127.0.0.1 (내 컴퓨터에서만 접속). 0.0.0.0 처럼 외부에 열면 LLM_API_KEY 가 필수
 *   LLM_API_KEY         설정하면 POST /api/ask 에 'Authorization: Bearer <키>' 헤더가 필요
 *   API_ALLOWED_ORIGIN  브라우저에서 호출을 허용할 출처 (CORS). 예: http://localhost:3000 또는 *
 *   그 외 OLLAMA_* / LLM_DEFAULT_MEMO 는 server/llmCore.ts 참고
 */
try {
  process.loadEnvFile('.env.local'); // 이미 설정된 환경 변수는 덮어쓰지 않는다.
} catch {
  // .env.local 이 없으면 환경 변수와 기본값만 사용
}

const config = readConfig(process.env);
const port = Number(process.env.API_PORT) || 8787;
const host = process.env.API_HOST || '127.0.0.1';
const apiKey = process.env.LLM_API_KEY || '';
const allowedOrigin = process.env.API_ALLOWED_ORIGIN || '';

const LOOPBACK_HOSTS = ['127.0.0.1', 'localhost', '::1'];
if (!LOOPBACK_HOSTS.includes(host) && !apiKey) {
  console.error(
    `[api] API_HOST=${host} 처럼 외부에 열려면 LLM_API_KEY 를 설정해야 합니다. 인증 없이 내 Ollama 를 공개하게 됩니다.`,
  );
  process.exit(1);
}

/** 길이 노출 없이 상수 시간으로 비교하기 위해 해시한 뒤 비교한다. */
function isAuthorized(header: string | undefined): boolean {
  if (!apiKey) return true;
  const token = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
  const a = createHash('sha256').update(token).digest();
  const b = createHash('sha256').update(apiKey).digest();
  return timingSafeEqual(a, b);
}

const server = http.createServer((req, res) => {
  const path = (req.url ?? '').split('?')[0];

  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      return res.end();
    }
  }

  if (path === '/api/health' && req.method === 'GET') {
    return void handleHealth(res, config);
  }
  if (path === '/api/ask' || path === '/api/ask/stream') {
    if (!isAuthorized(req.headers.authorization)) {
      res.setHeader('WWW-Authenticate', 'Bearer');
      return sendJson(res, 401, { error: '인증이 필요합니다. Authorization: Bearer <키> 헤더를 보내세요.' });
    }
    return void (path === '/api/ask' ? handleAsk : handleAskStream)(req, res, config);
  }
  sendJson(res, 404, { error: '존재하지 않는 경로입니다.' });
});

server.listen(port, host, () => {
  console.log(`[api] http://${host}:${port}  (model: ${config.model}, 인증: ${apiKey ? '사용' : '없음'})`);
});
