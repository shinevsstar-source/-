-- 부린이 경매 부트캠프 초기 스키마

-- 물건 정보
CREATE TABLE IF NOT EXISTS properties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id TEXT UNIQUE NOT NULL,       -- 예: 2024타경123456
  address TEXT NOT NULL,
  building_type TEXT,                     -- 아파트/빌라/상가/토지 등
  area TEXT,                              -- 면적 (예: 59.5㎡)
  appraisal_price INTEGER NOT NULL,       -- 감정가
  appraisal_ratio REAL DEFAULT 0.6,       -- 낙찰가율 (0~1)
  expected_auction_price INTEGER,         -- 예상 낙찰가
  court TEXT,                             -- 관할 법원
  auction_datetime TEXT,                  -- 경매 예정 일시
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 권리 정보 (등기부등본 을구 기반)
CREATE TABLE IF NOT EXISTS rights (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  right_id TEXT UNIQUE NOT NULL,
  property_id TEXT NOT NULL,
  right_type TEXT NOT NULL,               -- 저당권/전세권/임차권/가압류/가처분/기타
  priority INTEGER NOT NULL,              -- 우선순위 (등기 순서, 1이 가장 앞섬)
  creditor TEXT,                          -- 채권자/권리자
  amount INTEGER NOT NULL,                -- 채권액/보증금
  registration_date TEXT,                 -- 등기일자
  notes TEXT,
  is_malso_kijun INTEGER DEFAULT 0,       -- 말소기준권리 여부 (1/0)
  is_absorbed INTEGER DEFAULT 1,          -- 낙찰로 소멸(1)/인수(0)
  FOREIGN KEY (property_id) REFERENCES properties(property_id)
);

-- 챗봇 대화 로그 (선택적 기록용)
CREATE TABLE IF NOT EXISTS chat_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id TEXT,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_rights_property_id ON rights(property_id);
CREATE INDEX IF NOT EXISTS idx_rights_priority ON rights(property_id, priority);
CREATE INDEX IF NOT EXISTS idx_chat_logs_property_id ON chat_logs(property_id);
