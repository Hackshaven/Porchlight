-- What people's own AI agents read in the board room (docs/agents.md): whose agent, the app it said it
-- was, and which record, counted by day. Never what it searched for. Kept for 90 days.
CREATE TABLE agent_reads (
  day TEXT NOT NULL,                  -- YYYY-MM-DD in the community's time zone
  who TEXT NOT NULL,                  -- the email that signed the agent in
  client TEXT NOT NULL,               -- what the agent's app calls itself, or empty. Nothing checks it.
  tool TEXT NOT NULL,
  about TEXT NOT NULL,                -- the project, date, minutes, answer or document, or empty for a list
  times INTEGER NOT NULL DEFAULT 1,
  last_at TEXT NOT NULL,
  PRIMARY KEY (day, who, client, tool, about)
);
