CREATE TABLE IF NOT EXISTS employees (
 email TEXT PRIMARY KEY NOT NULL,
 name TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('manager','waiter','kitchen','cashier')),
 branch TEXT NOT NULL CHECK(branch IN ('Baniyatar','Samakhusi')),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
