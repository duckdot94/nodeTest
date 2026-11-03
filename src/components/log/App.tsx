import { useMemo, useState, useSyncExternalStore } from 'react';
import { addLog, clearLogs, getSnapshot, subscribe } from '../../logger/logStore';
import type { LogLevel } from '../../logger/logStore';

/**
 * 로그 조회
 * - logStore 가 수집한 console 로그와 전역 에러를 레벨/검색어로 필터링해 보여준다.
 * - useSyncExternalStore: 리액트 바깥(외부 저장소)의 상태를 구독하는 훅
 */
const LEVELS: LogLevel[] = ['debug', 'info', 'log', 'warn', 'error'];

const COLORS: Record<LogLevel, string> = {
  debug: '#6c757d',
  info: '#0d6efd',
  log: '#212529',
  warn: '#b58100',
  error: '#dc3545',
};

const cardStyle = {
  display: 'flex',
  flexDirection: 'column' as const,
  minWidth: 72,
  padding: '8px 12px',
  border: '1px solid',
  borderLeftWidth: 4,
  borderRadius: 4,
};

const formatTime = (t: number) =>
  new Date(t).toLocaleTimeString('ko-KR', { hour12: false }) + '.' + String(t % 1000).padStart(3, '0');

export default function App() {
  const logs = useSyncExternalStore(subscribe, getSnapshot);
  const [selected, setSelected] = useState<LogLevel[]>(LEVELS);
  const [keyword, setKeyword] = useState('');

  const toggleLevel = (level: LogLevel) =>
    setSelected((prev) => (prev.includes(level) ? prev.filter((l) => l !== level) : [...prev, level]));

  const filtered = useMemo(() => {
    const k = keyword.trim().toLowerCase();
    return logs.filter((l) => selected.includes(l.level) && (!k || l.message.toLowerCase().includes(k)));
  }, [logs, selected, keyword]);

  // 레벨별 건수는 필터와 무관하게 수집된 전체 로그 기준
  const counts = useMemo(() => {
    const result: Record<LogLevel, number> = { debug: 0, info: 0, log: 0, warn: 0, error: 0 };
    logs.forEach((l) => {
      result[l.level] += 1;
    });
    return result;
  }, [logs]);

  // 최신 로그가 위로 오도록 역순으로 표시
  const rows = [...filtered].reverse();

  return (
    <div>
      <h2>로그 조회</h2>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
        <div style={{ ...cardStyle, borderColor: '#212529' }}>
          <span style={{ fontSize: 12, color: '#6c757d' }}>전체</span>
          <strong style={{ fontSize: 24 }}>{logs.length}</strong>
        </div>
        {LEVELS.map((level) => (
          <div key={level} style={{ ...cardStyle, borderColor: COLORS[level] }}>
            <span style={{ fontSize: 12, color: COLORS[level] }}>{level}</span>
            <strong style={{ fontSize: 24, color: COLORS[level] }}>{counts[level]}</strong>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        {LEVELS.map((level) => (
          <label key={level} style={{ color: COLORS[level] }}>
            <input type="checkbox" checked={selected.includes(level)} onChange={() => toggleLevel(level)} />
            {level}
          </label>
        ))}
        <input
          type="search"
          placeholder="검색어"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <button type="button" onClick={clearLogs}>
          지우기
        </button>
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <span>샘플 로그 발생:</span>
        {LEVELS.map((level) => (
          <button key={level} type="button" onClick={() => console[level](`샘플 ${level} 로그`, { at: new Date() })}>
            {level}
          </button>
        ))}
        <button type="button" onClick={() => addLog('error', new Error('샘플 에러'))}>
          Error 객체
        </button>
      </div>

      <p style={{ fontSize: 12, color: '#6c757d' }}>
        {filtered.length} / {logs.length}건 (최대 500건 보관)
      </p>

      <div
        style={{
          fontFamily: 'monospace',
          fontSize: 13,
          border: '1px solid #ddd',
          borderRadius: 4,
          maxHeight: '60vh',
          overflow: 'auto',
        }}
      >
        {rows.length === 0 ? (
          <p style={{ padding: 12, margin: 0 }}>조회된 로그가 없습니다.</p>
        ) : (
          rows.map((l) => (
            <div key={l.id} style={{ display: 'flex', gap: 8, padding: '4px 8px', borderBottom: '1px solid #eee' }}>
              <span style={{ color: '#6c757d', flexShrink: 0 }}>{formatTime(l.time)}</span>
              <strong style={{ color: COLORS[l.level], width: 48, flexShrink: 0 }}>{l.level}</strong>
              <span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{l.message}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
