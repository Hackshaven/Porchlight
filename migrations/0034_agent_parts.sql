-- The parts of the board room an administrator has opened to people's own AI agents (docs/agents.md#parts).
-- A part with no row here is closed, which is how every one of them starts.
CREATE TABLE agent_parts (
  part TEXT PRIMARY KEY,              -- 'money', 'reports', 'contracts' or 'forms' (src/agent-parts.ts)
  on_since TEXT NOT NULL,
  on_by TEXT NOT NULL
);
