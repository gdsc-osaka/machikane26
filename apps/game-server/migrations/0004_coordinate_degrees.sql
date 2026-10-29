-- Preserve legacy session answers without guessing a unit/sign conversion.  New sessions are
-- stored in signed degrees. Existing sessions are blocked from coordinate validation until
-- an operator explicitly configures their answers in the new format.
CREATE TABLE team_puzzle_configs_degrees (
    session_id TEXT NOT NULL,
    team_id TEXT NOT NULL,
    correct_wavelength TEXT NOT NULL,
    correct_sensitivity TEXT NOT NULL,
    correct_ra INTEGER NOT NULL CHECK (correct_ra BETWEEN 0 AND 359),
    correct_dec INTEGER NOT NULL CHECK (correct_dec BETWEEN -90 AND 90),
    correct_observation_yaw INTEGER CHECK (correct_observation_yaw IS NULL OR correct_observation_yaw BETWEEN 0 AND 360),
    coordinate_format TEXT NOT NULL DEFAULT 'degrees' CHECK (coordinate_format IN ('legacy', 'degrees')),
    PRIMARY KEY (session_id, team_id),
    FOREIGN KEY (session_id, team_id) REFERENCES session_teams(session_id, team_id)
);
INSERT INTO team_puzzle_configs_degrees
    (session_id, team_id, correct_wavelength, correct_sensitivity, correct_ra, correct_dec, correct_observation_yaw, coordinate_format)
SELECT session_id, team_id, correct_wavelength, correct_sensitivity, correct_ra, correct_dec, correct_observation_yaw, 'legacy'
FROM team_puzzle_configs;
DROP TABLE team_puzzle_configs;
ALTER TABLE team_puzzle_configs_degrees RENAME TO team_puzzle_configs;
