// 부린이 경매 부트캠프 - 공용 타입 정의

export type RightType = '저당권' | '전세권' | '임차권' | '가압류' | '가처분' | '기타'

export interface Property {
  id?: number
  property_id: string
  address: string
  building_type: string
  area: string
  appraisal_price: number
  appraisal_ratio: number
  expected_auction_price: number
  court: string
  auction_datetime: string
  created_at?: string
}

export interface Right {
  id?: number
  right_id: string
  property_id: string
  right_type: RightType
  priority: number
  creditor: string
  amount: number
  registration_date: string
  notes?: string
  // 아래 필드는 분석 시 서버가 동적으로 계산하여 채워줌
  is_malso_kijun?: boolean
  is_assumed?: boolean // true = 낙찰자 인수, false = 소멸
}

export interface DividendRow {
  rank: number
  right_id: string
  right_type: RightType
  creditor: string
  claim_amount: number
  dividend_amount: number
  ratio: number // 0~1, 배당율
}

export interface DividendResult {
  auction_price: number
  dividends: DividendRow[]
  total_dividend_amount: number
  remaining_amount: number
}

export interface RiskFactor {
  factor: string
  score: number
  weight: number
  description: string
}

export type RiskLevelCode = 'safe' | 'caution' | 'danger'

export interface RiskAssessment {
  risk_level: RiskLevelCode
  risk_label: string // "🟢 안전" | "🟡 주의" | "🔴 위험"
  risk_score: number
  factors: RiskFactor[]
  recommendation: string
  override_reason?: string
}

export interface InvestmentEstimate {
  auction_price: number
  assumed_rights_amount: number // 인수해야 할 선순위 권리 합계
  eviction_cost: number         // 명도비용
  registration_cost: number     // 등기비용
  brokerage_fee: number         // 중개수수료
  remodeling_reserve: number    // 리모델링 예비비
  total_investment: number      // 실투자금(총 소요자금)
}

export interface PropertyAnalysis {
  property: Property
  rights: Right[]
  malso_kijun_right: Right | null
  dividend: DividendResult
  risk: RiskAssessment
  investment: InvestmentEstimate
}

// ─────────────────────────────────────────────
// 실전 사례학습 (Case Study)
// ─────────────────────────────────────────────

export type CaseDifficulty = '초급' | '중급' | '고급'

export interface CaseStudy {
  id?: number
  case_id: string
  title: string
  case_number?: string
  region: string
  building_type: string
  area?: string
  appraisal_price: number
  winning_bid_price: number
  bid_ratio?: number
  risk_level: RiskLevelCode
  rights_summary: string
  dividend_summary?: string
  difficulty: CaseDifficulty
  lessons_learned: string
  eviction_story?: string
  pitfalls?: string
  is_example: boolean | number // D1에서는 0/1로 저장, API 응답에서는 boolean으로 변환
  submitted_by?: string
  verified?: boolean | number
  created_at?: string
}
