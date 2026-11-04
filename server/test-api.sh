#!/usr/bin/env bash
# API 테스트 스크립트
# 사용법: bash server/test-api.sh
#   BASE=http://127.0.0.1:8787 LLM_API_KEY=키 bash server/test-api.sh

BASE="${BASE:-http://127.0.0.1:8787}"
AUTH=()
[ -n "$LLM_API_KEY" ] && AUTH=(-H "Authorization: Bearer $LLM_API_KEY")

run() {
  echo
  echo "### $1"
  shift
  curl -s -m 120 -w '\n[HTTP %{http_code}]\n' "$@"
}

run "1. GET /api/health" "$BASE/api/health"

run "2. POST /api/ask (기본 질문)" -X POST "$BASE/api/ask" \
  -H 'Content-Type: application/json' "${AUTH[@]}" \
  -d '{"question":"1+1은? 한 문장으로 답해줘"}'

run "3. POST /api/ask (이전 대화 history 포함)" -X POST "$BASE/api/ask" \
  -H 'Content-Type: application/json' "${AUTH[@]}" \
  -d '{"question":"방금 내가 물어본 게 뭐였지?","history":[{"question":"1+1은?","answer":"2입니다."}]}'

run "4. POST /api/ask (memo 포함)" -X POST "$BASE/api/ask" \
  -H 'Content-Type: application/json' "${AUTH[@]}" \
  -d '{"question":"내 이름이 뭐야?","memo":"사용자 이름은 홍길동이다."}'

run "5. POST /api/ask (빈 질문 → 400 기대)" -X POST "$BASE/api/ask" \
  -H 'Content-Type: application/json' "${AUTH[@]}" -d '{}'

run "6. 없는 경로 (404 기대)" "$BASE/api/unknown"
