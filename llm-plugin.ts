import { loadEnv } from 'vite';
import type { Plugin } from 'vite';
import { handleAsk, readConfig } from './server/llmCore.ts';
import type { LlmConfig } from './server/llmCore.ts';

/**
 * LLM 질문 API (Vite 개발 서버용)
 * - POST /api/ask 를 개발 서버(npm run dev)에 붙여, 화면(LLM 질문하기 메뉴)에서 호출할 수 있게 한다.
 * - 처리 로직은 server/llmCore.ts 에 있고, 독립 API 서버(server/index.ts)와 공유한다.
 */
export default function llmPlugin(): Plugin {
  let config: LlmConfig;

  const handler = (req: Parameters<typeof handleAsk>[0], res: Parameters<typeof handleAsk>[1], next: () => void) => {
    if (req.url?.split('?')[0] !== '/api/ask') return next();
    void handleAsk(req, res, config);
  };

  return {
    name: 'llm-ask-api',
    configResolved(resolved) {
      config = readConfig(loadEnv(resolved.mode, resolved.envDir || process.cwd(), ''));
    },
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    },
  };
}
