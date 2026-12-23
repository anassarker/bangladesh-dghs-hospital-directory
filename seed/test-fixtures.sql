-- TEST FIXTURES ONLY — NOT REAL HOSPITALS. For local development/testing.
-- Never apply to production. Names/codes/phones below are invented test data
-- and are explicitly marked TEST.
INSERT INTO hospitals (dghs_facility_id, facility_code, name_en, name_bn, head_name,
  head_designation, head_official_phone, hospital_phone, official_email, division,
  district, upazila, address, category, bed_capacity, is_active, source_url,
  verification_status, last_verified_at, updated_by)
VALUES
('TEST-001', 'TESTCODE001', 'TEST General Hospital Alpha', 'টেস্ট হাসপাতাল আলফা',
 'Test Head One', 'Superintendent', '+8801000000001', '+8802000000001',
 'test-alpha@example.invalid', 'Dhaka', 'Dhaka', 'Test Upazila', '1 Test Road, Dhaka',
 'District/General Hospital', 250, 1, 'https://example.invalid/test-fixture', 'verified', '2026-01-01', 'test-fixture'),
('TEST-002', 'TESTCODE002', 'TEST Upazila Health Complex Beta', NULL,
 NULL, NULL, NULL, NULL, NULL, 'Chattogram', 'Test District', 'Test Upazila Beta',
 NULL, 'Upazila Health Complex', NULL, 1, 'https://example.invalid/test-fixture',
 'unverified', NULL, 'test-fixture'),
('TEST-003', 'TESTCODE003', 'TEST Specialized Hospital Gamma', 'টেস্ট হাসপাতাল গামা',
 'Test Head Three', 'Director', NULL, '+8802000000003', NULL, 'Khulna', 'Khulna',
 NULL, '3 Test Avenue, Khulna', 'Specialized Hospital', 100, 0,
 'https://example.invalid/test-fixture', 'pending_review', NULL, 'test-fixture')
ON CONFLICT(facility_code) DO NOTHING;
