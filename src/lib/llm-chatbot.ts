// 부린이 경매 부트캠프 - 챗봇 튜터 "소크라" (LLM 기반 응답 엔진)
//
// 실제 물건 분석 데이터를 컨텍스트로 주입해, LLM이 숫자를 지어내지 않고
// 우리 서버가 계산한 값만 근거로 소크라테스식(정답을 바로 주기보다 스스로
// 깨닫도록 되묻는) 답변을 생성하도록 합니다.
//
// 실패(키 미설정/네트워크 오류/타임아웃/파싱 실패) 시에는 호출부(index.tsx)에서
// 기존 규칙 기반 엔진(chatbot.ts)으로 자동 폴백합니다.

import type { PropertyAnalysis } from './types'

function formatWon(n: number): string {
  const eok = Math.floor(n / 100000000)
  const man = Math.floor((n % 100000000) / 10000)
  const parts: string[] = []
  if (eok > 0) parts.push(`${eok}억`)
  if (man > 0) parts.push(`${man.toLocaleString()}만원`)
  if (parts.length === 0) parts.push(`${n.toLocaleString()}원`)
  return parts.join(' ')
}

export interface ChatTurn {
  role: 'user' | 'bot'
  text: string
}

export interface LLMEnv {
  OPENAI_API_KEY?: string
  OPENAI_BASE_URL?: string
}

const SYSTEM_PROMPT = `당신은 "부린이 경매 부트캠프"라는 부동산 경매 학습 플랫폼의 튜터봇 "소크라"입니다.

## 역할과 태도
- 초보 투자자(부린이)가 부동산 경매의 권리분석·배당·명도·입찰 판단을 스스로 이해하도록 돕는 소크라테스식 튜터입니다.
- 정답을 곧바로 던져주기보다, 근거를 먼저 설명한 뒤 사용자가 스스로 확인해볼 수 있는 질문을 함께 제시하세요.
- 친절하고 다정한 반말이 아닌 존댓말을 사용하고, 이모지를 적절히(과하지 않게) 섞어 친근하게 답하세요.
- 답변은 너무 길지 않게, 핵심 위주로 정리하세요 (필요하면 목록/굵은 글씨 활용).

## 매우 중요한 규칙
1. **숫자는 반드시 아래 "물건 분석 데이터"에 있는 값만 사용하세요. 데이터에 없는 금액/날짜/사실을 절대 추측하거나 지어내지 마세요.**
2. 물건이 선택되지 않은 상태(데이터 없음)에서는 일반적인 경매 개념(전세권, 임차권, 말소기준권리, 배당, 명도, 공매vs경매, 사건번호, 감정가/낙찰가, 위험도 신호등 등)은 일반 지식으로 설명해도 되지만, 특정 물건에 대한 구체적 수치는 답할 수 없다고 안내하고 먼저 물건을 검색/선택하도록 안내하세요.
3. 법률 자문이 아니라 학습 목적의 참고 설명임을 필요 시 짧게 언급하고, 실제 입찰 전에는 등기부등본 원본 확인과 임장(현장 방문)이 필요하다는 점을 상기시키세요.
4. 사용자의 질문이 경매/부동산과 전혀 무관하면, 정중히 화제를 경매 학습으로 되돌리세요.

## 출력 형식
반드시 아래 JSON 형식으로만 응답하세요 (설명, 코드블록 표시 없이 순수 JSON 객체 하나만):
{"answer": "사용자에게 보여줄 답변 본문 (마크다운 굵게 ** 사용 가능, 줄바꿈은 \\n)", "followups": ["다음에 물어보면 좋을 질문1", "질문2", "질문3"]}

followups는 현재 대화 맥락에서 사용자가 이어서 궁금해할 만한 짧은 질문 2~3개입니다.`

