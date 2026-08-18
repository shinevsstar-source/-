// ------------------------------------------------------------------
// 등기사항전부증명서(등기부등본) PDF "베스트 에포트" 자동 파싱 모듈
//
// 등기소/열람 방식마다 PDF 레이아웃이 조금씩 다르고 공식 오픈API도
// 없으므로, 텍스트를 추출한 뒤 정규식 기반으로 을구(소유권 이외의
// 권리)의 저당권/전세권/임차권/가압류/가처분 항목을 최대한 인식한다.
//
//   - 파싱에 성공한 항목은 "미리보기(사용자 확인/수정 가능)" 형태로
//     프론트엔드에 전달하고, 사용자가 등록 폼에 반영하기 전 검토한다.
//   - 인식하지 못한 항목/애매한 값은 조용히 스킵하거나 보수적인 값으로
//     채우고, 절대 추측한 숫자를 단정적으로 확정하지 않는다.
//   - PDF 파싱 자체가 실패해도(암호화/스캔이미지/형식불일치) 예외를
//     던지지 않고 명확한 상태값을 반환해 프론트가 기존 수동입력으로
//     자연스럽게 전환할 수 있게 한다.
// ------------------------------------------------------------------

import { extractText, getDocumentProxy } from 'unpdf'
import type { RightType } from './types'

export type RegistryParseStatus = 'success' | 'partial' | 'not_found' | 'error'

export interface ParsedRight {
  rightType: RightType
  priority: number
  creditor: string
  amount: number
  registrationDate: string | null
  notes?: string
  // 파싱에 사용된 원문 등기목적(디버깅/사용자 확인용)
  rawPurpose: string
}

export interface RegistryParseResult {
  status: RegistryParseStatus
  message: string
  address: string | null
  rights: ParsedRight[]
  warnings: string[]
}

// --------------------------------------------------------------
// 등기목적 문자열 → 우리 시스템의 권리유형(RightType) 매핑
// --------------------------------------------------------------
function classifyRightType(purpose: string): RightType | null {
  const p = purpose.replace(/\s/g, '')
  if (p.includes('말소')) return null // 설정이 아니라 말소 등기 자체는 대상 아님
  if (p.includes('근저당권설정') || p.includes('저당권설정')) return '저당권'
  if (p.includes('전세권설정')) return '전세권'
  if (p.includes('임차권설정')) return '임차권'
  if (p.includes('가압류')) return '가압류'
  if (p.includes('가처분')) return '가처분'
  return null
}

// 채권자/권리자 이름을 뽑기 위한 라벨(등기목적별로 사용하는 명칭이 다름)
const CREDITOR_LABELS = ['근저당권자', '전세권자', '임차인', '채권자', '가압류권자', '채권관리자']

function extractCreditor(block: string): string {
  for (const label of CREDITOR_LABELS) {
    // "근저당권자 주식회사국민은행 110111-0012345" 형태에서 라벨 다음 토큰(주민/법인번호 전까지)만 추출
    const re = new RegExp(`${label}\\s+([^\\n]+?)(?=\\s+\\d{6}[-*]|\\s+\\d{6}-|\\n|$)`)
    const m = block.match(re)
    if (m && m[1]) {
      const name = m[1].trim().replace(/\s{2,}/g, ' ')
      if (name) return name.length > 40 ? name.slice(0, 40) : name
    }
  }
  return ''
}

// "금 120,000,000원" / "채권최고액 금120,000,000원" 등에서 숫자만 추출
const AMOUNT_LABELS = ['채권최고액', '전세금', '청구금액', '보증금']
function extractAmount(block: string): number {
  for (const label of AMOUNT_LABELS) {
    const re = new RegExp(`${label}[^0-9]{0,6}([\\d,]{4,})`)
    const m = block.match(re)
    if (m && m[1]) {
      const n = Number(m[1].replace(/,/g, ''))
      if (Number.isFinite(n) && n > 0) return n
    }
  }
  // 라벨을 못 찾았으면 "금 X,XXX,XXX원" 패턴 중 가장 큰 금액을 폴백으로 사용
  const matches = Array.from(block.matchAll(/금\s*([\d,]{7,})\s*원/g)).map((m) => Number(m[1].replace(/,/g, '')))
  if (matches.length > 0) return Math.max(...matches)
  return 0
}

