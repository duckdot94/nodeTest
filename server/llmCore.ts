import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * LLM 질문 처리 공용 모듈
 * - Vite 개발 서버 플러그인(llm-plugin.ts)과 독립 API 서버(server/index.ts)가 함께 사용한다.
 * - 내 컴퓨터의 Ollama(로컬 LLM)를 호출하므로 비용이 들지 않는다.
 * - 설정(.env.local, 모두 선택): OLLAMA_MODEL (기본 gemma3:12b), OLLAMA_HOST (기본 http://localhost:11434),
 *   OLLAMA_KEEP_ALIVE (모델을 메모리에 유지할 시간, 기본 30m. 예: 10m, 2h, -1=계속 유지, 0=즉시 해제),
 *   OLLAMA_NUM_CTX (대화 문맥 길이(토큰), 기본 8192), LLM_DEFAULT_MEMO (요청에 memo 가 없을 때 쓰는 기본 메모)
 */
const DEFAULT_MODEL = 'gemma3:12b';
const DEFAULT_HOST = 'http://localhost:11434';
const DEFAULT_KEEP_ALIVE = '30m';
const DEFAULT_NUM_CTX = 8192;
// 이어서 질문할 때 함께 보내는 이전 대화의 최대 개수 (질문/답변 쌍)
const MAX_HISTORY = 20;
// 메모의 최대 길이 (문맥 한도를 너무 차지하지 않도록)
const MAX_MEMO_LENGTH = 3000;
const MAX_QUESTION_LENGTH = 10_000;
const MAX_BODY_BYTES = 1_000_000;
// 로컬 모델은 첫 호출 때 메모리에 적재하느라 오래 걸릴 수 있다.
const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;

export interface LlmConfig {
  model: string;
  host: string;
  keepAlive: string | number;
  numCtx: number;
  defaultMemo: string;
}

export interface QA {
  question: string;
  answer: string;
}

export function readConfig(env: Record<string, string | undefined>): LlmConfig {
  // '-1' 같은 숫자 문자열은 숫자로 보내야 Ollama 가 초 단위로 해석한다. ('30m' 은 문자열 그대로)
  const ka = env.OLLAMA_KEEP_ALIVE || DEFAULT_KEEP_ALIVE;
  return {
    model: env.OLLAMA_MODEL || DEFAULT_MODEL,
    host: (env.OLLAMA_HOST || DEFAULT_HOST).replace(/\/$/, ''),
    keepAlive: /^-?\d+$/.test(ka) ? Number(ka) : ka,
    numCtx: Number(env.OLLAMA_NUM_CTX) || DEFAULT_NUM_CTX,
    defaultMemo: (env.LLM_DEFAULT_MEMO ?? '').trim().slice(0, MAX_MEMO_LENGTH),
  };
}

export function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<string> {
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

/** 클라이언트가 보낸 이전 대화를 검증하고 최근 MAX_HISTORY 건만 남긴다. */
function parseHistory(value: unknown): QA[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (h): h is QA =>
        typeof h === 'object' && h !== null && typeof (h as QA).question === 'string' && typeof (h as QA).answer === 'string',
    )
    .slice(-MAX_HISTORY);
}

interface OllamaChatResponse {
  model?: string;
  message?: { content?: string };
  error?: string;
}

interface AskInput {
  question: string;
  history: QA[];
  memo: string;
}

/** 요청 본문을 읽고 검증한다. 문제가 있으면 오류 응답을 보내고 null 을 돌려준다. */
async function parseAsk(req: IncomingMessage, res: ServerResponse, config: LlmConfig): Promise<AskInput | null> {
  let question: unknown;
  let history: QA[] = [];
  let memo = config.defaultMemo;
  try {
    const body = JSON.parse(await readBody(req)) as { question?: unknown; history?: unknown; memo?: unknown };
    question = body.question;
    history = parseHistory(body.history);
    // 요청에 memo 가 있으면(빈 문자열 포함) 기본 메모 대신 사용한다.
    if (typeof body.memo === 'string') memo = body.memo.trim().slice(0, MAX_MEMO_LENGTH);
  } catch {
    sendJson(res, 400, { error: '잘못된 요청 형식입니다.' });
    return null;
  }
  if (typeof question !== 'string' || !question.trim()) {
    sendJson(res, 400, { error: '질문을 입력하세요.' });
    return null;
  }
  if (question.length > MAX_QUESTION_LENGTH) {
    sendJson(res, 400, { error: `질문은 ${MAX_QUESTION_LENGTH}자 이하여야 합니다.` });
    return null;
  }
  return { question, history, memo };
}

function buildMessages({ question, history, memo }: AskInput) {
  return [
    // 메모가 있으면 시스템 메시지로 맨 앞에 붙여, 세션과 상관없이 매번 참고하게 한다.
    ...(memo
      ? [{ role: 'system', content: `다음은 사용자가 기억해 달라고 저장한 메모입니다. 답변할 때 참고하세요.\n\n${memo}` }]
      : []),
    // 이전 대화(질문/답변 쌍)를 순서대로 붙이고 마지막에 새 질문을 보낸다.
    ...history.flatMap((h) => [
      { role: 'user', content: h.question },
      { role: 'assistant', content: h.answer },
    ]),
    { role: 'user', content: question },
  ];
}

function callOllama(config: LlmConfig, input: AskInput, stream: boolean, signal: AbortSignal) {
  return fetch(`${config.host}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: config.model,
      stream,
      // 마지막 요청 후 모델을 메모리에 유지할 시간 (Ollama 기본값은 5분)
      keep_alive: config.keepAlive,
      messages: buildMessages(input),
      options: { num_ctx: config.numCtx },
    }),
    signal,
  });
}

function sendConnectError(res: ServerResponse, error: unknown, config: LlmConfig) {
  if (error instanceof Error && error.name === 'TimeoutError') {
    return sendJson(res, 504, { error: '답변 시간이 너무 오래 걸려 중단했습니다. 더 작은 모델을 써 보세요.' });
  }
  // 연결 거부: Ollama 가 실행 중이 아니거나 설치되지 않음
  return sendJson(res, 503, {
    error: `Ollama 에 연결할 수 없습니다 (${config.host}). Ollama 가 설치되어 실행 중인지 확인하세요.`,
  });
}

/** Ollama 가 오류 상태(4xx/5xx)로 응답했을 때의 처리 */
async function sendOllamaHttpError(res: ServerResponse, ollamaRes: Response, config: LlmConfig) {
  const data = (await ollamaRes.json().catch(() => ({}))) as OllamaChatResponse;
  if (ollamaRes.status === 404) {
    return sendJson(res, 404, {
      error: `모델 '${config.model}' 이 설치되어 있지 않습니다. 터미널에서 'ollama pull ${config.model}' 을 실행하세요.`,
    });
  }
  return sendJson(res, 502, { error: `Ollama 오류: ${data.error ?? ollamaRes.status}` });
}

/**
 * POST /api/ask  { question: string, history?: { question, answer }[], memo?: string }
 *             →  { answer: string, model: string }
 */
export async function handleAsk(req: IncomingMessage, res: ServerResponse, config: LlmConfig) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST 만 지원합니다.' });

  const input = await parseAsk(req, res, config);
  if (!input) return;

  let ollamaRes: Response;
  try {
    ollamaRes = await callOllama(config, input, false, AbortSignal.timeout(REQUEST_TIMEOUT_MS));
  } catch (error) {
    return sendConnectError(res, error, config);
  }
  if (!ollamaRes.ok) return sendOllamaHttpError(res, ollamaRes, config);

  const data = (await ollamaRes.json().catch(() => ({}))) as OllamaChatResponse;
  sendJson(res, 200, { answer: data.message?.content?.trim() ?? '', model: data.model ?? config.model });
}

/**
 * POST /api/ask/stream  (요청 형식은 /api/ask 와 동일)
 *   응답: application/x-ndjson — 한 줄에 JSON 하나씩, 생성되는 대로 전송한다.
 *     {"delta":"안녕"}              답변 조각 (여러 번)
 *     {"done":true,"model":"..."}   정상 종료
 *     {"error":"..."}               스트리밍 도중 오류 (이미 200 으로 시작한 뒤)
 *   요청 검증 실패나 Ollama 연결 실패는 스트림 시작 전이므로 /api/ask 와 같은 JSON 오류(4xx/5xx)로 응답한다.
 */
export async function handleAskStream(req: IncomingMessage, res: ServerResponse, config: LlmConfig) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST 만 지원합니다.' });

  const input = await parseAsk(req, res, config);
  if (!input) return;

  // 브라우저가 연결을 끊으면 Ollama 생성도 멈춘다.
  const clientGone = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) clientGone.abort();
  });

  let ollamaRes: Response;
  try {
    ollamaRes = await callOllama(config, input, true, AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT_MS), clientGone.signal]));
  } catch (error) {
    return sendConnectError(res, error, config);
  }
  if (!ollamaRes.ok) return sendOllamaHttpError(res, ollamaRes, config);
  if (!ollamaRes.body) return sendJson(res, 502, { error: 'Ollama 응답이 비어 있습니다.' });

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.flushHeaders();

  const write = (obj: unknown) => res.write(JSON.stringify(obj) + '\n');
  let model = config.model;
  let started = false;
  let failed = false;

  // Ollama 는 한 줄에 JSON 하나(NDJSON)로 보낸다.
  const handleLine = (line: string) => {
    let chunk: OllamaChatResponse;
    try {
      chunk = JSON.parse(line) as OllamaChatResponse;
    } catch {
      return;
    }
    if (chunk.error) {
      failed = true;
      write({ error: `Ollama 오류: ${chunk.error}` });
      return;
    }
    if (chunk.model) model = chunk.model;
    let delta = chunk.message?.content ?? '';
    if (!started) delta = delta.trimStart(); // /api/ask 와 마찬가지로 답변 앞 공백 제거
    if (delta) {
      started = true;
      write({ delta });
    }
  };

  try {
    const decoder = new TextDecoder();
    let buffer = '';
    for await (const bytes of ollamaRes.body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(bytes, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (line) handleLine(line);
      }
    }
    if (buffer.trim()) handleLine(buffer.trim());
    if (!failed) write({ done: true, model });
  } catch (error) {
    if (!clientGone.signal.aborted) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      write({ error: timedOut ? '답변 시간이 너무 오래 걸려 중단했습니다.' : '답변을 받는 도중 연결이 끊겼습니다.' });
    }
  } finally {
    res.end();
  }
}

/** GET /api/health  →  { status, ollama, model, modelInstalled } (Ollama 연결과 모델 설치 여부 확인) */
export async function handleHealth(res: ServerResponse, config: LlmConfig) {
  try {
    const r = await fetch(`${config.host}/api/tags`, { signal: AbortSignal.timeout(3000) });
    const data = (await r.json()) as { models?: { name: string }[] };
    // 태그를 생략한 이름('gemma3')은 ':latest' 로 간주
    const wanted = config.model.includes(':') ? config.model : `${config.model}:latest`;
    const modelInstalled = (data.models ?? []).some((m) => m.name === wanted);
    sendJson(res, 200, { status: modelInstalled ? 'ok' : 'model-missing', ollama: true, model: config.model, modelInstalled });
  } catch {
    sendJson(res, 503, { status: 'ollama-unreachable', ollama: false, model: config.model, modelInstalled: false });
  }
}
