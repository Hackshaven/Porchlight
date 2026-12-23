-- Which AI wrote a draft, such as @cf/google/gemma-4-26b-a4b-it. Null for a person's, and for drafts from before this.
ALTER TABLE board_minutes ADD COLUMN ai_model TEXT;
ALTER TABLE board_packets ADD COLUMN ai_model TEXT;
