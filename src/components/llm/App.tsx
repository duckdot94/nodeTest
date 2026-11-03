import { useEffect, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';

/**
 * LLM 질문하기
 * - 질문을 /api/ask (개발 서버의 프록시, llm-plugin.ts) 로 보내 답변을 받고,
 *   질문/답변 쌍을 목록에 누적해서 보여준다.
 * - 내 컴퓨터의 Ollama(로컬 LLM)가 답변하므로 비용과 API 키가 필요 없다.
 * - '이전 대화 이어서 질문'을 켜면 최근 질문/답변을 함께 보내, 앞선 내용을 기억한 채 답한다.
 * - '메모'에 적은 내용은 세션과 무관하게 모든 질문에 함께 보내, 항상 참고하게 한다.
 *   (모델이 학습하는 것이 아니라 매번 읽게 하는 방식)
 * - '세션 초기화'를 누르면 새 세션이 시작되어, 이전 내용은 목록에 남지만 더 이상 문맥으로 보내지 않는다.
 * - 누적 내용은 localStorage 에 저장해, 메뉴를 이동하거나 새로고침해도 유지된다.
 */
interface QA {
  id: number;
  question: string;
  answer: string;
  model: string;
  time: number;
  /** 같은 세션의 질문/답변끼리만 문맥으로 이어진다. (없으면 이전 버전 데이터 → 현재 세션과 다름) */
  sessionId?: number;
}

const STORAGE_KEY = 'llm-history';
const SESSION_KEY = 'llm-session';
const MEMO_KEY = 'llm-memo';
const MAX_MEMO_LENGTH = 3000;
// 이어서 질문할 때 함께 보내는 이전 대화의 최대 개수 (오래된 것부터 제외)
const MAX_CONTEXT = 10;
const EMPTY_ANSWER = '(빈 답변)';

function loadHistory(): QA[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? (parsed as QA[]) : [];
  } catch {
    return [];
  }
}

interface MemoState {
  text: string;
  enabled: boolean;
}

function loadMemo(): MemoState {
  try {
    const parsed = JSON.parse(localStorage.getItem(MEMO_KEY) ?? 'null') as Partial<MemoState> | null;
    return { text: parsed?.text ?? '', enabled: parsed?.enabled ?? true };
  } catch {
    return { text: '', enabled: true };
  }
}

function loadSessionId(): number {
  try {
    const saved = Number(localStorage.getItem(SESSION_KEY));
    if (saved) return saved;
  } catch {
    // 저장소 사용 불가
  }
  return Date.now();
}

