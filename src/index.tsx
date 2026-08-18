import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { serveStatic } from 'hono/cloudflare-workers'
import { renderer } from './renderer'
import { analyzeProperty, simulateDividend, estimateInvestment } from './lib/analysis'
import { answerQuestion } from './lib/chatbot'
import { answerQuestionWithLLM, type ChatTurn } from './lib/llm-chatbot'
import { lookupCourtCase, COURT_CODES } from './lib/court-auction'
import { parseRegistryPdf } from './lib/registry-pdf'
import type { Property, Right, PropertyAnalysis, CaseStudy } from './lib/types'

type Bindings = {
  DB: D1Database
  OPENAI_API_KEY?: string
  OPENAI_BASE_URL?: string
}

const app = new Hono<{ Bindings: Bindings }>()

app.use('/api/*', cors())
app.use('/static/*', serveStatic({ root: './public' }))
app.use(renderer)

// ------------------------------------------------------------------
// 헬퍼: DB에서 property + rights 조회 후 분석까지 수행
// ------------------------------------------------------------------
async function loadAndAnalyze(db: D1Database, propertyId: string): Promise<PropertyAnalysis | null> {
  const property = await db
    .prepare('SELECT * FROM properties WHERE property_id = ?')
    .bind(propertyId)
    .first<Property>()

  if (!property) return null

  const { results } = await db
    .prepare('SELECT * FROM rights WHERE property_id = ? ORDER BY priority ASC')
    .bind(propertyId)
    .all<Right>()

  return analyzeProperty(property, results || [])
}

// ------------------------------------------------------------------
// API: 물건 검색 (물건번호 또는 주소 부분 검색)
// GET /api/properties/search?query=xxx
// ------------------------------------------------------------------
app.get('/api/properties/search', async (c) => {
  const query = c.req.query('query')?.trim() || ''
  const db = c.env.DB

  let stmt
  if (!query) {
    stmt = db.prepare('SELECT * FROM properties ORDER BY created_at DESC LIMIT 20')
  } else {
    stmt = db
      .prepare(
        `SELECT * FROM properties
         WHERE property_id LIKE ? OR address LIKE ?
         ORDER BY created_at DESC LIMIT 20`
      )
      .bind(`%${query}%`, `%${query}%`)
  }

  const { results } = await stmt.all<Property>()

  return c.json({ success: true, data: results, total: results.length })
})

// ------------------------------------------------------------------
// API: 대법원 법원코드 목록 조회 (관할법원 자동완성용)
// GET /api/court-auction/courts
// ------------------------------------------------------------------
app.get('/api/court-auction/courts', async (c) => {
  return c.json({ success: true, data: COURT_CODES })
})

// ------------------------------------------------------------------
// API: 대법원 경매정보 "베스트 에포트" 자동조회
// 사건번호 + 관할법원을 입력하면 대법원 내부 API를 직접 호출해
// 사건 정보를 가져온다. 대법원 사이트는 공식 오픈API가 없고 자동화에
// 민감하여 IP 차단이 발생할 수 있으므로, 실패/차단 시에도 항상
// success:true + status 필드로 결과를 알려 프론트엔드가 수동입력
// 폴백으로 자연스럽게 전환할 수 있게 한다 (예외를 던지지 않음).
// POST /api/court-auction/lookup  { court, caseNumber }
// ------------------------------------------------------------------
app.post('/api/court-auction/lookup', async (c) => {
  const body = await c.req.json<{ court?: string; caseNumber?: string }>().catch(() => ({}))
  const court = (body.court || '').trim()
  const caseNumber = (body.caseNumber || '').trim()

  if (!court || !caseNumber) {
    return c.json(
      {
        success: false,
        error: 'INVALID_REQUEST',
        message: '관할법원과 사건번호를 모두 입력해주세요.',
      },
      400
    )
  }

  const result = await lookupCourtCase({ courtNameOrCode: court, caseNumber })

  // 자동조회 자체(HTTP 처리)는 정상적으로 끝났으므로 success: true.
  // 실제 조회 성공 여부는 data.status(success/not_found/blocked/error)로 판단.
  return c.json({ success: true, data: result })
})

