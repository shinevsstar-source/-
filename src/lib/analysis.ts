// 부린이 경매 부트캠프 - 권리분석 / 배당 / 위험도 / 실투자금 핵심 로직
//
// ⚠️ 학습(교육) 목적의 단순화된 모델입니다. 실제 경매 참여 시에는
//    반드시 전문가(법무사/변호사) 자문 및 등기부등본 원본 확인이 필요합니다.

import type {
  Property,
  Right,
  RightType,
  DividendResult,
  DividendRow,
  RiskAssessment,
  RiskFactor,
  RiskLevelCode,
  InvestmentEstimate,
  PropertyAnalysis,
} from './types'

// 말소기준권리가 될 수 있는 권리 종류 (교육용 단순화)
// 실제로는 저당권/근저당권/가압류/가처분/담보가등기/경매개시결정등기 중
// 등기부상 가장 먼저(우선순위가 빠른) 설정된 것이 말소기준권리가 됩니다.
const MALSO_KIJUN_CANDIDATES: RightType[] = ['저당권', '가압류', '가처분']

/**
 * 1) 말소기준권리 판별 + 각 권리의 소멸/인수 여부 계산
 */
export function analyzeRights(rights: Right[]): {
  malsoKijunRight: Right | null
  analyzedRights: Right[]
} {
  if (rights.length === 0) {
    return { malsoKijunRight: null, analyzedRights: [] }
  }

  const sorted = [...rights].sort((a, b) => a.priority - b.priority)

  // 말소기준권리 후보 중 가장 우선순위가 빠른(숫자가 작은) 것을 선택
  const candidates = sorted.filter((r) => MALSO_KIJUN_CANDIDATES.includes(r.right_type))
  const malsoKijunRight = candidates.length > 0 ? candidates[0] : sorted[0]
  const malsoPriority = malsoKijunRight.priority

  const analyzedRights = sorted.map((r) => {
    const isMalsoKijun = r.right_id === malsoKijunRight.right_id
    // 전세권/임차권이 말소기준권리보다 "먼저"(우선순위 숫자가 작음) 설정된 경우에만 낙찰자 인수
    const isAssumed =
      r.priority < malsoPriority && (r.right_type === '전세권' || r.right_type === '임차권')

    return {
      ...r,
      is_malso_kijun: isMalsoKijun,
      is_assumed: isAssumed,
    }
  })

  return {
    malsoKijunRight: { ...malsoKijunRight, is_malso_kijun: true },
    analyzedRights,
  }
}

/**
 * 2) 배당 시뮬레이션
 *    - 인수(is_assumed=true)되는 권리는 매각대금 배당 대상이 아님 (매수인이 별도 부담)
 *    - 소멸되는 권리들만 우선순위(priority) 순서대로 배당
 */
export function simulateDividend(
  auctionPrice: number,
  analyzedRights: Right[]
): DividendResult {
  const dividendCandidates = [...analyzedRights]
    .filter((r) => !r.is_assumed)
    .sort((a, b) => a.priority - b.priority)

  let remaining = auctionPrice
  const dividends: DividendRow[] = dividendCandidates.map((r, idx) => {
    const dividendAmount = Math.max(0, Math.min(remaining, r.amount))
    remaining -= dividendAmount
    return {
      rank: idx + 1,
      right_id: r.right_id,
      right_type: r.right_type,
      creditor: r.creditor,
      claim_amount: r.amount,
      dividend_amount: dividendAmount,
      ratio: r.amount > 0 ? Number((dividendAmount / r.amount).toFixed(4)) : 0,
    }
  })

  const totalDividendAmount = dividends.reduce((sum, d) => sum + d.dividend_amount, 0)

  return {
    auction_price: auctionPrice,
    dividends,
    total_dividend_amount: totalDividendAmount,
    remaining_amount: Math.max(0, remaining),
  }
}

/**
 * 3) 위험도 평가 (🟢🟡🔴 신호등)
 *    하드 오버라이드(치명적 위험 요인) 우선 판정 후, 없으면 점수제로 판정
 */
