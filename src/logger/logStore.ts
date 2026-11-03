/**
 * 로그 저장소
 * - console.log / info / warn / error / debug 호출과 전역 에러를 가로채 메모리에 보관한다.
 * - useSyncExternalStore 로 구독할 수 있도록 subscribe / getSnapshot 을 제공한다.
 *   (getSnapshot 은 변경이 없으면 같은 참조를 반환해야 하므로 배열을 불변으로 교체한다.)
 */
export type LogLevel = 'debug' | 'info' | 'log' | 'warn' | 'error';

export interface LogEntry {
  id: number;
  time: number;
  level: LogLevel;
  message: string;
}

const MAX_LOGS = 500;
const LEVELS: LogLevel[] = ['debug', 'info', 'log', 'warn', 'error'];

let logs: LogEntry[] = [];
let nextId = 1;
let installed = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function stringify(arg: unknown): string {
  if (typeof arg === 'string') return arg;
  if (arg instanceof Error) return arg.stack ?? `${arg.name}: ${arg.message}`;
  try {
    return JSON.stringify(arg) ?? String(arg);
  } catch {
    // 순환 참조 등
    return String(arg);
  }
}

export function addLog(level: LogLevel, ...args: unknown[]) {
  const entry: LogEntry = {
    id: nextId++,
    time: Date.now(),
    level,
    message: args.map(stringify).join(' '),
  };
  logs = [...logs, entry].slice(-MAX_LOGS);
  emit();
}

export function clearLogs() {
  logs = [];
  emit();
}

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSnapshot() {
  return logs;
}

/** 앱 시작 시 한 번만 호출한다. (StrictMode 로 중복 호출되어도 한 번만 설치) */
export function installLogger() {
  if (installed) return;
  installed = true;

  for (const level of LEVELS) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      original(...args); // 개발자 도구 콘솔 출력은 그대로 유지
      addLog(level, ...args);
    };
  }

  window.addEventListener('error', (e) => {
    addLog('error', `[window.onerror] ${e.message} (${e.filename}:${e.lineno})`);
  });
  window.addEventListener('unhandledrejection', (e) => {
    addLog('error', '[unhandledrejection]', e.reason);
  });
}
