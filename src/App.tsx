import type { ComponentType } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router';
import ComponentApp from './components/component/App';
import EventApp from './components/event/App';
import StateApp from './components/state/App';
import StyleApp from './components/style/App';
import FormApp from './components/form/App';
import LogApp from './components/log/App';
import LlmApp from './components/llm/App';

/**
 * 메뉴 목록
 * 새 예제를 추가하려면 이 배열에 항목 하나만 추가하면 된다.
 */
interface MenuItem {
  path: string;
  label: string;
  component: ComponentType;
}

const MENUS: MenuItem[] = [
  { path: '/component', label: '컴포넌트와 props', component: ComponentApp },
  { path: '/event', label: '이벤트', component: EventApp },
  { path: '/state', label: '상태', component: StateApp },
  { path: '/style', label: '스타일링', component: StyleApp },
  { path: '/form', label: '폼 제어', component: FormApp },
  { path: '/log', label: '로그 조회', component: LogApp },
  { path: '/llm', label: 'LLM 질문하기', component: LlmApp },
];

export default function App() {
  return (
    <div style={{ display: 'flex', minHeight: '100vh', fontFamily: 'sans-serif' }}>
      <nav style={{ width: 200, padding: 16, borderRight: '1px solid #ddd' }}>
        <h3 style={{ marginTop: 0 }}>메뉴</h3>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {MENUS.map((m) => (
            <li key={m.path} style={{ marginBottom: 8 }}>
              {/* NavLink: 현재 URL과 일치하면 isActive 가 true (aria-current="page" 자동 설정) */}
              <NavLink
                to={m.path}
                style={({ isActive }) => ({
                  display: 'block',
                  padding: '8px 12px',
                  border: '1px solid #ccc',
                  borderRadius: 4,
                  textDecoration: 'none',
                  background: isActive ? '#007bff' : '#fff',
                  color: isActive ? '#fff' : '#000',
                })}
              >
                {m.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <main style={{ flex: 1, padding: 16 }}>
        {/* URL 에 맞는 Route 의 element 만 렌더링되고, 이동하면 이전 컴포넌트는 언마운트된다. */}
        <Routes>
          <Route path="/" element={<Navigate to={MENUS[0].path} replace />} />
          {MENUS.map(({ path, component: Component }) => (
            <Route key={path} path={path} element={<Component />} />
          ))}
          <Route path="*" element={<p>존재하지 않는 페이지입니다.</p>} />
        </Routes>
      </main>
    </div>
  );
}
