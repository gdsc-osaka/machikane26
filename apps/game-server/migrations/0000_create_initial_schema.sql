PRAGMA foreign_keys = ON;
CREATE TABLE game_sessions (
    session_id TEXT PRIMARY KEY NOT NULL,
    scheduled_starts_at TEXT,
    scheduled_ends_at TEXT,
    after_story_available_until TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE session_teams (
    session_id TEXT NOT NULL,
    team_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (session_id, team_id),
    FOREIGN KEY (session_id) REFERENCES game_sessions(session_id),
    CHECK (team_id IN ('A', 'B', 'C', 'D'))
);
CREATE TABLE observation_point_configs (
    point_id TEXT PRIMARY KEY NOT NULL,
    material_color TEXT NOT NULL,
    correct_filter TEXT NOT NULL,
    pattern TEXT NOT NULL
);
CREATE TABLE team_puzzle_configs (
    session_id TEXT NOT NULL,
    team_id TEXT NOT NULL,
    correct_wavelength TEXT NOT NULL,
    correct_sync TEXT NOT NULL,
    correct_ra INTEGER NOT NULL,
    correct_dec INTEGER NOT NULL,
    PRIMARY KEY (session_id, team_id),
    FOREIGN KEY (session_id, team_id) REFERENCES session_teams(session_id, team_id),
    CHECK (
        correct_ra BETWEEN 0 AND 23
    ),
    CHECK (
        correct_dec BETWEEN 0 AND 90
    )
);
CREATE TABLE observations (
    observation_id TEXT PRIMARY KEY NOT NULL,
    request_id TEXT NOT NULL,
    session_id TEXT NOT NULL,
    team_id TEXT NOT NULL,
    point_id TEXT NOT NULL,
    yaw INTEGER NOT NULL CHECK (yaw BETWEEN 0 AND 360),
    color TEXT,
    pattern TEXT,
    submitted_at TEXT NOT NULL,
    UNIQUE (session_id, request_id),
    FOREIGN KEY (session_id, team_id) REFERENCES session_teams(session_id, team_id),
    FOREIGN KEY (point_id) REFERENCES observation_point_configs(point_id)
);
CREATE INDEX idx_observations_latest ON observations(session_id, team_id, point_id, submitted_at DESC);
CREATE TABLE game_events (
    event_id TEXT PRIMARY KEY NOT NULL,
    session_id TEXT NOT NULL,
    team_id TEXT,
    kind TEXT NOT NULL,
    type TEXT NOT NULL,
    request_id TEXT,
    state_version INTEGER,
    outcome TEXT,
    error_code TEXT,
    payload TEXT,
    occurred_at TEXT NOT NULL,
    FOREIGN KEY (session_id) REFERENCES game_sessions(session_id),
    CHECK (kind IN ('REQUEST', 'EVENT')),
    CHECK (
        outcome IS NULL
        OR outcome IN ('APPLIED', 'REJECTED', 'INCORRECT', 'NOOP')
    ),
    CHECK (
        payload IS NULL
        OR json_valid(payload)
    )
);
CREATE INDEX idx_game_events_session_time ON game_events(session_id, occurred_at);
CREATE INDEX idx_game_events_team_time ON game_events(session_id, team_id, occurred_at);
CREATE INDEX idx_game_events_request ON game_events(request_id);
CREATE TABLE participant_join_codes (
    join_code_hash TEXT PRIMARY KEY NOT NULL,
    session_id TEXT NOT NULL,
    team_id TEXT NOT NULL,
    issued_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    redeemed_at TEXT,
    revoked_at TEXT,
    FOREIGN KEY (session_id, team_id) REFERENCES session_teams(session_id, team_id)
);
CREATE TABLE participant_accesses (
    participant_access_id TEXT PRIMARY KEY NOT NULL,
    access_token_hash TEXT UNIQUE NOT NULL,
    session_id TEXT NOT NULL,
    team_id TEXT NOT NULL,
    issued_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    FOREIGN KEY (session_id, team_id) REFERENCES session_teams(session_id, team_id)
);
CREATE UNIQUE INDEX idx_participant_accesses_active ON participant_accesses(session_id, team_id)
WHERE revoked_at IS NULL;
CREATE TABLE managed_devices (
    client_id TEXT PRIMARY KEY NOT NULL,
    role TEXT NOT NULL,
    credential_hash TEXT UNIQUE NOT NULL,
    assigned_session_id TEXT,
    assigned_team_id TEXT,
    issued_at TEXT NOT NULL,
    revoked_at TEXT,
    CHECK (
        (
            role = 'HARDWARE'
            AND assigned_session_id IS NULL
            AND assigned_team_id IS NULL
        )
        OR (
            role = 'AR'
            AND (
                (
                    assigned_session_id IS NULL
                    AND assigned_team_id IS NULL
                )
                OR (
                    assigned_session_id IS NOT NULL
                    AND assigned_team_id IS NOT NULL
                )
            )
        )
    ),
    FOREIGN KEY (assigned_session_id, assigned_team_id) REFERENCES session_teams(session_id, team_id)
);
CREATE TABLE staff_sessions (
    staff_session_id TEXT PRIMARY KEY NOT NULL,
    session_token_hash TEXT UNIQUE NOT NULL,
    issued_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT
);