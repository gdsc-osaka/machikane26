-- 0001-0005 are used by the participant, session-preparation and coordinate PRs.
-- One Server-only answer set is shared by every session and team.
CREATE TABLE game_puzzle_configs (
    id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
    correct_observation_yaw INTEGER NOT NULL CHECK (correct_observation_yaw BETWEEN 0 AND 360),
    correct_wavelength INTEGER NOT NULL CHECK (correct_wavelength IN (450, 420, 590, 640)),
    correct_sensitivity TEXT NOT NULL CHECK (correct_sensitivity IN ('Low', 'Mid', 'High', 'Max')),
    correct_ra INTEGER NOT NULL CHECK (correct_ra BETWEEN 0 AND 359),
    correct_dec INTEGER NOT NULL CHECK (correct_dec BETWEEN -90 AND 90)
) STRICT;

-- Seed id=1 explicitly after the production RA/DEC have been confirmed (signed degrees).
-- Do not infer a shared answer or convert units from legacy team_puzzle_configs rows.
-- Keep the legacy table/data until the session API and all readers have switched;
-- remove it in a separate migration after the dependent PRs have been integrated.