export default function App() {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<QA[]>(loadHistory);
  const [sessionId, setSessionId] = useState(loadSessionId);
  const [memo, setMemo] = useState<MemoState>(loadMemo);
  const [useContext, setUseContext] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
    } catch {
      // 저장소 사용 불가(시크릿 모드 등)여도 화면 동작에는 영향 없음
    }
  }, [history]);

  useEffect(() => {
    try {
      localStorage.setItem(SESSION_KEY, String(sessionId));
    } catch {
      // 저장소 사용 불가
    }
  }, [sessionId]);

  useEffect(() => {
    try {
      localStorage.setItem(MEMO_KEY, JSON.stringify(memo));
    } catch {
      // 저장소 사용 불가
    }
  }, [memo]);

  const memoActive = memo.enabled && memo.text.trim().length > 0;

  const sessionCount = history.filter((h) => h.sessionId === sessionId).length;

  const ask = async () => {
    const q = question.trim();
    if (!q || loading) return;

    // history 는 최신순이므로 시간순으로 뒤집고, 최근 MAX_CONTEXT 건만 보낸다.
    const context = useContext
      ? history
          .filter((h) => h.sessionId === sessionId)
          .reverse()
          .filter((h) => h.answer !== EMPTY_ANSWER)
          .slice(-MAX_CONTEXT)
          .map(({ question, answer }) => ({ question, answer }))
      : [];

    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q, history: context, memo: memoActive ? memo.text : '' }),
      });
      const data = (await res.json().catch(() => ({}))) as { answer?: string; model?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? `요청 실패 (${res.status})`);

      const entry: QA = {
        id: Date.now(),
        question: q,
        answer: data.answer || EMPTY_ANSWER,
        model: data.model ?? '',
        time: Date.now(),
        sessionId,
      };
      // 최신 답변이 위로 오도록 앞에 추가
      setHistory((prev) => [entry, ...prev]);
      setQuestion('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '알 수 없는 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  };

  const submitHandler = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void ask();
  };

  // Enter 는 줄바꿈, Ctrl/Cmd + Enter 는 전송
  const keyHandler = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void ask();
    }
  };

  // 새 세션 시작: 목록은 그대로 두고, 이후 질문부터 이전 내용을 문맥으로 보내지 않는다.
  const resetSession = () => {
    setSessionId(Date.now());
    setError('');
  };

  const removeEntry = (id: number) => setHistory((prev) => prev.filter((h) => h.id !== id));

  return (
    <div style={{ maxWidth: 720 }}>
      <h2>LLM 질문하기</h2>

      <details open={memoActive} style={{ marginBottom: 16, border: '1px solid #ddd', borderRadius: 4, padding: 8 }}>
        <summary style={{ cursor: 'pointer' }}>
          메모 (기억할 내용){' '}
          <span style={{ fontSize: 12, color: memoActive ? '#198754' : '#6c757d' }}>
            {memoActive ? '● 모든 질문에 적용 중' : '○ 적용 안 함'}
          </span>
        </summary>
        <p style={{ fontSize: 12, color: '#6c757d' }}>
          여기에 적은 내용은 세션을 초기화해도 유지되고, 모든 질문에 함께 전달됩니다. 이름, 선호, 답변 규칙 등을 적어 두세요.
        </p>
        <textarea
          rows={4}
          style={{ width: '100%', boxSizing: 'border-box' }}
          placeholder="예) 내 이름은 철수야. 답변은 항상 존댓말로, 3문장 이내로 해줘."
          value={memo.text}
          maxLength={MAX_MEMO_LENGTH}
          onChange={(e) => setMemo((prev) => ({ ...prev, text: e.target.value }))}
        />
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', fontSize: 13 }}>
          <label>
            <input
              type="checkbox"
              checked={memo.enabled}
              onChange={(e) => setMemo((prev) => ({ ...prev, enabled: e.target.checked }))}
            />
            메모 사용
          </label>
          <span style={{ color: '#6c757d' }}>
            {memo.text.length} / {MAX_MEMO_LENGTH}자
          </span>
          <button type="button" onClick={() => setMemo((prev) => ({ ...prev, text: '' }))} disabled={!memo.text}>
            메모 지우기
          </button>
        </div>
      </details>

      <form onSubmit={submitHandler}>
        <textarea
          rows={4}
          style={{ width: '100%', boxSizing: 'border-box' }}
          placeholder="질문을 입력하세요. (Ctrl/Cmd + Enter 로 전송)"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={keyHandler}
          maxLength={10000}
          disabled={loading}
        />
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
          <button type="submit" disabled={loading || !question.trim()}>
            {loading ? '답변 생성 중...' : '질문하기'}
          </button>
          <button type="button" onClick={resetSession} disabled={loading || sessionCount === 0}>
            세션 초기화
          </button>
          <button
            type="button"
            onClick={() => window.confirm('누적된 답변을 모두 삭제할까요?') && setHistory([])}
            disabled={history.length === 0}
          >
            전체 삭제
          </button>
          <label style={{ fontSize: 13 }}>
            <input type="checkbox" checked={useContext} onChange={(e) => setUseContext(e.target.checked)} />
            이전 대화 이어서 질문 (최근 {MAX_CONTEXT}건)
          </label>
          <span style={{ fontSize: 12, color: '#6c757d' }}>
            현재 세션 {sessionCount}건 · 누적 {history.length}건
          </span>
        </div>
      </form>

      {error && (
        <p role="alert" style={{ color: 'crimson' }}>
          {error}
        </p>
      )}

      <div style={{ marginTop: 24 }}>
        {history.length === 0 ? (
          <p style={{ color: '#6c757d' }}>아직 질문한 내용이 없습니다.</p>
        ) : (
          history.map((h, i) => (
            <div key={h.id}>
              {/* 세션이 바뀌는 지점에 구분선 표시 (목록은 최신순이라 아래쪽이 이전 세션) */}
              {i > 0 && h.sessionId !== history[i - 1].sessionId && (
                <p style={{ textAlign: 'center', fontSize: 12, color: '#6c757d', margin: '16px 0' }}>
                  ─── 이전 세션 ───
                </p>
              )}
              <article style={{ border: '1px solid #ddd', borderRadius: 4, padding: 12, marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#6c757d' }}>
                  <span>
                    {new Date(h.time).toLocaleString('ko-KR')} · {h.model}
                  </span>
                  <button type="button" onClick={() => removeEntry(h.id)}>
                    삭제
                  </button>
                </div>
                <p style={{ fontWeight: 'bold', whiteSpace: 'pre-wrap' }}>Q. {h.question}</p>
                <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{h.answer}</div>
              </article>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