// "2019년3월5일" → "2019-03-05"
function extractDate(block: string): string | null {
  const m = block.match(/(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일/)
  if (!m) return null
  const [, y, mo, d] = m
  return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`
}

// --------------------------------------------------------------
// 을구 섹션만 잘라내기: "【 을 구 】" ~ 다음 섹션("【" 시작) 또는 문서 끝
// --------------------------------------------------------------
function extractEulguSection(fullText: string): string | null {
  const lines = fullText.split('\n')
  let startIdx = -1
  for (let i = 0; i < lines.length; i++) {
    const compact = lines[i].replace(/\s/g, '')
    if (/^【?을구】?/.test(compact) || compact.includes('을구】') || compact.includes('【을구')) {
      startIdx = i
      break
    }
  }
  if (startIdx === -1) return null

  let endIdx = lines.length
  for (let i = startIdx + 1; i < lines.length; i++) {
    const compact = lines[i].replace(/\s/g, '')
    if (compact.startsWith('【') && !compact.includes('을구')) {
      endIdx = i
      break
    }
    if (/^\[?관할등기소|^수수료|^발행등기소|이하여백/.test(compact)) {
      endIdx = i
      break
    }
  }
  return lines.slice(startIdx + 1, endIdx).join('\n')
}

// 표제부/집합건물 정보 라인에서 주소 후보 추출
function extractAddress(fullText: string): string | null {
  const lines = fullText.split('\n').slice(0, 10)
  for (const line of lines) {
    // "[집합건물] 서울특별시 ..." 혹은 "[건물] 서울특별시 ..." 형태
    const m = line.match(/\[(?:집합건물|건물|토지)\]\s*(.+)/)
    if (m && m[1]) return m[1].trim()
  }
  // 표제부 소재지번 라인: "1 2018년5월10일 서울특별시 강남구 역삼동 123-45 철근콘크리트구조"
  const idx = fullText.indexOf('소재지번')
  if (idx >= 0) {
    const after = fullText.slice(idx, idx + 400)
    const lineMatch = after.split('\n')[1]
    if (lineMatch) {
      const m2 = lineMatch.match(/\d{4}년\d{1,2}월\d{1,2}일\s+(.+?)(?:\s+(?:철근|벽돌|목조|일반|시멘트|경량))/)
      if (m2 && m2[1]) return m2[1].trim()
    }
  }
  return null
}

// --------------------------------------------------------------
// 을구 텍스트를 "순위번호로 시작하는 블록" 단위로 분해
// 예: "1 근저당권설정 2019년3월5일 제3012호 ... \n채무자 ... \n근저당권자 ..."
// --------------------------------------------------------------
function splitIntoBlocks(eulguText: string): Array<{ priority: number; block: string; purpose: string }> {
  const lines = eulguText.split('\n').map((l) => l.trim()).filter(Boolean)
  const blocks: Array<{ priority: number; block: string; purpose: string }> = []

  // 헤더 라인("순위번호 등기목적 접수 등기원인 권리자 및 기타사항")은 스킵
  let current: { priority: number; lines: string[]; purpose: string } | null = null

  const headerLineRe = /^순위번호\s*등기목적/
  const startRe = /^(\d+)(?:\(전\d+\))?\s+(\S+(?:\s+\S+)?)/ // "1 근저당권설정 ..." / "2 전세권설정 ..."

  for (const line of lines) {
    if (headerLineRe.test(line)) continue
    const m = line.match(startRe)
    if (m) {
      // 새 블록 시작 — 단, 순위번호는 반드시 온전한 숫자(뒤에 공백/구두점)여야 오탐 방지
      const priority = parseInt(m[1], 10)
      if (Number.isFinite(priority) && priority > 0 && priority < 100) {
        if (current) blocks.push({ priority: current.priority, block: current.lines.join('\n'), purpose: current.purpose })
        current = { priority, lines: [line], purpose: m[2] }
        continue
      }
    }
    if (current) {
      current.lines.push(line)
    }
  }
  if (current) blocks.push({ priority: current.priority, block: current.lines.join('\n'), purpose: current.purpose })

  return blocks
}

// --------------------------------------------------------------
// 공개 API: PDF 바이너리를 받아 을구 권리 항목을 베스트 에포트로 파싱
// --------------------------------------------------------------
export async function parseRegistryPdf(fileBuffer: ArrayBuffer): Promise<RegistryParseResult> {
  const warnings: string[] = []

  let fullText: string
  try {
    const pdf = await getDocumentProxy(new Uint8Array(fileBuffer))
    const { text } = await extractText(pdf, { mergePages: true })
    fullText = Array.isArray(text) ? text.join('\n') : String(text || '')
  } catch (e: any) {
    return {
      status: 'error',
      message: 'PDF 파일을 읽을 수 없습니다. 파일이 손상되었거나 암호로 보호되어 있을 수 있습니다. 직접 입력해주세요.',
      address: null,
      rights: [],
      warnings: [e?.message || 'PDF_PARSE_ERROR'],
    }
  }

  if (!fullText || fullText.trim().length < 20) {
    return {
      status: 'error',
      message:
        '텍스트를 추출할 수 없는 PDF입니다 (스캔 이미지 형태일 수 있습니다). 등기소에서 "텍스트 포함" 열람/발급본을 이용하거나 직접 입력해주세요.',
      address: null,
      rights: [],
      warnings: [],
    }
  }

  const address = extractAddress(fullText)

  const eulguText = extractEulguSection(fullText)
  if (!eulguText) {
    return {
      status: 'not_found',
      message: '을구(권리관계) 섹션을 찾지 못했습니다. 을구 기록이 없는(권리관계 깨끗한) 물건이거나, 문서 형식이 달라 인식하지 못했을 수 있습니다. 직접 입력해주세요.',
      address,
      rights: [],
      warnings: [],
    }
  }

  const blocks = splitIntoBlocks(eulguText)
  const rights: ParsedRight[] = []
  const malsoedPriorities = new Set<number>()

  // 1차 패스: 말소 등기 항목에서 "N번OO등기말소" 형태로 참조되는 순위번호 수집
  for (const b of blocks) {
    if (b.purpose.includes('말소')) {
      const refs = Array.from(b.block.matchAll(/(\d+)번/g)).map((m) => parseInt(m[1], 10))
      refs.forEach((n) => Number.isFinite(n) && malsoedPriorities.add(n))
      // 자기 자신 순위도 말소 등기이므로 결과에서 제외
      malsoedPriorities.add(b.priority)
    }
  }

  for (const b of blocks) {
    const rightType = classifyRightType(b.purpose)
    if (!rightType) continue // 말소/기타 등기 목적은 스킵
    if (malsoedPriorities.has(b.priority)) continue // 이후 말소된 권리는 제외 (소멸됨)

    const creditor = extractCreditor(b.block)
    const amount = extractAmount(b.block)
    const registrationDate = extractDate(b.block)

    if (amount <= 0) {
      warnings.push(`${b.priority}순위 ${rightType} 항목의 금액을 인식하지 못했습니다. 직접 확인 후 입력해주세요.`)
    }
    if (!creditor) {
      warnings.push(`${b.priority}순위 ${rightType} 항목의 권리자를 인식하지 못했습니다. 직접 확인 후 입력해주세요.`)
    }

    rights.push({
      rightType,
      priority: b.priority,
      creditor: creditor || '',
      amount,
      registrationDate,
      rawPurpose: b.purpose,
    })
  }

  if (rights.length === 0) {
    return {
      status: 'not_found',
      message: '을구에서 저당권/전세권/임차권/가압류/가처분 항목을 찾지 못했습니다. 권리관계가 깨끗한 물건이거나 인식하지 못한 형식일 수 있습니다. 아래에서 직접 입력/확인해주세요.',
      address,
      rights: [],
      warnings,
    }
  }

  return {
    status: warnings.length > 0 ? 'partial' : 'success',
    message:
      warnings.length > 0
        ? `${rights.length}건의 권리를 인식했지만 일부 항목은 확인이 필요합니다. 아래 목록을 검토한 뒤 등록해주세요.`
        : `${rights.length}건의 권리를 자동으로 인식했습니다. 내용을 확인한 뒤 등록해주세요.`,
    address,
    rights,
    warnings,
  }
}
