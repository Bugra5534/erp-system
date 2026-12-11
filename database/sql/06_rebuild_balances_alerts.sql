/* =====================================================================
   06_rebuild_balances_alerts.sql
   Run once after loading data in bulk (seed file or CSV import), because
   bulk inserts bypass sp_post_stock_transaction.
   1) item_stock = sum of the ledger for every item (R1)
   2) one open alert for every reorder-controlled item at or below ROP (R3)
   Afterwards every new transaction must go through sp_post_stock_transaction.
   ===================================================================== */

DELETE FROM reorder_alert;
DELETE FROM item_stock;

INSERT INTO item_stock (item_id, balance, last_tx_id)
SELECT i.item_id,
       COALESCE((SELECT SUM(t.qty_signed) FROM v_stock_tx t WHERE t.item_id = i.item_id), 0),
       (SELECT MAX(t.tx_id) FROM stock_transaction t WHERE t.item_id = i.item_id)
FROM item i;

INSERT INTO reorder_alert (item_id, raised_by_tx_id, balance_at_raise, rop_at_raise, suggested_qty)
SELECT s.item_id, st.last_tx_id, s.balance, s.rop, CEILING(s.eoq)
FROM v_stock_status s
JOIN item_stock st ON st.item_id = s.item_id
WHERE s.below_rop = 1;
