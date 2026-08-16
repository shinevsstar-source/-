// 부린이 경매 부트캠프 - 규칙 기반 소크라테스식 챗봇
//
// 사용자가 스스로 깨닫도록, 정답을 바로 주기보다 분석 데이터를 근거로
// 설명 + 되묻는 질문(followup)을 함께 제공합니다.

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

interface Intent {
  keywords: string[]
  handler: (a: PropertyAnalysis) => { answer: string; followups: string[] }
}

const intents: Intent[] = [
  // 1) 위험도
  {
    keywords: ['위험도', '위험해', '위험한가', '위험 한가', '안전해', '안전한가'],
    handler: (a) => {
      const { risk, rights } = a
      const mortgageCount = rights.filter((r) => r.right_type === '저당권').length
      const seizure = rights.filter((r) => r.right_type === '가압류' || r.right_type === '가처분')
      const assumed = rights.filter((r) => r.is_assumed)

      let detail = `을구에 저당권 ${mortgageCount}건`
      if (seizure.length > 0) detail += `, 가압류/가처분 ${seizure.length}건`
      if (assumed.length > 0) detail += `, 낙찰자가 인수해야 할 권리 ${assumed.length}건`
      detail += '이 있습니다.'

      const answer = `${detail}\n\n종합 위험도 평가: ${risk.risk_label} (위험점수 ${risk.risk_score}/100)\n\n💡 ${risk.recommendation}`

      return {
        answer,
        followups: ['말소기준권리가 뭔가요?', '배당을 받을 수 있을까?', '입찰해야 할까?'],
      }
    },
  },

  // 2) 말소기준권리
  {
    keywords: ['말소기준권리', '말소 기준', '말소기준'],
    handler: (a) => {
      const mk = a.malso_kijun_right
      if (!mk) {
        return {
          answer: '이 물건은 등록된 권리가 없어 말소기준권리를 판별할 수 없습니다.',
          followups: ['이 물건은 입찰해야 할까?'],
        }
      }
      const answer =
        `말소기준권리란 "이 권리를 기준으로 그보다 뒤에 설정된 권리는 경매로 모두 소멸된다"는 기준선입니다.\n\n` +
        `이 물건의 말소기준권리는 **${mk.priority}순위 ${mk.right_type} (${mk.creditor}, ${formatWon(mk.amount)})** 입니다.\n\n` +
        `👉 스스로 확인해보세요: 등기부등본 을구에서 말소기준권리보다 "먼저"(우선순위 숫자가 더 작게) 설정된 전세권·임차권이 있나요? 있다면 그 권리는 낙찰자가 그대로 인수해야 합니다.`

      return {
        answer,
        followups: ['낙찰자가 인수해야 할 권리는?', '배당 1순위는 누구일까요?'],
      }
    },
  },

  // 3) 인수 권리
  {
    keywords: ['인수해야', '인수할', '인수 권리', '인수되는'],
    handler: (a) => {
      const assumed = a.rights.filter((r) => r.is_assumed)
      if (assumed.length === 0) {
        return {
          answer:
            '이 물건에는 낙찰자가 별도로 인수해야 할 권리가 없습니다. 말소기준권리보다 뒤에 설정된 권리들은 모두 경매로 소멸됩니다. 🎉',
          followups: ['배당을 받을 수 있을까?', '이 물건은 입찰해야 할까?'],
        }
      }
      const list = assumed
        .map((r) => `- ${r.priority}순위 ${r.right_type} (${r.creditor}, ${formatWon(r.amount)})`)
        .join('\n')
      const answer =
        `⚠️ 아래 권리는 말소기준권리보다 먼저 설정되어 있어 낙찰자가 그대로 떠안아야(인수) 합니다:\n\n${list}\n\n` +
        `즉, 낙찰가 외에 이 금액을 추가로 부담하거나 권리자와 별도 협의가 필요합니다.`
      return {
        answer,
        followups: ['이 물건에 입찰해야 할까?', '실투자금은 얼마나 될까?'],
      }
    },
  },

  // 4) 배당 순위/가능성
  {
    keywords: ['배당', '배당받을', '배당 순위', '배당순위', '배당 1순위'],
    handler: (a) => {
      const { dividend } = a
      if (dividend.dividends.length === 0) {
        return {
          answer: '배당 대상이 되는 권리가 없습니다 (모두 인수 대상이거나 권리가 없음).',
          followups: ['낙찰자가 인수해야 할 권리는?'],
        }
      }
      const rows = dividend.dividends
        .map(
          (d) =>
            `${d.rank}순위 ${d.right_type} (${d.creditor}): 청구 ${formatWon(
              d.claim_amount
            )} → 배당 ${formatWon(d.dividend_amount)} (배당율 ${(d.ratio * 100).toFixed(0)}%)`
        )
        .join('\n')
      const unpaid = dividend.dividends.filter((d) => d.dividend_amount < d.claim_amount)
      let tail = ''
      if (unpaid.length > 0) {
        tail = `\n\n⚠️ ${unpaid
          .map((d) => d.creditor)
          .join(', ')} 은(는) 청구액을 전액 배당받지 못합니다. 명도 시 저항이 있을 수 있으니 주의하세요.`
      }
      const answer = `예상 낙찰가 ${formatWon(dividend.auction_price)} 기준 배당 순서입니다:\n\n${rows}${tail}`
      return {
        answer,
        followups: ['명도가 가능할까?', '실투자금은 얼마나 될까?'],
      }
    },
  },

  // 5) 명도
  {
    keywords: ['명도', '명도가능', '내보낼', '점유자'],
    handler: (a) => {
      const occupantRights = a.rights.filter(
        (r) => r.right_type === '전세권' || r.right_type === '임차권'
      )
      if (occupantRights.length === 0) {
        return {
          answer:
            '등록된 전세권/임차권이 없어 별도 점유자 명도 이슈는 크지 않을 것으로 보입니다. 다만 실제 임장을 통해 현재 거주자 유무를 꼭 확인하세요.',
          followups: ['이 물건은 입찰해야 할까?'],
        }
      }
      const assumed = occupantRights.filter((r) => r.is_assumed)
      const dividendRows = a.dividend.dividends.filter(
        (d) => d.right_type === '전세권' || d.right_type === '임차권'
      )
      const fullyPaid = dividendRows.filter((d) => d.dividend_amount >= d.claim_amount)
      const notPaid = dividendRows.filter((d) => d.dividend_amount < d.claim_amount)

      let answer = ''
      if (assumed.length > 0) {
        answer += `⚠️ 인수해야 하는 전세권/임차권이 있어 명도 난이도가 높습니다 (권리자와 직접 협의 또는 소송 필요할 수 있음).\n\n`
      }
      if (fullyPaid.length > 0) {
        answer += `배당이 전액 지급되는 권리자(${fullyPaid
          .map((d) => d.creditor)
          .join(', ')})는 상대적으로 명도에 협조적일 가능성이 높습니다 (🟢).\n\n`
      }
      if (notPaid.length > 0) {
        answer += `배당을 전액 받지 못하는 권리자(${notPaid
          .map((d) => d.creditor)
          .join(', ')})는 명도에 저항할 가능성이 있습니다 (🔴). 명도소송 및 강제집행 절차를 고려해야 할 수 있습니다.`
      }
      if (!answer) answer = '점유자 관련 배당 정보를 확인할 수 없습니다.'

      return {
        answer,
        followups: ['실투자금은 얼마나 될까?', '이 물건은 입찰해야 할까?'],
      }
    },
  },

  // 6) 실투자금
  {
    keywords: ['실투자금', '투자금', '얼마나 필요', '총 비용', '총비용'],
    handler: (a) => {
      const inv = a.investment
      const answer =
        `실투자금(총 소요자금) 예상 내역:\n\n` +
        `- 예상 낙찰가: ${formatWon(inv.auction_price)}\n` +
        (inv.assumed_rights_amount > 0
          ? `- 인수 권리 금액: ${formatWon(inv.assumed_rights_amount)}\n`
          : '') +
        `- 명도비용(추정): ${formatWon(inv.eviction_cost)}\n` +
        `- 등기비용: ${formatWon(inv.registration_cost)}\n` +
        `- 중개수수료: ${formatWon(inv.brokerage_fee)}\n` +
        `- 리모델링 예비비: ${formatWon(inv.remodeling_reserve)}\n\n` +
        `👉 총 예상 소요자금: **${formatWon(inv.total_investment)}**\n\n` +
        `⚠️ 실제로는 대출 가능 여부, 취득세, 명도 협상 결과에 따라 달라질 수 있습니다.`
      return {
        answer,
        followups: ['이 물건은 입찰해야 할까?', '위험도는 어느 정도인가요?'],
      }
    },
  },

  // 7) 입찰 여부 (종합)
  {
    keywords: ['입찰해야', '입찰할까', '입찰 결정', '살까', '사도 될까'],
    handler: (a) => {
      const { risk } = a
      const checklist = [
        '등기부등본 을구(권리) 확인',
        '말소기준권리 및 인수권리 확인',
        '배당 시뮬레이션 결과 확인',
        '실투자금 여력 확인',
        '임장(현장 방문)을 통한 점유 현황 확인',
      ]
      const checklistText = checklist.map((c) => `☑ ${c}`).join('\n')

      let verdict = ''
      if (risk.risk_level === 'safe') {
        verdict = '🟢 위 체크리스트를 모두 확인했다면, 초보자도 입찰을 고려해볼 수 있는 물건입니다.'
      } else if (risk.risk_level === 'caution') {
        verdict = '🟡 명도 이슈 등 주의할 점이 있습니다. 경험을 좀 더 쌓은 뒤 도전하는 것을 권장합니다.'
      } else {
        verdict = '🔴 위험 요소가 커서 초보자는 입찰을 피하는 것이 안전합니다.'
      }

      const answer = `스스로 판단해보기 위한 체크리스트입니다:\n\n${checklistText}\n\n${verdict}`
      return {
        answer,
        followups: ['위험도는 어느 정도인가요?', '실투자금은 얼마나 될까?'],
      }
    },
  },

  // 8) 저당권 설명
  {
    keywords: ['저당권이 있으면', '저당권이란', '저당권 뜻', '저당권 2개'],
    handler: (a) => {
      const mortgages = a.rights.filter((r) => r.right_type === '저당권')
      const total = mortgages.reduce((s, r) => s + r.amount, 0)
      const answer =
        `저당권은 경매가 진행되면 원칙적으로 모두 소멸(말소)되는 권리입니다. 은행 등 채권자는 배당을 통해 채권을 회수하고, 낙찰자는 저당권 부담 없는 깨끗한 부동산을 받게 됩니다.\n\n` +
        `이 물건에는 저당권 ${mortgages.length}건, 합계 ${formatWon(total)}이 설정되어 있습니다.\n\n` +
        `다만 선순위 저당금이 크면 후순위 권리자(전세인 등)에게 돌아갈 배당액이 줄어들어, 명도 협의가 어려워질 수 있습니다.`
      return {
        answer,
        followups: ['배당을 받을 수 있을까?', '명도가 가능할까?'],
      }
    },
  },

  // 9) 등기부등본 기초
  {
    keywords: ['등기부등본', '표제부', '갑구', '을구'],
    handler: (a) => {
      const answer =
        `등기부등본은 부동산의 신분증으로, 3가지 섹션으로 구성됩니다.\n\n` +
        `📄 표제부: 부동산의 표시(주소, 면적, 종류)\n` +
        `📄 갑구: 소유권에 관한 사항(현재 소유자, 소유권 이전 이력)\n` +
        `📄 을구: 소유권 외의 권리(저당권, 전세권, 임차권, 가압류 등) ⭐ 가장 중요!\n\n` +
        `이 물건(${a.property.property_id})의 을구에는 ${a.rights.length}건의 권리가 등록되어 있습니다. 좌측 권리분석 패널에서 확인해보세요.`
      return {
        answer,
        followups: ['말소기준권리가 뭔가요?', '이 물건의 위험도는?'],
      }
    },
  },

  // 10) 가격/감정가
  {
    keywords: ['감정가', '낙찰가율', '가격'],
    handler: (a) => {
      const p = a.property
      const answer =
        `감정가는 법원이 지정한 감정평가사가 매긴 "적정 시세"이며, 실제 낙찰가와는 다릅니다.\n\n` +
        `- 감정가: ${formatWon(p.appraisal_price)}\n` +
        `- 예상 낙찰가율: ${(p.appraisal_ratio * 100).toFixed(0)}%\n` +
        `- 예상 낙찰가: ${formatWon(p.expected_auction_price)}\n\n` +
        `👉 낙찰가율은 지역/물건종류/시장상황에 따라 달라지므로, 유사 물건의 최근 낙찰 사례를 함께 참고하는 것이 좋습니다.`
      return {
        answer,
        followups: ['실투자금은 얼마나 될까?', '이 물건의 위험도는?'],
      }
    },
  },
]

