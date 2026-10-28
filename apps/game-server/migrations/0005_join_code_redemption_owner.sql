-- Two requests can redeem the same join code at the same millisecond. The request that wins the
-- redeem is identified by the Access it issues, not by the timestamp, so only that request
-- revokes the team's previous Access and inserts the new one.
ALTER TABLE participant_join_codes ADD COLUMN redeemed_access_id TEXT;
