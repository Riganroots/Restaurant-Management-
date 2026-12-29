CREATE TABLE IF NOT EXISTS branch_state (
  branch TEXT PRIMARY KEY NOT NULL CHECK (branch IN ('Baniyatar','Samakhusi')),
  version INTEGER NOT NULL CHECK (version > 0),
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
