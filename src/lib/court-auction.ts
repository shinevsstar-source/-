// ------------------------------------------------------------------
// 대법원 법원경매정보(courtauction.go.kr) "베스트 에포트" 자동조회 모듈
//
// courtauction.go.kr 은 공식 오픈API를 제공하지 않으며, 자동화 호출에
// 매우 민감해서(WebSquare SPA + 안티봇) 빠른 연속 조회 시 IP가 약 1시간
// 차단된다. 아래 구현은 커뮤니티가 리버스엔지니어링한 내부 API
// 엔드포인트(court-auction-notice-search npm 패키지, k-skill 프로젝트
// 문서 기준)를 그대로 fetch()로 호출하되,
//
//   - 성공하면 조회된 데이터를 반환하고,
//   - 차단(BLOCKED)/오류가 발생하면 예외를 던지지 않고 명확한 상태값을
//     반환하여 프론트엔드가 즉시 수동입력 폴백으로 자연스럽게 전환할
//     수 있도록 한다.
//
// 절대 자동 재시도를 하지 않는다 (차단 연장 위험, 커뮤니티 문서 권고).
// ------------------------------------------------------------------

import courtCodesData from './data/court-codes.json'

const BASE_URL = 'https://www.courtauction.go.kr'
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const PATHS = {
  courts: '/pgj/pgjComm/selectCortOfcCdLst.on',
  caseDetail: '/pgj/pgj15A/selectAuctnCsSrchRslt.on',
} as const

const WARMUP_PATH = {
  courts: '/pgj/index.on?w2xPath=/pgj/ui/pgj100/PGJ143M01.xml&pgjId=143M01',
  caseDetail: '/pgj/index.on?w2xPath=/pgj/ui/pgj100/PGJ159M00.xml&pgjId=159M00',
} as const

const REFERER_PATH = WARMUP_PATH

export interface CourtCode {
  code: string
  name: string
}

export const COURT_CODES: CourtCode[] = courtCodesData as CourtCode[]

// --------------------------------------------------------------
// 법원명(자유텍스트) → 법원코드 매핑
// reg-court 필드는 자유텍스트이므로, 사용자가 입력한 이름과 가장
// 근접한 법원코드를 정적 테이블에서 찾는다. 완전일치 우선,
// 없으면 부분일치(포함관계)로 재시도.
// --------------------------------------------------------------
// "서울중앙지방법원" → "서울중앙", "서울중앙지법" → "서울중앙" 처럼
// 흔한 접미사를 제거해 핵심 지역명만 비교하기 위한 정규화.
// 접미사가 겹치지 않도록 긴 것부터 검사.
const COURT_SUFFIXES = ['고등법원', '지방법원', '가정법원', '지원', '지법', '법원']
function courtCoreName(name: string): string {
  let value = name.trim()
  for (const suffix of COURT_SUFFIXES) {
    if (value.endsWith(suffix)) {
      value = value.slice(0, -suffix.length)
      break
    }
  }
  return value.trim()
}

export function resolveCourtCode(courtNameInput: string): CourtCode | null {
  const name = (courtNameInput || '').trim()
  if (!name) return null

  const exact = COURT_CODES.find((c) => c.name === name)
  if (exact) return exact

  // 접미사(지방법원/지법/지원 등)를 뗀 핵심 지역명이 일치하면 매칭
  // (예: "서울중앙지법" → "서울중앙지방법원")
  const core = courtCoreName(name)
  if (core) {
    const coreMatch = COURT_CODES.find((c) => courtCoreName(c.name) === core)
    if (coreMatch) return coreMatch
  }

  // 마지막으로 양방향 부분일치 시도
  const partial = COURT_CODES.find((c) => name.includes(c.name) || c.name.includes(name))
  if (partial) return partial

  return null
}

// --------------------------------------------------------------
// 사건번호 정규화: "2024타경100001" 형태로 통일
// "2024-100001", "2024_100001" 등도 허용
// --------------------------------------------------------------
export function normalizeCaseNumber(input: string): string | null {
  const value = (input || '').trim()
  if (!value) return null

  if (/^\d{4}타경\d+$/.test(value)) {
    return value
  }
  const match = value.match(/^(\d{4})\s*[-_\s]?\s*(\d+)$/)
  if (match) {
    return `${match[1]}타경${match[2]}`
  }
  // 이미 다른 사건부호(타기/타정/타공 등)를 포함하는 경우 그대로 사용
  if (/^\d{4}타[가-힣]\d+$/.test(value)) {
    return value
  }
  return value
}

// --------------------------------------------------------------
// 내부 fetch 헬퍼 (세션 쿠키/헤더/warmup 처리)
// --------------------------------------------------------------
interface FetchResult {
  ok: boolean
  status: number
  json: any
  blocked: boolean
  errorMessage?: string
}