// ------------------------------------------------------------------
// API: 등기부등본(등기사항전부증명서) PDF "베스트 에포트" 자동 파싱
// POST /api/registry/parse-pdf  (multipart/form-data, field name: "file")
//
// 등기소마다 PDF 레이아웃이 조금씩 달라 100% 인식을 보장하지 않으므로,
// 항상 success: true(HTTP 처리 성공)로 응답하고 실제 파싱 결과는
// data.status(success/partial/not_found/error)로 프론트에 알린다.
// 파싱이 실패해도 예외를 던지지 않고 기존 수동입력 플로우로 전환된다.
// ------------------------------------------------------------------
const MAX_PDF_SIZE = 10 * 1024 * 1024 // 10MB

app.post('/api/registry/parse-pdf', async (c) => {
  let formData: FormData
  try {
    formData = await c.req.formData()
  } catch {
    return c.json(
      { success: false, error: 'INVALID_REQUEST', message: 'PDF 파일을 multipart/form-data로 전송해주세요.' },
      400
    )
  }

  const file = formData.get('file')
  if (!(file instanceof File)) {
    return c.json(
      { success: false, error: 'INVALID_REQUEST', message: '업로드된 PDF 파일(file 필드)이 없습니다.' },
      400
    )
  }

  if (file.size === 0) {
    return c.json({ success: false, error: 'EMPTY_FILE', message: '빈 파일입니다.' }, 400)
  }
  if (file.size > MAX_PDF_SIZE) {
    return c.json(
      { success: false, error: 'FILE_TOO_LARGE', message: 'PDF 파일이 너무 큽니다 (최대 10MB).' },
      400
    )
  }
  if (file.type && file.type !== 'application/pdf' && !file.name?.toLowerCase().endsWith('.pdf')) {
    return c.json({ success: false, error: 'INVALID_FILE_TYPE', message: 'PDF 파일만 업로드할 수 있습니다.' }, 400)
  }

  const buffer = await file.arrayBuffer()
  const result = await parseRegistryPdf(buffer)

  return c.json({ success: true, data: result })
})

// ------------------------------------------------------------------
// API: 물건 신규 등록 (기본정보 + 권리 목록을 한 번에 등록)
// POST /api/properties
// ------------------------------------------------------------------
app.post('/api/properties', async (c) => {
  const db = c.env.DB
  const body = await c.req.json<{
    propertyId: string
    address: string
    buildingType?: string
    area?: string
    appraisalPrice: number
    appraisalRatio?: number
    expectedAuctionPrice?: number
    court?: string
    auctionDatetime?: string
    rights?: Array<{
      rightType: string
      priority: number
      creditor?: string
      amount: number
      registrationDate?: string
      notes?: string
    }>
  }>()

  if (!body.propertyId || !body.address || !body.appraisalPrice) {
    return c.json(
      {
        success: false,
        error: 'INVALID_REQUEST',
        message: '필수 파라미터가 누락되었습니다.',
        details: ['propertyId, address, appraisalPrice is required'],
      },
      400
    )
  }

  const existing = await db
    .prepare('SELECT property_id FROM properties WHERE property_id = ?')
    .bind(body.propertyId)
    .first()
  if (existing) {
    return c.json(
      {
        success: false,
        error: 'DUPLICATE_PROPERTY',
        message: '이미 등록된 물건번호입니다.',
      },
      409
    )
  }

  const appraisalRatio = body.appraisalRatio ?? 0.6
  const expectedAuctionPrice =
    body.expectedAuctionPrice ?? Math.round(body.appraisalPrice * appraisalRatio)

  await db
    .prepare(
      `INSERT INTO properties
        (property_id, address, building_type, area, appraisal_price, appraisal_ratio, expected_auction_price, court, auction_datetime)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      body.propertyId,
      body.address,
      body.buildingType || '기타',
      body.area || '-',
      body.appraisalPrice,
      appraisalRatio,
      expectedAuctionPrice,
      body.court || '-',
      body.auctionDatetime || null
    )
    .run()

  if (body.rights && body.rights.length > 0) {
    for (const r of body.rights) {
      if (!r.rightType || !r.amount || !r.priority) continue
      const rightId = `right_${Date.now()}_${Math.floor(Math.random() * 100000)}`
      await db
        .prepare(
          `INSERT INTO rights (right_id, property_id, right_type, priority, creditor, amount, registration_date, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          rightId,
          body.propertyId,
          r.rightType,
          r.priority,
          r.creditor || '',
          r.amount,
          r.registrationDate || null,
          r.notes || null
        )
        .run()
    }
  }

  return c.json(
    {
      success: true,
      data: { propertyId: body.propertyId },
    },
    201
  )
})

