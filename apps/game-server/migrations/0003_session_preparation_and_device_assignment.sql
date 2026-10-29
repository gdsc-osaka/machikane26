-- Staff prepares a production session in one HTTP request (docs/qr-session-ar-spec.md 5.1).
-- D1 and the GameState DO are not one transaction, so the request records its progress:
-- CREATING = D1 rows written, PREPARED = the DO is initialized too. A resend with the same
-- request_id resumes the same session instead of creating another.
CREATE TABLE session_preparations (
    request_id TEXT PRIMARY KEY NOT NULL,
    request_hash TEXT NOT NULL,
    session_id TEXT UNIQUE NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('CREATING', 'PREPARED')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (session_id) REFERENCES game_sessions(session_id)
);

-- An AR device keeps its fixed team slot across sessions; a session switch changes only the
-- assigned session. assignment_version grows by one per new assignment and the switch that
-- set it is kept, so a resumed switch does not bump the version twice (docs/qr-session-ar-spec.md 4).
ALTER TABLE managed_devices ADD COLUMN team_slot TEXT CHECK (team_slot IS NULL OR team_slot IN ('A', 'B', 'C', 'D'));
ALTER TABLE managed_devices ADD COLUMN assignment_version INTEGER NOT NULL DEFAULT 0 CHECK (assignment_version >= 0);
ALTER TABLE managed_devices ADD COLUMN assignment_switch_id TEXT;
CREATE UNIQUE INDEX idx_managed_devices_active_team_slot ON managed_devices(team_slot)
    WHERE role = 'AR' AND revoked_at IS NULL AND team_slot IS NOT NULL;