async function warmupAndPost(
  endpointKey: keyof typeof PATHS,
  body: unknown,
  timeoutMs = 10000
): Promise<FetchResult> {
  const cookieJar = new Map<string, string>()

  const ingestSetCookie = (headers: Headers) => {
    // Cloudflare Workers 의 fetch Headers 는 getSetCookie()를 지원한다.
    const anyHeaders = headers as any
    const lines: string[] =
      typeof anyHeaders.getSetCookie === 'function'
        ? anyHeaders.getSetCookie() || []
        : (() => {
            const raw = headers.get('set-cookie')
            return raw ? [raw] : []
          })()
    for (const line of lines) {
      const firstSegment = line.split(';')[0]
      const eqIndex = firstSegment.indexOf('=')
      if (eqIndex <= 0) continue
      const name = firstSegment.slice(0, eqIndex).trim()
      const value = firstSegment.slice(eqIndex + 1).trim()
      if (name) cookieJar.set(name, value)
    }
  }

  const cookieHeader = () => Array.from(cookieJar.entries()).map(([k, v]) => `${k}=${v}`).join('; ')

  const commonHeaders = (extra: Record<string, string> = {}) => {
    const headers: Record<string, string> = {
      'User-Agent': USER_AGENT,
      Accept: 'application/json, text/javascript, */*; q=0.01',
      'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.8',
      Origin: BASE_URL,
      Referer: `${BASE_URL}${REFERER_PATH[endpointKey]}`,
      'X-Requested-With': 'XMLHttpRequest',
      ...extra,
    }
    const ck = cookieHeader()
    if (ck) headers['Cookie'] = ck
    return headers
  }

  try {
    // 1) warmup: 진입 화면 GET으로 세션 쿠키 확보
    const warmupController = new AbortController()
    const warmupTimer = setTimeout(() => warmupController.abort(), timeoutMs)
    const warmupRes = await fetch(`${BASE_URL}${WARMUP_PATH[endpointKey]}`, {
      method: 'GET',
      headers: commonHeaders(),
      redirect: 'manual',
      signal: warmupController.signal,
    })
    clearTimeout(warmupTimer)
    ingestSetCookie(warmupRes.headers)

    // 2) 실제 POST 조회
    const postController = new AbortController()
    const postTimer = setTimeout(() => postController.abort(), timeoutMs)
    const res = await fetch(`${BASE_URL}${PATHS[endpointKey]}`, {
      method: 'POST',
      headers: commonHeaders({ 'Content-Type': 'application/json; charset=UTF-8' }),
      body: JSON.stringify(body || {}),
      redirect: 'manual',
      signal: postController.signal,
    })
    clearTimeout(postTimer)

    if (!res.ok) {
      return { ok: false, status: res.status, json: null, blocked: false, errorMessage: `HTTP ${res.status}` }
    }

    const payload = await res.json().catch(() => null)

    if (payload && typeof payload === 'object' && payload.data && payload.data.ipcheck === false) {
      return {
        ok: false,
        status: res.status,
        json: payload,
        blocked: true,
        errorMessage: payload.message || '해당 IP는 보안정책에 의해 일시적으로 차단되었습니다.',
      }
    }

    if (payload && typeof payload === 'object' && payload.errors && payload.errors.errorMessage) {
      return { ok: false, status: res.status, json: payload, blocked: false, errorMessage: String(payload.errors.errorMessage) }
    }

    return { ok: true, status: res.status, json: payload, blocked: false }
  } catch (e: any) {
    return { ok: false, status: 0, json: null, blocked: false, errorMessage: e?.message || 'NETWORK_ERROR' }
  }
}

// --------------------------------------------------------------
// 사건 조회 결과 (프론트엔드/등록폼에 매핑하기 쉬운 정규화된 형태)
// --------------------------------------------------------------
export type CourtLookupStatus = 'success' | 'not_found' | 'blocked' | 'error'

export interface CourtLookupResult {
  status: CourtLookupStatus
  message: string
  data?: {
    caseNumber: string
    courtName: string | null
    caseName: string | null
    caseReceiptDate: string | null // YYYY-MM-DD
    claimAmount: number | null
    progressStatusCode: string | null
    // 물건 상세(주소/면적 등)는 dlt_rletCsDspslObjctLst 에서 확인되는
    // 범위 내에서 채움. 감정가/매각기일 등 세부 항목은 별도 엔드포인트
    // (매각기일별 이력)에서 오므로 schedule 로 함께 제공.
    address: string | null
    schedule: Array<{
      saleDate: string | null
      appraisalPrice: number | null
      minimumSalePrice: number | null
      resultCode: string | null
    }>
  }
}

function formatYmd(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const trimmed = String(value).trim()
  if (!/^\d{8}$/.test(trimmed)) return trimmed || null
  return `${trimmed.slice(0, 4)}-${trimmed.slice(4, 6)}-${trimmed.slice(6, 8)}`
}

