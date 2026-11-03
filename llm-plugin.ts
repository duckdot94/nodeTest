import { loadEnv } from 'vite';
import type { Connect, Plugin } from 'vite';

/**
 * LLM 질문 API (개발 서버 전용)
 * - 내 컴퓨터에서 실행 중인 Ollama(로컬 LLM)를 호출해 답변을 받는다. 비용과 API 키가 필요 없다.
 * - POST /api/ask  { question: string }  →  { answer: string, model: string }
 * - 설정(.env.local, 선택): OLLAMA_MODEL (기본 gemma3:12b), OLLAMA_HOST (기본 http://localhost:11434),
 *   OLLAMA_KEEP_ALIVE (모델을 메모리에 유지할 시간, 기본 30m. 예: 10m, 2h, -1=계속 유지, 0=즉시 해제)
 */
const DEFAULT_MODEL = 'gemma3:12b';
const DEFAULT_HOST = 'http://localhost:11434';
const DEFAULT_KEEP_ALIVE = '30m';
const MAX_QUESTION_LENGTH = 10_000;
const MAX_BODY_BYTES = 100_000;
// 로컬 모델은 첫 호출 때 메모리에 적재하느라 오래 걸릴 수 있다.
const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;

type Res = Parameters<Connect.NextHandleFunction>[1];
type Req = Parameters<Connect.NextHandleFunction>[0];

function sendJson(res: Res, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function readBody(req: Req): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('요청 본문이 너무 큽니다.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
    req.on('error', reject);
  });
}

interface OllamaChatResponse {
  model?: string;
  message?: { content?: string };
  error?: string;
}

export default function llmPlugin(): Plugin {
  let model = DEFAULT_MODEL;
  let host = DEFAULT_HOST;
  let keepAlive: string | number = DEFAULT_KEEP_ALIVE;

  const handler: Connect.NextHandleFunction = async (req, res, next) => {
    if (req.url?.split('?')[0] !== '/api/ask') return next();
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST 만 지원합니다.' });

    let question: unknown;
    try {
      question = (JSON.parse(await readBody(req)) as { question?: unknown }).question;
    } catch {
      return sendJson(res, 400, { error: '잘못된 요청 형식입니다.' });
    }
    if (typeof question !== 'string' || !question.trim()) {
      return sendJson(res, 400, { error: '질문을 입력하세요.' });
    }
    if (question.length > MAX_QUESTION_LENGTH) {
      return sendJson(res, 400, { error: `질문은 ${MAX_QUESTION_LENGTH}자 이하여야 합니다.` });
    }

    let ollamaRes: Response;
    try {
      ollamaRes = await fetch(`${host}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: false,
          // 마지막 요청 후 모델을 메모리에 유지할 시간 (Ollama 기본값은 5분)
          keep_alive: keepAlive,
          messages: [{ role: 'user', content: question }],
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'TimeoutError') {
        return sendJson(res, 504, { error: '답변 시간이 너무 오래 걸려 중단했습니다. 더 작은 모델을 써 보세요.' });
      }
      // 연결 거부: Ollama 가 실행 중이 아니거나 설치되지 않음
      return sendJson(res, 503, {
        error: `Ollama 에 연결할 수 없습니다 (${host}). Ollama 가 설치되어 실행 중인지 확인하세요.`,
      });
    }

    const data = (await ollamaRes.json().catch(() => ({}))) as OllamaChatResponse;
    if (!ollamaRes.ok) {
      if (ollamaRes.status === 404) {
        return sendJson(res, 404, {
          error: `모델 '${model}' 이 설치되어 있지 않습니다. 터미널에서 'ollama pull ${model}' 을 실행하세요.`,
        });
      }
      return sendJson(res, 502, { error: `Ollama 오류: ${data.error ?? ollamaRes.status}` });
    }

    sendJson(res, 200, { answer: data.message?.content?.trim() ?? '', model: data.model ?? model });
  };

  return {
    name: 'llm-ask-api',
    configResolved(config) {
      const env = loadEnv(config.mode, config.envDir || process.cwd(), '');
      model = env.OLLAMA_MODEL || DEFAULT_MODEL;
      host = (env.OLLAMA_HOST || DEFAULT_HOST).replace(/\/$/, '');
      // '-1' 같은 숫자 문자열은 숫자로 보내야 Ollama 가 초 단위로 해석한다. ('30m' 은 문자열 그대로)
      const ka = env.OLLAMA_KEEP_ALIVE || DEFAULT_KEEP_ALIVE;
      keepAlive = /^-?\d+$/.test(ka) ? Number(ka) : ka;
    },
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    },
  };
}
