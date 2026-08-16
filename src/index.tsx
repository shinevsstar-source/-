import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { serveStatic } from 'hono/cloudflare-workers'
import { renderer } from './renderer'
import { analyzeProperty, simulateDividend, estimateInvestment } from './lib/analysis'
import { answerQuestion } from './lib/chatbot'
import type { Property, Right, PropertyAnalysis } from './lib/types'

type Bindings = {
  DB: D1Database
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
  const body = await c.req.json<{ propertyId?: string; question: string }>()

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

  const { answer, followups } = answerQuestion(body.question, analysis)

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
    },
  })
})

// ------------------------------------------------------------------
// Frontend
// ------------------------------------------------------------------
app.get('/', (c) => {
  return c.render(<div id="app"></div>, { title: '부린이 경매 부트캠프' })
})

export default app
