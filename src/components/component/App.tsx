import Header from '../Header';
import Main from '../Main';
import Footer from '../Footer';
import User from '../User';

/**
 * 컴포넌트와 props
 * Header / Nav / Main / Footer 컴포넌트를 조합하고,
 * User 컴포넌트에 children 과 title props 를 전달한다.
 */
export default function App() {
  return (
    <>
      <Header />
      <Main />
      <User title="User 컴포넌트">
        <p>children 으로 전달된 내용입니다.</p>
      </User>
      <Footer />
    </>
  );
}
