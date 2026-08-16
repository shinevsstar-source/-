-- 부린이 경매 부트캠프 - 실전 사례학습(case_studies) 스키마
--
-- 목적: 낙찰 사례를 통해 권리분석/배당/위험도 판단을 "완결된 스토리"로 학습.
-- 데이터 출처는 두 갈래(Option C):
--   1) is_example = 1  → 운영진이 만든 학습용 예시 사례 (실제 낙찰 기록 아님, UI에 명시 라벨 필수)
--   2) is_example = 0  → 사용자가 자신이 직접 검증한 실제 사례를 수동 등록 (본인 책임, 비로그인 자유 등록)
-- ⚠️ 대법원 경매 사이트 자동 수집(크롤링)은 하지 않으며, 모든 데이터는 예시 또는 사용자 수동 입력입니다.

CREATE TABLE IF NOT EXISTS case_studies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id TEXT UNIQUE NOT NULL,             -- 예: case_001 (내부 식별자, 사건번호와 별개)

  -- 기본 정보
  title TEXT NOT NULL,                      -- 사례 제목 (예: "선순위 전세권 함정을 피한 사례")
  case_number TEXT,                         -- 사건번호 (예: 2023타경12345) - 사용자 등록 시 선택 입력
  region TEXT NOT NULL,                     -- 지역 (구/동 단위까지만, 특정 동호수 등 개인식별정보 제외 권장)
  building_type TEXT NOT NULL,              -- 아파트/빌라/오피스텔/상가/토지 등
  area TEXT,                                -- 면적

  -- 금액 정보
  appraisal_price INTEGER NOT NULL,         -- 감정가
  winning_bid_price INTEGER NOT NULL,       -- 실제(또는 예시) 낙찰가
  bid_ratio REAL,                           -- 낙찰가율 (winning_bid_price / appraisal_price)

  -- 권리분석 요약
  risk_level TEXT NOT NULL,                 -- safe/caution/danger (🟢🟡🔴 신호등과 매핑)
  rights_summary TEXT NOT NULL,             -- 권리관계 요약 (텍스트, 말소기준권리/인수여부 등)
  dividend_summary TEXT,                    -- 배당 결과 요약 (텍스트)

  -- 학습 포인트
  difficulty TEXT DEFAULT '초급',            -- 초급/중급/고급
  lessons_learned TEXT NOT NULL,            -- 이 사례에서 배울 점 (핵심 교훈)
  eviction_story TEXT,                      -- 명도 과정 스토리 (선택)
  pitfalls TEXT,                            -- 함정/주의사항 (선택)

  -- 출처/신뢰도 구분
  is_example INTEGER DEFAULT 1,             -- 1=학습용 예시(허구), 0=사용자 등록 실제 사례
  submitted_by TEXT,                        -- 사용자 등록 시 닉네임 (비로그인, 자유입력, 선택)
  verified INTEGER DEFAULT 0,               -- 향후 운영진 검증 플래그 (현재는 항상 0, 표시에만 사용)

  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_case_studies_risk_level ON case_studies(risk_level);
CREATE INDEX IF NOT EXISTS idx_case_studies_is_example ON case_studies(is_example);
CREATE INDEX IF NOT EXISTS idx_case_studies_building_type ON case_studies(building_type);
