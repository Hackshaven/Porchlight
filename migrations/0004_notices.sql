-- Emails about requests: one row per email the site tried to send, so staff can see on the
-- desk whether the requester was told, and so the site can cap how many it sends an hour.
-- No addresses and no message text are kept here.
CREATE TABLE email_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  request_id TEXT REFERENCES requests(id),
  kind TEXT NOT NULL CHECK (kind IN ('staff-new', 'staff-message', 'receipt', 'update')),
  ok INTEGER NOT NULL,
  -- A short reason when it wasn't sent, such as E_RECIPIENT_PLAN_RESTRICTED or hourly-limit.
  error TEXT
);
CREATE INDEX email_log_by_time ON email_log(at);
CREATE INDEX email_log_by_request ON email_log(request_id, at);
