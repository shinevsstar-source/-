-- 부린이 경매 부트캠프 샘플 데이터
-- 4개의 학습용 물건: 🟢 안전 1개, 🟡 주의 1개, 🔴 위험 2개 (가압류형/인수형)

DELETE FROM rights;
DELETE FROM properties;

-- ============================================
-- 물건 1: 🟢 안전 - 저당권만 존재, 인수 권리 없음
-- ============================================
INSERT INTO properties (property_id, address, building_type, area, appraisal_price, appraisal_ratio, expected_auction_price, court, auction_datetime) VALUES
('2024타경100001', '서울시 노원구 상계로 45, 203동 1201호', '아파트', '84.9㎡', 500000000, 0.70, 350000000, '서울북부지방법원', '2026-09-20T10:00:00');

INSERT INTO rights (right_id, property_id, right_type, priority, creditor, amount, registration_date, notes) VALUES
('right_1001', '2024타경100001', '저당권', 1, '국민은행', 200000000, '2019-03-12', '주택담보대출 근저당');

-- ============================================
-- 물건 2: 🟡 주의 - 저당권 + 전세권 + 임차권 (배당 부족, 명도 갈등 우려)
-- ============================================
INSERT INTO properties (property_id, address, building_type, area, appraisal_price, appraisal_ratio, expected_auction_price, court, auction_datetime) VALUES
('2024타경100002', '서울시 강남구 강남대로 123, 101동 505호', '아파트', '59.5㎡', 500000000, 0.60, 300000000, '서울중앙지방법원', '2026-10-05T10:00:00');

INSERT INTO rights (right_id, property_id, right_type, priority, creditor, amount, registration_date, notes) VALUES
('right_2001', '2024타경100002', '저당권', 1, '국민은행', 300000000, '2020-05-10', '근저당 한도액'),
('right_2002', '2024타경100002', '전세권', 2, '전세인 A', 120000000, '2021-03-15', '주거용 전세권 설정'),
('right_2003', '2024타경100002', '임차권', 3, '월세인 B', 6000000, '2023-08-01', '임차권등기명령 완료');

-- ============================================
-- 물건 3: 🔴 위험 - 저당권 + 가압류 (권리관계 복잡, 소송 리스크)
-- ============================================
INSERT INTO properties (property_id, address, building_type, area, appraisal_price, appraisal_ratio, expected_auction_price, court, auction_datetime) VALUES
('2024타경100003', '서울시 영등포구 여의도로 456, 302호', '빌라', '45.2㎡', 200000000, 0.65, 130000000, '서울남부지방법원', '2026-09-28T14:00:00');

INSERT INTO rights (right_id, property_id, right_type, priority, creditor, amount, registration_date, notes) VALUES
('right_3001', '2024타경100003', '저당권', 1, '농협', 100000000, '2019-02-01', '근저당권 설정'),
('right_3002', '2024타경100003', '가압류', 2, '서울중앙지방법원', 50000000, '2022-11-20', '채권자 소송 진행 중');

-- ============================================
-- 물건 4: 🔴 위험 - 선순위 전세권 인수 필요 + 가압류 (초보자 최고 위험 사례)
-- ============================================
INSERT INTO properties (property_id, address, building_type, area, appraisal_price, appraisal_ratio, expected_auction_price, court, auction_datetime) VALUES
('2024타경100004', '서울시 마포구 홍대입구로 78, 1층 101호', '상가', '32.0㎡', 300000000, 0.55, 165000000, '서울서부지방법원', '2026-10-15T10:30:00');

INSERT INTO rights (right_id, property_id, right_type, priority, creditor, amount, registration_date, notes) VALUES
('right_4001', '2024타경100004', '전세권', 1, '전세인 C', 80000000, '2018-01-10', '선순위 전세권 (말소기준권리보다 앞섬 → 낙찰자 인수)'),
('right_4002', '2024타경100004', '저당권', 2, '신한은행', 200000000, '2021-06-01', '상가 담보대출'),
('right_4003', '2024타경100004', '가압류', 3, '서울서부지방법원', 30000000, '2023-01-05', '거래처 채권 가압류');
