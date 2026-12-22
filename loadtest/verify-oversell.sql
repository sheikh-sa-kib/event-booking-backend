-- Verifies the anti-oversell database invariant across all seats.
-- Returns 0 if zero seats have duplicate live holds, or the count of excess holds if oversold.

SELECT 
  COALESCE(SUM(live_holds - 1), 0)::int AS oversell_count
FROM (
  SELECT seat_id, COUNT(*) AS live_holds
  FROM holds
  WHERE status IN ('active', 'converting')
  GROUP BY seat_id
  HAVING COUNT(*) > 1
) sub;
