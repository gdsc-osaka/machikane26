-- Observation is the horizontal angle (yaw) only; the reacting colour is handled by the AR device
-- (protocol observation.schema.json). The small puzzle's answer is a Server-only setting.
ALTER TABLE observations ADD COLUMN yaw INTEGER CHECK (yaw IS NULL OR yaw BETWEEN 0 AND 360);
ALTER TABLE observations DROP COLUMN color;
ALTER TABLE observations DROP COLUMN pattern;
ALTER TABLE team_puzzle_configs ADD COLUMN correct_observation_yaw INTEGER
    CHECK (correct_observation_yaw IS NULL OR correct_observation_yaw BETWEEN 0 AND 360);
