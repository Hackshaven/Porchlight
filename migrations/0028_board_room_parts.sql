-- The board room in parts a role can open one by one (docs/accounts.md#roles): meetings with their
-- packets, the manager's reports, money, and contracts with the questions for the manager. Until now
-- the first was in "board" and the others in "money", so each role keeps what it opens today.
UPDATE staff_roles SET rev = rev + 1, access = json_patch(access, json_object(
  'meetings', json_extract(access, '$.board'),
  'reports', coalesce(json_extract(access, '$.money'), 'none'),
  'contracts', coalesce(json_extract(access, '$.money'), 'none')))
WHERE id <> 'admin' AND json_extract(CASE WHEN json_valid(access) THEN access ELSE '{}' END, '$.board') IN ('look', 'change');

-- Money written down without the board room opened nothing, and now it would.
UPDATE staff_roles SET rev = rev + 1, access = json_remove(access, '$.money')
WHERE id <> 'admin' AND json_extract(CASE WHEN json_valid(access) THEN access ELSE '{}' END, '$.money') IS NOT NULL
  AND coalesce(json_extract(access, '$.board'), 'none') NOT IN ('look', 'change');

-- A manager writes the reports and puts the packet together, so the role that comes with the site opens
-- those. It stays as it was where someone has the role already or the board has changed it: opening
-- more to a person is for an administrator to decide.
UPDATE staff_roles SET rev = rev + 1, access = '{"requests":"change","meetings":"change","reports":"change","money":"look"}'
WHERE id = 'manager' AND rev = 1 AND access = '{"requests":"change"}'
  AND NOT EXISTS (SELECT 1 FROM staff_accounts WHERE role = 'manager' AND ended_at IS NULL);