function parseAmount(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const stripped = String(value).trim()
  if (!stripped || stripped === '-') return null
  const match = stripped.match(/\d{1,3}(?:,\d{3})+|\d+/)
  if (!match) return null
  const num = Number(match[0].replace(/[, ]/g, ''))
  return Number.isFinite(num) ? num : null
}

// --------------------------------------------------------------
// 공개 API: 사건번호 + 법원명(또는 코드)으로 대법원 사건 정보 조회
// "베스트 에포트": 실패/차단 시 예외를 던지지 않고 status로 결과를 알림
// --------------------------------------------------------------
export async function lookupCourtCase(params: {
  courtNameOrCode: string
  caseNumber: string
}): Promise<CourtLookupResult> {
  const caseNumber = normalizeCaseNumber(params.caseNumber)
  if (!caseNumber) {
    return { status: 'error', message: '사건번호 형식을 확인해주세요. (예: 2024타경100001)' }
  }

  // 이미 코드(B로 시작하는 7자리) 형태로 들어온 경우 그대로 사용
  let courtCode: string | null = null
  const rawCourt = (params.courtNameOrCode || '').trim()
  if (/^B\d{6}$/.test(rawCourt)) {
    courtCode = rawCourt
  } else {
    const resolved = resolveCourtCode(rawCourt)
    courtCode = resolved?.code || null
  }

  if (!courtCode) {
    return {
      status: 'error',
      message: `관할법원 "${rawCourt}"을(를) 대법원 법원코드 목록에서 찾지 못했습니다. 법원명을 정확히 입력하거나 직접 입력해주세요.`,
    }
  }

  const result = await warmupAndPost('caseDetail', {
    dma_srchCsDtlInf: { cortOfcCd: courtCode, csNo: caseNumber },
  })

  if (result.blocked) {
    return {
      status: 'blocked',
      message: '대법원 사이트의 보안정책으로 자동조회가 일시적으로 차단되었습니다. 직접 입력해주세요. (약 1시간 후 재시도 가능)',
    }
  }

  if (!result.ok) {
    return {
      status: 'error',
      message: result.errorMessage || '자동조회 중 오류가 발생했습니다. 직접 입력해주세요.',
    }
  }

  const payload = result.json
  const data = payload?.data
  const basis = data?.dma_csBasInf

  if (!data || !basis) {
    return {
      status: 'not_found',
      message: '해당 사건번호로 조회된 정보가 없습니다. 사건번호와 법원을 다시 확인하거나 직접 입력해주세요.',
    }
  }

  const items = Array.isArray(data.dlt_rletCsDspslObjctLst) ? data.dlt_rletCsDspslObjctLst : []
  const address = items.length > 0 ? String(items[0].userSt || '').trim() || null : null

  // 감정가/최저매각가/매각기일은 dlt_rletCsGdsDtsDxdyInf(기일 이력)가 아니라
  // dlt_dspslGdsDspslObjctLst(매각물건별 회차 정보)에 들어있음 — 실제 라이브
  // 응답으로 검증한 필드 구조 기준. 물건이 여러 개(dspslObjctSeq)라도
  // "일괄매각"이면 dspslGdsSeq가 같고 값도 동일하게 중복되므로
  // dspslGdsSeq 기준으로 중복 제거한다.
  const goodsRows = Array.isArray(data.dlt_dspslGdsDspslObjctLst) ? data.dlt_dspslGdsDspslObjctLst : []
  const seenGdsSeq = new Set<string>()
  const schedule = goodsRows
    .filter((row: any) => {
      const key = String(row.dspslGdsSeq ?? '')
      if (seenGdsSeq.has(key)) return false
      seenGdsSeq.add(key)
      return true
    })
    .map((row: any) => ({
      saleDate: formatYmd(row.dspslDxdyYmd),
      appraisalPrice: parseAmount(row.aeeEvlAmt),
      // 유찰이 진행될수록 최신 최저매각가가 dspslAmt(이번 회차 매각금액/최저가)
      // 쪽에 반영되고, fstPbancLwsDspslPrc는 최초공고 시점 값이므로
      // dspslAmt를 우선 사용하고 없으면 최초공고가로 폴백한다.
      minimumSalePrice: parseAmount(row.dspslAmt) ?? parseAmount(row.fstPbancLwsDspslPrc),
      resultCode: row.auctnGdsStatCd ? String(row.auctnGdsStatCd) : null,
    }))

  return {
    status: 'success',
    message: '대법원 경매정보에서 사건 정보를 조회했습니다. 아래 내용을 확인 후 등록해주세요.',
    data: {
      caseNumber,
      courtName: basis.cortOfcNm ? String(basis.cortOfcNm) : null,
      caseName: basis.csNm ? String(basis.csNm) : null,
      caseReceiptDate: formatYmd(basis.csRcptYmd),
      claimAmount: parseAmount(basis.clmAmt),
      progressStatusCode: basis.csProgStatCd ? String(basis.csProgStatCd) : null,
      address,
      schedule,
    },
  }
}
