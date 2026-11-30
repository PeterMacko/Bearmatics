-- SCRUM-373: a finished 2-player Pexeso game is saved as its own kind of lesson ('duo'), so the
-- server accepts only 1 or 2 points for it. Additive: older app versions keep inserting rows
-- without the column and get 'lesson'.
ALTER TABLE lessons ADD COLUMN kind TEXT NOT NULL DEFAULT 'lesson' CHECK (kind IN ('lesson', 'duo'));

UPDATE app_meta SET value = '8' WHERE key = 'schema_version';