export function assessRisk(analyzedRights: Right[], dividend: DividendResult): RiskAssessment {
  const factors: RiskFactor[] = []

  const mortgageCount = analyzedRights.filter((r) => r.right_type === '저당권').length
  const hasJeonse = analyzedRights.some((r) => r.right_type === '전세권')
  const hasLease = analyzedRights.some((r) => r.right_type === '임차권')
  const seizureRights = analyzedRights.filter(
    (r) => r.right_type === '가압류' || r.right_type === '가처분'
  )
  const assumedRights = analyzedRights.filter((r) => r.is_assumed)

  // 배당 부족(0원 배당)이 발생한 전세권/임차권이 있는지 확인 → 명도 저항 가능성
  const underDividendRights = dividend.dividends.filter(
    (d) => (d.right_type === '전세권' || d.right_type === '임차권') && d.dividend_amount === 0
  )

  factors.push({
    factor: '저당권 수',
    score: mortgageCount * 8,
    weight: 1,
    description: `저당권 ${mortgageCount}건`,
  })
  if (hasJeonse) {
    factors.push({ factor: '전세권 존재', score: 15, weight: 1, description: '전세권 등기 존재' })
  }
  if (hasLease) {
    factors.push({ factor: '임차권 존재', score: 12, weight: 1, description: '임차권 등기 존재' })
  }
  if (seizureRights.length > 0) {
    factors.push({
      factor: '가압류/가처분 존재',
      score: 45 * seizureRights.length,
      weight: 1,
      description: `가압류/가처분 ${seizureRights.length}건 (법적 분쟁 가능성)`,
    })
  }
  if (underDividendRights.length > 0) {
    factors.push({
      factor: '배당 부족(전액 미배당)',
      score: 10 * underDividendRights.length,
      weight: 1,
      description: `${underDividendRights.length}건의 권리자가 배당을 전혀 받지 못해 명도 저항 가능성 있음`,
    })
  }
  if (assumedRights.length > 0) {
    factors.push({
      factor: '선순위 인수 권리 존재',
      score: 60,
      weight: 1,
      description: `${assumedRights.length}건의 선순위 전세권/임차권을 낙찰자가 인수해야 함`,
    })
  }

  const rawScore = factors.reduce((sum, f) => sum + f.score * f.weight, 0)
  const riskScore = Math.min(100, rawScore)

  // --- 하드 오버라이드 판정 (치명적 위험) ---
  let level: RiskLevelCode
  let overrideReason: string | undefined

  if (assumedRights.length > 0) {
    level = 'danger'
    overrideReason = '낙찰자가 인수해야 하는 선순위 전세권/임차권이 존재합니다.'
  } else if (seizureRights.length > 0) {
    level = 'danger'
    overrideReason = '가압류/가처분이 존재하여 법적 분쟁(소송) 가능성이 있습니다.'
  } else if (riskScore >= 60) {
    level = 'danger'
  } else if (riskScore >= 30) {
    level = 'caution'
  } else {
    level = 'safe'
  }

  const levelMeta: Record<RiskLevelCode, { label: string; recommendation: string }> = {
    safe: {
      label: '🟢 안전',
      recommendation: '말소기준권리 이후 인수할 권리가 없어 초보자도 입찰을 고려할 수 있습니다.',
    },
    caution: {
      label: '🟡 주의',
      recommendation:
        '권리 자체는 소멸되지만 점유자(전세인/임차인)와의 명도 협의가 필요할 수 있습니다. 신중히 검토하세요.',
    },
    danger: {
      label: '🔴 위험',
      recommendation:
        overrideReason ?? '위험 요소가 다수 존재합니다. 초보자는 입찰을 피하는 것을 권장합니다.',
    },
  }

  return {
    risk_level: level,
    risk_label: levelMeta[level].label,
    risk_score: Math.round(riskScore),
    factors,
    recommendation: levelMeta[level].recommendation,
    override_reason: overrideReason,
  }
}

/**
 * 4) 실투자금(총 소요자금) 계산
 *    총 소요자금 = 낙찰가 + 인수금액 + 명도비용 + 등기비용 + 중개수수료 + 리모델링예비비
 */
export function estimateInvestment(
  property: Property,
  analyzedRights: Right[],
  dividend: DividendResult
): InvestmentEstimate {
  const auctionPrice = dividend.auction_price

  const assumedRightsAmount = analyzedRights
    .filter((r) => r.is_assumed)
    .reduce((sum, r) => sum + r.amount, 0)

  // 소멸되었지만 배당을 전혀(또는 일부만) 받지 못한 전세권/임차권 -> 명도 합의금 성격 비용
  const unpaidOccupantAmount = dividend.dividends
    .filter((d) => d.right_type === '전세권' || d.right_type === '임차권')
    .reduce((sum, d) => sum + (d.claim_amount - d.dividend_amount), 0)

  const evictionCost = Math.round(unpaidOccupantAmount * 0.1)
  const registrationCost = 200000
  const brokerageFee = Math.round(auctionPrice * 0.005)

  const areaNumberMatch = property.area?.match(/[\d.]+/)
  const areaNumber = areaNumberMatch ? parseFloat(areaNumberMatch[0]) : 0
  const remodelingReserve = Math.round(areaNumber * 500000)

  const totalInvestment =
    auctionPrice + assumedRightsAmount + evictionCost + registrationCost + brokerageFee + remodelingReserve

  return {
    auction_price: auctionPrice,
    assumed_rights_amount: assumedRightsAmount,
    eviction_cost: evictionCost,
    registration_cost: registrationCost,
    brokerage_fee: brokerageFee,
    remodeling_reserve: remodelingReserve,
    total_investment: totalInvestment,
  }
}

/**
 * 전체 물건 분석 파이프라인
 */
export function analyzeProperty(property: Property, rights: Right[]): PropertyAnalysis {
  const { malsoKijunRight, analyzedRights } = analyzeRights(rights)
  const auctionPrice = property.expected_auction_price
  const dividend = simulateDividend(auctionPrice, analyzedRights)
  const risk = assessRisk(analyzedRights, dividend)
  const investment = estimateInvestment(property, analyzedRights, dividend)

  return {
    property,
    rights: analyzedRights,
    malso_kijun_right: malsoKijunRight,
    dividend,
    risk,
    investment,
  }
}
