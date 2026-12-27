-- The formatting of the board's mail (docs/mail.md): bold, headings, lists, tables and links, written out
-- by the site from what an email had. NULL when it had none, and empty when it had some that isn't here.
ALTER TABLE mail_messages ADD COLUMN html TEXT;