const DEFAULT_FOLLOWUPS = [
  '이 물건의 위험도는?',
  '배당을 받을 수 있을까?',
  '입찰해야 할까?',
]

export function answerQuestion(
  question: string,
  analysis: PropertyAnalysis | null
): { answer: string; followups: string[] } {
  if (!analysis) {
    return {
      answer: '먼저 좌측에서 물건을 검색해주세요! 물건을 선택하면 구체적으로 분석해드릴게요. 🔍',
      followups: ['2024타경100001', '2024타경100002', '2024타경100003'],
    }
  }

  const normalized = question.trim()
  for (const intent of intents) {
    if (intent.keywords.some((kw) => normalized.includes(kw))) {
      return intent.handler(analysis)
    }
  }

  // 매칭 실패 시 소크라테스식 되묻기
  return {
    answer:
      `좋은 질문이네요! 조금 더 구체적으로 여쭤봐 주시겠어요? 예를 들어 "이 물건의 위험도는?", "말소기준권리가 뭔가요?", "배당을 받을 수 있을까?" 처럼 물어보시면 데이터를 근거로 설명해드릴게요. 😊\n\n` +
      `💡 힌트: 먼저 좌측 권리분석 패널에서 을구의 권리들을 하나씩 살펴보세요. 무엇이 가장 위험해 보이나요?`,
    followups: DEFAULT_FOLLOWUPS,
  }
}
