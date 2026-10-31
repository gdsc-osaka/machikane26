-- Shared production answer set. Keep this in a new migration; 0006 may already be applied.
-- Replace an existing setup/test answer row with the shared production answers.
INSERT INTO game_puzzle_configs (
    id,
    correct_observation_yaw,
    correct_wavelength,
    correct_sensitivity,
    correct_ra,
    correct_dec
)
VALUES (1, 210, 590, 'High', 217, -62)
ON CONFLICT(id) DO UPDATE SET
    correct_observation_yaw = excluded.correct_observation_yaw,
    correct_wavelength = excluded.correct_wavelength,
    correct_sensitivity = excluded.correct_sensitivity,
    correct_ra = excluded.correct_ra,
    correct_dec = excluded.correct_dec;
