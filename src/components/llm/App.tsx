import { useEffect, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';

/**
 * LLM 질문하기
 * - 질문을 /api/ask (개발 서버의 프록시, llm-plugin.ts) 로 보내 답변을 받고,
 *   질문/답변 쌍을 목록에 누적해서 보여준다.
 * - 내 컴퓨터의 Ollama(로컬 LLM)가 답변하므로 비용과 API 키가 필요 없다.
 * - 누적 내용은 localStorage 에 저장해, 메뉴를 이동하거나 새로고침해도 유지된다.
 */
interface QA {
  id: number;
  question: string;
  answer: string;
  model: string;
  time: number;
}

const STORAGE_KEY = 'llm-history';

function loadHistory(): QA[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? (parsed as QA[]) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<QA[]>(loadHistory);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
    } catch {
      // 저장소 사용 불가(시크릿 모드 등)여도 화면 동작에는 영향 없음
    }
  }, [history]);

  const ask = async () => {
    const q = question.trim();
    if (!q || loading) return;

    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q }),
      });
      const data = (await res.json().catch(() => ({}))) as { answer?: string; model?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? `요청 실패 (${res.status})`);

      const entry: QA = {
        id: Date.now(),
        question: q,
        answer: data.answer || '(빈 답변)',
        model: data.model ?? '',
        time: Date.now(),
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

  const removeEntry = (id: number) => setHistory((prev) => prev.filter((h) => h.id !== id));

  return (
    <div style={{ maxWidth: 720 }}>
      <h2>LLM 질문하기</h2>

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
          <button
            type="button"
            onClick={() => window.confirm('누적된 답변을 모두 삭제할까요?') && setHistory([])}
            disabled={history.length === 0}
          >
            전체 삭제
          </button>
          <span style={{ fontSize: 12, color: '#6c757d' }}>누적 {history.length}건</span>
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
          history.map((h) => (
            <article key={h.id} style={{ border: '1px solid #ddd', borderRadius: 4, padding: 12, marginBottom: 12 }}>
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
          ))
        )}
      </div>
    </div>
  );
}
