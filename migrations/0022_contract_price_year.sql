-- The year a contract's price is for, when no document gives its dates: a tree care program for 2025,
-- or the returns for one tax year. It puts older prices in order on the Price history page
-- (docs/board.md#price-history) without making up a start or an end. Empty for a contract with dates.
ALTER TABLE board_contracts ADD COLUMN price_year INTEGER;
