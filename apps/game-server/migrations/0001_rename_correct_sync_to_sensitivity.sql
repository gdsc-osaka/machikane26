-- The second Interference answer is "sensitivity" (protocol message-catalog 2.3 / database-design 4.4).
ALTER TABLE team_puzzle_configs RENAME COLUMN correct_sync TO correct_sensitivity;
