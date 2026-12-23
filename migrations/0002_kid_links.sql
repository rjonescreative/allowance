-- Private per-kid link: /k/<link_code> shows only that kid's total, no sign-in.
-- 32 hex chars = 128 random bits, so links can't be guessed.
ALTER TABLE kids ADD COLUMN link_code TEXT;
UPDATE kids SET link_code = lower(hex(randomblob(16))) WHERE link_code IS NULL;
CREATE UNIQUE INDEX idx_kids_link_code ON kids(link_code);

-- Retire the old "kid mode on this device" sign-ins; kid links replace them.
DELETE FROM devices WHERE role = 'kid';
