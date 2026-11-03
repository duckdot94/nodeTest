import { useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import FormField from './FormField';

/**
 * 폼 제어하기
 * 1. 제어 컴포넌트(Controlled Component)
 *    - 입력 요소의 value를 state로 관리하고, onChange로 state를 갱신한다.
 *    - 입력값이 항상 리액트 상태와 일치하므로 유효성 검사, 포맷팅 등이 쉽다.
 * 2. 비제어 컴포넌트(Uncontrolled Component)
 *    - DOM이 값을 직접 관리하고, 필요할 때 ref로 값을 읽는다.
 */

interface FormValues {
  name: string;
  email: string;
  age: string;
  gender: string;
  job: string;
  hobbies: string[];
  intro: string;
  agree: boolean;
}

type FormErrors = Partial<Record<keyof FormValues, string>>;

const initialValues: FormValues = {
  name: '',
  email: '',
  age: '',
  gender: '',
  job: '',
  hobbies: [],
  intro: '',
  agree: false,
};

const HOBBIES = ['독서', '운동', '게임', '여행'];

function validate(values: FormValues): FormErrors {
  const errors: FormErrors = {};
  if (!values.name.trim()) errors.name = '이름을 입력하세요.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) errors.email = '올바른 이메일 형식이 아닙니다.';
  const age = Number(values.age);
  if (!values.age || !Number.isInteger(age) || age < 1 || age > 120) errors.age = '나이는 1~120 사이의 정수여야 합니다.';
  if (!values.gender) errors.gender = '성별을 선택하세요.';
  if (!values.job) errors.job = '직업을 선택하세요.';
  if (!values.agree) errors.agree = '약관에 동의해야 합니다.';
  return errors;
}

export default function App() {
  const [values, setValues] = useState<FormValues>(initialValues);
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitted, setSubmitted] = useState<FormValues | null>(null);

  // 비제어 컴포넌트 예제: 값은 DOM이 관리하고, 제출 시 ref로 읽는다.
  const memoRef = useRef<HTMLInputElement>(null);
  const [memo, setMemo] = useState('');

  /**
   * 하나의 핸들러로 여러 입력 요소 처리
   * name 속성을 state의 키로 사용한다.
   * checkbox는 value가 아니라 checked를 읽어야 한다.
   */
  const changeHandler = (
    e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, value, type } = e.target;
    const next = type === 'checkbox' && !(name === 'hobbies')
      ? (e.target as HTMLInputElement).checked
      : value;
    setValues((prev) => ({ ...prev, [name]: next }));
  };

  // 체크박스 여러 개 -> 배열 상태
  const hobbyHandler = (e: ChangeEvent<HTMLInputElement>) => {
    const { value, checked } = e.target;
    setValues((prev) => ({
      ...prev,
      hobbies: checked ? [...prev.hobbies, value] : prev.hobbies.filter((h) => h !== value),
    }));
  };

  const submitHandler = (e: FormEvent<HTMLFormElement>) => {
    // 기본 동작(페이지 새로고침) 방지
    e.preventDefault();
    const nextErrors = validate(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitted(values);
    setMemo(memoRef.current?.value ?? '');
  };

  const resetHandler = () => {
    setValues(initialValues);
    setErrors({});
    setSubmitted(null);
    setMemo('');
    if (memoRef.current) memoRef.current.value = '';
  };

  return (
    <div style={{ maxWidth: 480, margin: '40px auto', fontFamily: 'sans-serif' }}>
      <h2>회원 가입</h2>
      <form onSubmit={submitHandler} onReset={resetHandler} noValidate>
        <FormField label="이름" error={errors.name}>
          <input type="text" name="name" value={values.name} onChange={changeHandler} />
        </FormField>

        <FormField label="이메일" error={errors.email}>
          <input type="email" name="email" value={values.email} onChange={changeHandler} />
        </FormField>

        <FormField label="나이" error={errors.age}>
          <input type="number" name="age" value={values.age} onChange={changeHandler} />
        </FormField>

        <FormField label="성별" error={errors.gender} group>
          {/* radio: 같은 name, checked로 제어 */}
          {['male', 'female'].map((g) => (
            <label key={g} style={{ marginRight: 12 }}>
              <input
                type="radio"
                name="gender"
                value={g}
                checked={values.gender === g}
                onChange={changeHandler}
              />
              {g === 'male' ? '남성' : '여성'}
            </label>
          ))}
        </FormField>

        <FormField label="직업" error={errors.job}>
          <select name="job" value={values.job} onChange={changeHandler}>
            <option value="">선택하세요</option>
            <option value="developer">개발자</option>
            <option value="designer">디자이너</option>
            <option value="student">학생</option>
          </select>
        </FormField>

        <FormField label="취미" group>
          {HOBBIES.map((h) => (
            <label key={h} style={{ marginRight: 12 }}>
              <input
                type="checkbox"
                name="hobbies"
                value={h}
                checked={values.hobbies.includes(h)}
                onChange={hobbyHandler}
              />
              {h}
            </label>
          ))}
        </FormField>

        <FormField label={`자기소개 (${values.intro.length}/100)`}>
          <textarea
            name="intro"
            rows={3}
            maxLength={100}
            value={values.intro}
            onChange={changeHandler}
          />
        </FormField>

        <FormField label="메모 (비제어 컴포넌트)">
          <input type="text" ref={memoRef} defaultValue="" />
        </FormField>

        <FormField label="약관" error={errors.agree} group>
          <label>
            <input type="checkbox" name="agree" checked={values.agree} onChange={changeHandler} />
            약관에 동의합니다.
          </label>
        </FormField>

        <button type="submit">가입</button>{' '}
        <button type="reset">초기화</button>
      </form>

      {submitted && (
        <>
          <h3>제출 결과</h3>
          <pre>{JSON.stringify({ ...submitted, memo }, null, 2)}</pre>
        </>
      )}
    </div>
  );
}