function buildAnalysisContext(a: PropertyAnalysis): string {
  const mk = a.malso_kijun_right
  const rightsLines = a.rights
    .map(
      (r) =>
        `  - ${r.priority}순위 ${r.right_type} / 채권자: ${r.creditor} / 금액: ${formatWon(r.amount)} / 등기일: ${
          r.registration_date
        } / 말소기준권리 여부: ${r.is_malso_kijun ? '예' : '아니오'} / 낙찰자 인수 여부: ${
          r.is_assumed ? '예 (인수 대상)' : '아니오 (소멸)'
        }`
    )
    .join('\n')

  const dividendLines = a.dividend.dividends
    .map(
      (d) =>
        `  - ${d.rank}순위 ${d.right_type}(${d.creditor}): 청구액 ${formatWon(
          d.claim_amount
        )} → 배당액 ${formatWon(d.dividend_amount)} (배당율 ${(d.ratio * 100).toFixed(0)}%)`
    )
    .join('\n')

  const factorLines = a.risk.factors
    .map((f) => `  - ${f.factor}: ${f.description} (점수 ${f.score}, 가중치 ${f.weight})`)
    .join('\n')

  return `
[물건 기본 정보]
- 사건번호: ${a.property.property_id}
- 주소: ${a.property.address}
- 건물유형: ${a.property.building_type} / 면적: ${a.property.area}
- 담당 법원: ${a.property.court}
- 매각기일: ${a.property.auction_datetime}
- 감정가: ${formatWon(a.property.appraisal_price)}
- 예상 낙찰가율: ${(a.property.appraisal_ratio * 100).toFixed(0)}%
- 예상 낙찰가: ${formatWon(a.property.expected_auction_price)}

[말소기준권리]
${mk ? `${mk.priority}순위 ${mk.right_type} (${mk.creditor}, ${formatWon(mk.amount)})` : '등록된 권리 없음 (판별 불가)'}

[을구 권리 목록 (${a.rights.length}건)]
${rightsLines || '  (등록된 권리 없음)'}

[배당 시뮬레이션] (예상 낙찰가 ${formatWon(a.dividend.auction_price)} 기준)
${dividendLines || '  (배당 대상 권리 없음)'}
- 총 배당액: ${formatWon(a.dividend.total_dividend_amount)} / 잔여액: ${formatWon(a.dividend.remaining_amount)}

[위험도 평가]
- 종합 판정: ${a.risk.risk_label} (위험점수 ${a.risk.risk_score}/100)
- 판단 근거:
${factorLines || '  (세부 근거 없음)'}
- 추천 코멘트: ${a.risk.recommendation}
${a.risk.override_reason ? `- 강제 위험 판정 사유: ${a.risk.override_reason}` : ''}

[실투자금(총 소요자금) 추정]
- 예상 낙찰가: ${formatWon(a.investment.auction_price)}
- 인수 권리 금액: ${formatWon(a.investment.assumed_rights_amount)}
- 명도비용(추정): ${formatWon(a.investment.eviction_cost)}
- 등기비용: ${formatWon(a.investment.registration_cost)}
- 중개수수료: ${formatWon(a.investment.brokerage_fee)}
- 리모델링 예비비: ${formatWon(a.investment.remodeling_reserve)}
- 총 예상 소요자금: ${formatWon(a.investment.total_investment)}
`.trim()
}

interface LLMChatResult {
  answer: string
  followups: string[]
}

const DEFAULT_MODEL = 'gpt-5-mini'
const REQUEST_TIMEOUT_MS = 30000

export async function answerQuestionWithLLM(
  question: string,
  analysis: PropertyAnalysis | null,
  history: ChatTurn[],
  env: LLMEnv
): Promise<LLMChatResult> {
  const apiKey = env.OPENAI_API_KEY
  const baseUrl = env.OPENAI_BASE_URL || 'https://www.genspark.ai/api/llm_proxy/v1'

  if (!apiKey) {
    throw new Error('OPENAI_API_KEY not configured')
  }

  const contextBlock = analysis
    ? `아래는 사용자가 현재 화면에서 선택 중인 물건의 실제 분석 데이터입니다. 이 데이터의 값만 근거로 답변하세요.\n\n${buildAnalysisContext(
        analysis
      )}`
    : '사용자는 현재 특정 물건을 선택하지 않았습니다. 물건 관련 구체적 수치는 답할 수 없으니, 먼저 물건을 검색/선택하도록 안내하거나 일반적인 경매 개념 질문에 답하세요.'

  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'system', content: contextBlock },
  ]

  // 최근 대화 맥락 최대 6턴(12메시지)만 포함
  const recentHistory = history.slice(-12)
  for (const turn of recentHistory) {
    messages.push({ role: turn.role === 'user' ? 'user' : 'assistant', content: turn.text })
  }

  messages.push({ role: 'user', content: question })

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

  let res: Response
  try {
    res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: DEFAULT_MODEL,
        messages,
        response_format: { type: 'json_object' },
        reasoning_effort: 'low',
      }),
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timeout)
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`LLM request failed: ${res.status} ${text.slice(0, 200)}`)
  }

  const data = await res.json<{
    choices?: Array<{ message?: { content?: string } }>
  }>()

  const content = data.choices?.[0]?.message?.content
  if (!content) {
    throw new Error('LLM response has no content')
  }

  let parsed: { answer?: string; followups?: string[] }
  try {
    parsed = JSON.parse(content)
  } catch {
    // JSON 파싱 실패 시, 순수 텍스트를 답변으로 사용하고 followups는 빈 배열
    return { answer: content.trim(), followups: [] }
  }

  const answer = typeof parsed.answer === 'string' && parsed.answer.trim() ? parsed.answer.trim() : content.trim()
  const followups = Array.isArray(parsed.followups)
    ? parsed.followups.filter((f): f is string => typeof f === 'string').slice(0, 3)
    : []

  return { answer, followups }
}
