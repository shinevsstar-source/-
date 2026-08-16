# 🏠 부린이 경매 부트캠프 (Beginner's Auction Analysis Platform)

초보자("부린이")를 위한 **실전 경매 학습 플랫폼**입니다. 실제 경매 물건의 권리분석을 통해 체계적으로 경매 투자를 배우고, 소크라테스식 문답을 통해 스스로 깨닫도록 설계되었습니다.

## 🎯 핵심 가치
- **실제 매물 기반 학습**: 검색한 경매 물건으로 바로 권리분석
- **초보자 중심 설계**: 신호등 방식(🟢🟡🔴)의 직관적인 위험도 평가
- **챗봇 튜터링**: 정답을 바로 주지 않고 데이터를 근거로 스스로 깨닫도록 유도
- **배당 시뮬레이션**: 낙찰가 변경 시 실시간 재계산으로 실투자금 예측

## 🌐 URL
- **개발 미리보기**: https://3000-i1ca6o4esza9iu5sqh5qm-d0b9e1e2.sandbox.novita.ai *(샌드박스 세션 동안만 유효)*
- **GitHub**: 미연동 (필요 시 요청)
- **프로덕션(Cloudflare Pages)**: 미배포 (배포 방식 확인 후 진행 예정)

## ✅ 현재 완료된 기능

### 1. 물건 검색 (좌측 패널)
- 물건번호 또는 주소로 검색 (`GET /api/properties/search?query=`)
- 기본정보(위치, 감정가, 낙찰가율, 관할법원) 카드 리스트 표시

### 2. 권리분석 (좌측 패널 - 권리분석 탭)
- 등기부등본 을구 기반 권리 목록 표시 (저당권/전세권/임차권/가압류/가처분)
- **말소기준권리 자동 판별**: 저당권/가압류/가처분 중 우선순위가 가장 빠른 권리
- **인수/소멸 여부 자동 계산**: 말소기준권리보다 먼저 설정된 전세권·임차권은 "낙찰자 인수"로 표시
- Chart.js 막대그래프로 권리별 금액 시각화 (인수 권리는 빨간색 강조)

### 3. 배당 시뮬레이션 (배당계산 탭)
- 낙찰가 입력 시 실시간 재계산 (`POST /api/properties/:id/simulate-dividend`)
- 순위별 배당표 + Chart.js 청구액 대비 배당액 비교 그래프
- 배당 부족(전액 미배당) 권리자 자동 하이라이트 → 명도 저항 가능성 경고

### 4. 실투자금 계산 (실투자금 탭)
- 낙찰가 + 인수권리금액 + 명도비용(추정) + 등기비용 + 중개수수료 + 리모델링예비비 합산
- 배당 시뮬레이션 결과에 연동되어 낙찰가 변경 시 자동 갱신

### 5. 위험도 평가 (🟢🟡🔴 신호등)
- **하드 오버라이드 규칙**: 선순위 인수 권리 존재 또는 가압류/가처분 존재 시 무조건 🔴 위험
- **점수제 판정**: 저당권 수, 전세권/임차권 존재, 배당 부족 등을 가중합산하여 30점 미만 🟢, 30~60점 🟡, 60점 이상 🔴
- 각 위험 요인(factor)별 상세 설명 제공

### 6. 소크라테스식 챗봇 (우측 패널)
- 규칙 기반(rule-based) 의도 매칭으로 10개 카테고리 질문에 응답:
  위험도 / 말소기준권리 / 인수권리 / 배당순위 / 명도가능성 / 실투자금 / 입찰여부 / 저당권 설명 / 등기부등본 기초 / 감정가·낙찰가율
- 선택한 물건의 실제 분석 데이터를 근거로 답변 생성 (하드코딩된 정답이 아닌 동적 계산 결과 활용)
- 후속 질문(followup) 버튼 제공으로 자연스러운 학습 흐름 유도
- 대화 로그는 D1 `chat_logs` 테이블에 기록

## 📍 API 엔드포인트 요약