// ------------------------------------------------------------------
// API: 물건 상세 조회 (전체 분석 결과 포함)
// GET /api/properties/:propertyId
// ------------------------------------------------------------------
app.get('/api/properties/:propertyId', async (c) => {
  const propertyId = c.req.param('propertyId')
  const analysis = await loadAndAnalyze(c.env.DB, propertyId)

  if (!analysis) {
    return c.json(
      { success: false, error: 'PROPERTY_NOT_FOUND', message: '해당 물건을 찾을 수 없습니다.' },
      404
    )
  }

  return c.json({ success: true, data: analysis })
})

// ------------------------------------------------------------------
// API: 권리 정보 추가
// POST /api/properties/:propertyId/rights
// ------------------------------------------------------------------
app.post('/api/properties/:propertyId/rights', async (c) => {
  const propertyId = c.req.param('propertyId')
  const db = c.env.DB
  const body = await c.req.json<{
    rightType: string
    creditor: string
    amount: number
    priority: number
    registrationDate?: string
    notes?: string
  }>()

  if (!body.rightType || !body.amount || !body.priority) {
    return c.json(
      {
        success: false,
        error: 'INVALID_REQUEST',
        message: '필수 파라미터가 누락되었습니다.',
        details: ['rightType, amount, priority is required'],
      },
      400
    )
  }

  const property = await db
    .prepare('SELECT property_id FROM properties WHERE property_id = ?')
    .bind(propertyId)
    .first()
  if (!property) {
    return c.json(
      { success: false, error: 'PROPERTY_NOT_FOUND', message: '해당 물건을 찾을 수 없습니다.' },
      404
    )
  }

  const rightId = `right_${Date.now()}_${Math.floor(Math.random() * 1000)}`

  await db
    .prepare(
      `INSERT INTO rights (right_id, property_id, right_type, priority, creditor, amount, registration_date, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      rightId,
      propertyId,
      body.rightType,
      body.priority,
      body.creditor || '',
      body.amount,
      body.registrationDate || null,
      body.notes || null
    )
    .run()

  return c.json(
    {
      success: true,
      data: { rightId, propertyId, ...body },
    },
    201
  )
})

// ------------------------------------------------------------------
// API: 배당 시뮬레이션 (임의의 낙찰가로 재계산)
// POST /api/properties/:propertyId/simulate-dividend
// ------------------------------------------------------------------
app.post('/api/properties/:propertyId/simulate-dividend', async (c) => {
  const propertyId = c.req.param('propertyId')
  const db = c.env.DB
  const body = await c.req.json<{ auctionPrice: number }>()

  if (!body.auctionPrice || body.auctionPrice <= 0) {
    return c.json(
      {
        success: false,
        error: 'INVALID_REQUEST',
        message: '필수 파라미터가 누락되었습니다.',
        details: ['auctionPrice is required'],
      },
      400
    )
  }

  const analysis = await loadAndAnalyze(db, propertyId)
  if (!analysis) {
    return c.json(
      { success: false, error: 'PROPERTY_NOT_FOUND', message: '해당 물건을 찾을 수 없습니다.' },
      404
    )
  }

  const dividend = simulateDividend(body.auctionPrice, analysis.rights)
  const investment = estimateInvestment(analysis.property, analysis.rights, dividend)

  return c.json({
    success: true,
    data: { dividend, investment },
  })
})

// ------------------------------------------------------------------
// API: 위험도 평가 (분석 결과 중 risk 부분만 반환)
// GET /api/properties/:propertyId/risk-assessment
// ------------------------------------------------------------------
app.get('/api/properties/:propertyId/risk-assessment', async (c) => {
  const propertyId = c.req.param('propertyId')
  const analysis = await loadAndAnalyze(c.env.DB, propertyId)

  if (!analysis) {
    return c.json(
      { success: false, error: 'PROPERTY_NOT_FOUND', message: '해당 물건을 찾을 수 없습니다.' },
      404
    )
  }

  return c.json({ success: true, data: analysis.risk })
})

// ------------------------------------------------------------------
// API: 챗봇 Q&A
// POST /api/chatbot/ask
// ------------------------------------------------------------------
app.post('/api/chatbot/ask', async (c) => {
  const db = c.env.DB
  const body = await c.req.json<{
    propertyId?: string
    question: string
    history?: ChatTurn[]
  }>()

  if (!body.question) {
    return c.json(
      {
        success: false,
        error: 'INVALID_REQUEST',
        message: '필수 파라미터가 누락되었습니다.',
        details: ['question is required'],
      },
      400
    )
  }

  let analysis: PropertyAnalysis | null = null
  if (body.propertyId) {
    analysis = await loadAndAnalyze(db, body.propertyId)
  }

  let answer: string
  let followups: string[]
  let engine: 'llm' | 'rule' = 'rule'

  try {
    const result = await answerQuestionWithLLM(
      body.question,
      analysis,
      Array.isArray(body.history) ? body.history : [],
      { OPENAI_API_KEY: c.env.OPENAI_API_KEY, OPENAI_BASE_URL: c.env.OPENAI_BASE_URL }
    )
    answer = result.answer
    followups = result.followups.length > 0 ? result.followups : answerQuestion(body.question, analysis).followups
    engine = 'llm'
  } catch (e) {
    // LLM 호출 실패(키 미설정/네트워크 오류/타임아웃/파싱 실패) 시 규칙 기반 엔진으로 폴백
    console.error('LLM chatbot failed, falling back to rule engine:', e)
    const fallback = answerQuestion(body.question, analysis)
    answer = fallback.answer
    followups = fallback.followups
    engine = 'rule'
  }

  // 대화 로그 저장 (실패해도 무시)
  try {
    await db
      .prepare('INSERT INTO chat_logs (property_id, question, answer) VALUES (?, ?, ?)')
      .bind(body.propertyId || null, body.question, answer)
      .run()
  } catch (e) {
    // ignore logging errors
  }

  return c.json({
    success: true,
    data: {
      answer,
      riskLevel: analysis?.risk.risk_label,
      followupQuestions: followups,
      engine,
    },
  })
})

// ------------------------------------------------------------------
// 헬퍼: case_studies row(DB의 0/1) → API 응답용 boolean 변환
// ------------------------------------------------------------------
function normalizeCaseStudy(row: any): CaseStudy {
  return {
    ...row,
    is_example: !!row.is_example,
    verified: !!row.verified,
  }
}

// ------------------------------------------------------------------
// API: 사례학습 목록 조회 (신호등/난이도/유형/출처로 필터링 가능)
// GET /api/case-studies?risk=danger&difficulty=초급&buildingType=아파트&source=example|user
// ------------------------------------------------------------------
app.get('/api/case-studies', async (c) => {
  const db = c.env.DB
  const risk = c.req.query('risk')?.trim()
  const difficulty = c.req.query('difficulty')?.trim()
  const buildingType = c.req.query('buildingType')?.trim()
  const source = c.req.query('source')?.trim() // 'example' | 'user'

  const conditions: string[] = []
  const params: unknown[] = []

  if (risk) {
    conditions.push('risk_level = ?')
    params.push(risk)
  }
  if (difficulty) {
    conditions.push('difficulty = ?')
    params.push(difficulty)
  }
  if (buildingType) {
    conditions.push('building_type = ?')
    params.push(buildingType)
  }
  if (source === 'example') {
    conditions.push('is_example = 1')
  } else if (source === 'user') {
    conditions.push('is_example = 0')
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  const stmt = db
    .prepare(
      `SELECT id, case_id, title, case_number, region, building_type, area,
              appraisal_price, winning_bid_price, bid_ratio, risk_level,
              difficulty, is_example, submitted_by, verified, created_at
       FROM case_studies ${where}
       ORDER BY created_at DESC LIMIT 50`
    )
    .bind(...params)

  const { results } = await stmt.all()

  return c.json({
    success: true,
    data: (results || []).map(normalizeCaseStudy),
    total: results?.length ?? 0,
  })
})

// ------------------------------------------------------------------
// API: 사례학습 상세 조회
// GET /api/case-studies/:caseId
// ------------------------------------------------------------------
app.get('/api/case-studies/:caseId', async (c) => {
  const caseId = c.req.param('caseId')
  const db = c.env.DB

  const row = await db.prepare('SELECT * FROM case_studies WHERE case_id = ?').bind(caseId).first()

  if (!row) {
    return c.json(
      { success: false, error: 'CASE_STUDY_NOT_FOUND', message: '해당 사례를 찾을 수 없습니다.' },
      404
    )
  }

  return c.json({ success: true, data: normalizeCaseStudy(row) })
})

// ------------------------------------------------------------------
// API: 사례학습 등록 (비로그인, 사용자가 직접 검증한 실제 사례 등록용)
// POST /api/case-studies
// ------------------------------------------------------------------
app.post('/api/case-studies', async (c) => {
  const db = c.env.DB
  const body = await c.req.json<{
    title: string
    caseNumber?: string
    region: string
    buildingType: string
    area?: string
    appraisalPrice: number
    winningBidPrice: number
    riskLevel: string
    rightsSummary: string
    dividendSummary?: string
    difficulty?: string
    lessonsLearned: string
    evictionStory?: string
    pitfalls?: string
    submittedBy?: string
  }>()

  const requiredFields: Array<[unknown, string]> = [
    [body.title, 'title'],
    [body.region, 'region'],
    [body.buildingType, 'buildingType'],
    [body.appraisalPrice, 'appraisalPrice'],
    [body.winningBidPrice, 'winningBidPrice'],
    [body.riskLevel, 'riskLevel'],
    [body.rightsSummary, 'rightsSummary'],
    [body.lessonsLearned, 'lessonsLearned'],
  ]
  const missing = requiredFields.filter(([v]) => v === undefined || v === null || v === '').map(([, k]) => k)
  if (missing.length > 0) {
    return c.json(
      {
        success: false,
        error: 'INVALID_REQUEST',
        message: '필수 파라미터가 누락되었습니다.',
        details: missing,
      },
      400
    )
  }

  if (!['safe', 'caution', 'danger'].includes(body.riskLevel)) {
    return c.json(
      {
        success: false,
        error: 'INVALID_REQUEST',
        message: 'riskLevel은 safe/caution/danger 중 하나여야 합니다.',
      },
      400
    )
  }

  const caseId = `case_user_${Date.now()}_${Math.floor(Math.random() * 100000)}`
  const bidRatio =
    body.appraisalPrice > 0 ? Number((body.winningBidPrice / body.appraisalPrice).toFixed(4)) : null

  await db
    .prepare(
      `INSERT INTO case_studies
        (case_id, title, case_number, region, building_type, area,
         appraisal_price, winning_bid_price, bid_ratio,
         risk_level, rights_summary, dividend_summary,
         difficulty, lessons_learned, eviction_story, pitfalls,
         is_example, submitted_by, verified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0)`
    )
    .bind(
      caseId,
      body.title,
      body.caseNumber || null,
      body.region,
      body.buildingType,
      body.area || null,
      body.appraisalPrice,
      body.winningBidPrice,
      bidRatio,
      body.riskLevel,
      body.rightsSummary,
      body.dividendSummary || null,
      body.difficulty || '초급',
      body.lessonsLearned,
      body.evictionStory || null,
      body.pitfalls || null,
      body.submittedBy || '익명'
    )
    .run()

  return c.json({ success: true, data: { caseId } }, 201)
})

// ------------------------------------------------------------------
// Frontend
// ------------------------------------------------------------------
app.get('/', (c) => {
  return c.render(<div id="app"></div>, { title: '부린이 경매 부트캠프' })
})

export default app