| Method | Path | 설명|
|---|---|---|
| GET | `/api/properties/search?query=` | 물건번호/주소로 검색 |
| GET | `/api/properties/:propertyId` | 물건 상세 + 전체 분석(권리/배당/위험도/투자금) |
| POST | `/api/properties/:propertyId/rights` | 권리 정보 추가 |
| POST | `/api/properties/:propertyId/simulate-dividend` | 낙찰가 기준 배당 재계산 (body: `{ auctionPrice }`) |
| GET | `/api/properties/:propertyId/risk-assessment` | 위험도 평가만 조회 |
| POST | `/api/chatbot/ask` | 챗봇 질의응답 (body: `{ propertyId?, question }`) |

## 💾 데이터 아키텍처
- **저장소**: Cloudflare D1 (SQLite 기반)
- **테이블**:
  - `properties`: 물건 기본정보 (감정가, 낙찰가율, 예상낙찰가 등)
  - `rights`: 등기부등본 을구 권리 (권리종류/우선순위/채권자/금액)
  - `chat_logs`: 챗봇 대화 기록
- **비즈니스 로직**: `src/lib/analysis.ts` (권리분석/배당/위험도/투자금 계산), `src/lib/chatbot.ts` (소크라테스식 Q&A)
- 샘플 데이터 4건 (`seed.sql`): 🟢 안전 1건, 🟡 주의 1건(배당부족), 🔴 위험 2건(가압류형/선순위인수형)

## 📖 사용자 가이드
1. 좌측 검색창에 물건번호(예: `2024타경100001`) 또는 주소 키워드를 입력하거나, 하단 물건 목록 카드를 클릭합니다.
2. 물건을 선택하면 우측 챗봇이 자동으로 인사하며, 좌측에 위험도 뱃지와 권리분석 탭이 표시됩니다.
3. **권리분석 / 배당계산 / 실투자금** 3개 탭을 이동하며 세부 내용을 확인합니다. 배당계산 탭에서는 낙찰가를 바꿔가며 재계산해볼 수 있습니다.
4. 우측 챗봇에 자유롭게 질문하거나, 추천 질문 버튼을 클릭해 대화를 이어갑니다.

## 🧩 기술 스택
| 구분 | 기술 |
|------|------|
| **Backend** | Hono (TypeScript) on Cloudflare Workers |
| **Frontend** | Vanilla JS + Tailwind CSS (CDN) |
| **시각화** | Chart.js |
| **데이터** | Cloudflare D1 (SQLite) |
| **배포** | Cloudflare Pages |

> ℹ️ 원 설계안은 Flask/Python 스택이었으나, 본 플랫폼은 Cloudflare Pages 엣지 배포 환경에 맞춰 **Hono + D1** 스택으로 재구현되었습니다. 기능/데이터 모델/계산 로직은 원 설계 명세를 최대한 반영했습니다.

## 🚧 아직 구현되지 않은 기능 (Phase 2/3, 원 설계 기준)
- 대법원 경매정보 실시간 크롤링 자동화
- OCR 기반 등기부등본 자동 파싱
- 유사 물건 추천, 학습 진도 추적 및 뱃지 시스템
- 공매 물건 통합 분석, AI 기반 물건 평가 모델
- 사용자 관심물건 저장(로그인/개인화) 기능 — 현재는 서버 D1에 물건이 고정 등록되어 있으며 사용자별 저장 기능은 미구현

## 🔜 추천 다음 단계
1. 관심 물건 저장 기능 (KV 또는 D1 + 세션/쿠키 기반)
2. 물건 등록 UI (현재는 API만 존재, `POST /api/properties/:id/rights` 프론트 폼 미제공)
3. 챗봇 고도화 — LLM 연동으로 자유 질의응답 확장 (현재는 규칙 기반 키워드 매칭)
4. GitHub 연동 및 Cloudflare Pages 프로덕션 배포

## 🖥️ 로컬 개발
```bash
npm install
npm run build
pm2 start ecosystem.config.cjs
curl http://localhost:3000
```

### D1 데이터베이스 초기화
```bash
npm run build
npx wrangler d1 migrations apply webapp-production --local
npx wrangler d1 execute webapp-production --local --file=./seed.sql
```

## 📄 라이선스
This project is for educational purposes only. 실제 경매 참여 시 반드시 등기부등본 원본 확인 및 전문가(법무사/변호사) 자문을 받으시기 바랍니다.
