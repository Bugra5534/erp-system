/* =====================================================================
   03_views.sql  -  IE calculations as database views
   Single point of calculation (A2 §8.2): the back-end reads these views,
   the front-end only displays the numbers. Every formula follows the
   A1 §3.1 KPI definition sheet and A2 requirements R1-R5, R15, R18.

   Conventions
   - Ratios are returned as fractions (0.8437 = 84.37 %); *_pct columns are %.
   - A value that cannot be computed from the data is NULL and its
     *_status column says NOT_COMPUTABLE (R18). Never show 0 instead.
   - Multi-week periods: use the functions in 04_functions_procedures.sql,
     which add numerators and denominators first and divide once.
   ===================================================================== */
GO

/* ---------- Base: ledger with sign, consumption and week ---------- */
CREATE OR ALTER VIEW v_stock_tx AS
SELECT
    t.tx_id, t.item_id, i.item_code, i.item_type, t.tx_kind, t.quantity, t.tx_date,
    cd.week_id, cd.day_index, t.order_id, t.reversal_of_tx_id,
    k.direction * t.quantity                                   AS qty_signed,
    /* consumption = issues + deliveries; a reversal of a consumption tx subtracts it */
    CASE WHEN k.is_consumption = 1 THEN t.quantity
         WHEN ok.is_consumption = 1 THEN -t.quantity
         ELSE 0 END                                            AS consumption_qty,
    i.unit_cost
FROM stock_transaction t
JOIN stock_tx_kind k      ON k.tx_kind = t.tx_kind
JOIN item i               ON i.item_id = t.item_id
LEFT JOIN calendar_day cd ON cd.day_date = t.tx_date
LEFT JOIN stock_transaction o ON o.tx_id = t.reversal_of_tx_id
LEFT JOIN stock_tx_kind ok    ON ok.tx_kind = o.tx_kind;
GO

/* ---------- R1: balance = opening + receipts - issues (from the ledger) ---------- */
CREATE OR ALTER VIEW v_item_balance AS
SELECT
    i.item_id, i.item_code, i.item_name, i.item_type, i.unit,
    COALESCE(l.ledger_balance, 0)                              AS ledger_balance,
    s.balance                                                  AS stored_balance,
    CASE WHEN s.balance IS NULL OR s.balance <> COALESCE(l.ledger_balance, 0)
         THEN 1 ELSE 0 END                                     AS mismatch_flag   -- must be 0 for every item (R1, R16)
FROM item i
LEFT JOIN (SELECT item_id, SUM(qty_signed) AS ledger_balance
           FROM v_stock_tx GROUP BY item_id) l ON l.item_id = i.item_id
LEFT JOIN item_stock s ON s.item_id = i.item_id;
GO

/* ---------- ROP inputs: daily demand in the history window ----------
   Window = the last demand_window_days calendar days up to today
   (or up to the last calendar day if the calendar ends before today).
   Days without consumption count as zero demand.                      */
CREATE OR ALTER VIEW v_demand_daily AS
WITH anchor AS (
    SELECT MAX(day_index) AS anchor_index
    FROM calendar_day
    WHERE day_date <= CAST(GETDATE() AS DATE)
),
win AS (
    SELECT cd.day_date, cd.day_index
    FROM calendar_day cd
    CROSS JOIN anchor a
    WHERE cd.day_index <= a.anchor_index
      AND cd.day_index >  a.anchor_index - (SELECT CAST(param_value AS INT) FROM app_parameter WHERE param_key = 'demand_window_days')
)
SELECT i.item_id, w.day_date, w.day_index,
       COALESCE(SUM(t.consumption_qty), 0) AS demand_qty
FROM item i
CROSS JOIN win w
LEFT JOIN v_stock_tx t ON t.item_id = i.item_id AND t.tx_date = w.day_date
GROUP BY i.item_id, w.day_date, w.day_index;
GO

/* ---------- R2 ROP and R15 EOQ ----------
   ROP = d_bar * L + z * sigma_d * sqrt(L)
   EOQ = sqrt(2 * D * S / H), D = d_bar * days_per_year, H = unit_cost * holding_cost_rate
   sigma_d is the sample standard deviation (n - 1).                    */
CREATE OR ALTER VIEW v_item_rop AS
WITH st AS (
    SELECT item_id,
           COUNT(*)                                   AS n_days,
           CAST(SUM(demand_qty) AS FLOAT)             AS sum_d,
           CAST(SUM(demand_qty * demand_qty) AS FLOAT) AS sum_d2
    FROM v_demand_daily
    GROUP BY item_id
),
calc AS (
    SELECT i.item_id, i.item_code, i.item_name, i.item_type,
           st.n_days,
           st.sum_d / NULLIF(st.n_days, 0)                                        AS d_bar,
           CASE WHEN st.n_days >= 2 THEN
                SQRT(CASE WHEN (st.sum_d2 - st.sum_d * st.sum_d / st.n_days) < 0 THEN 0
                          ELSE (st.sum_d2 - st.sum_d * st.sum_d / st.n_days) END / (st.n_days - 1))
           END                                                                    AS sigma_d,
           CAST(i.lead_time_days AS FLOAT)                                        AS lead_time_days,
           CAST(z.z_value AS FLOAT)                                               AS z_value,
           CAST(i.order_cost AS FLOAT)                                            AS order_cost,
           CAST(i.unit_cost AS FLOAT) * CAST(i.holding_cost_rate AS FLOAT)        AS holding_cost_per_unit_year,
           (SELECT CAST(param_value AS FLOAT) FROM app_parameter WHERE param_key = 'days_per_year') AS days_per_year
    FROM item i
    JOIN service_level_z z ON z.service_level = i.service_level
    LEFT JOIN st ON st.item_id = i.item_id
)
SELECT item_id, item_code, item_name, item_type, n_days, d_bar, sigma_d, lead_time_days, z_value,
       d_bar * lead_time_days + z_value * sigma_d * SQRT(lead_time_days)          AS rop,
       d_bar * days_per_year                                                       AS annual_demand,
       CASE WHEN d_bar > 0 AND holding_cost_per_unit_year > 0
            THEN SQRT(2 * d_bar * days_per_year * order_cost / holding_cost_per_unit_year) END AS eoq,
       CASE WHEN n_days >= 2 THEN 'OK' ELSE 'NOT_COMPUTABLE' END                  AS rop_status
FROM calc;
GO

/* ---------- Stock panel: balance, ROP, alert state ---------- */
CREATE OR ALTER VIEW v_stock_status AS
SELECT b.item_id, b.item_code, b.item_name, b.item_type, b.unit,
       b.stored_balance                                AS balance,
       r.rop, r.eoq, r.rop_status,
       i.is_reorder_controlled,
       CASE WHEN i.is_reorder_controlled = 1 AND r.rop IS NOT NULL AND b.stored_balance <= r.rop
            THEN 1 ELSE 0 END                          AS below_rop,
       a.alert_id                                      AS open_alert_id,
       a.raised_at                                     AS alert_raised_at,
       CASE WHEN a.alert_id IS NULL THEN NULL
            WHEN a.seen_at IS NULL THEN 'NEW' ELSE 'SEEN' END AS alert_state     -- R19
FROM v_item_balance b
JOIN item i       ON i.item_id = b.item_id
JOIN v_item_rop r ON r.item_id = b.item_id
LEFT JOIN reorder_alert a ON a.item_id = b.item_id AND a.closed_at IS NULL;
GO

/* ---------- Rule M: free stock = balance - material reserved by approved, not yet released orders ---------- */
CREATE OR ALTER VIEW v_material_free_stock AS
SELECT i.item_id, i.item_code,
       COALESCE(s.balance, 0)                                    AS balance,
       COALESCE(r.reserved_qty, 0)                               AS reserved_qty,
       COALESCE(s.balance, 0) - COALESCE(r.reserved_qty, 0)      AS free_qty
FROM item i
LEFT JOIN item_stock s ON s.item_id = i.item_id
LEFT JOIN (SELECT b.material_item_id, SUM(o.quantity * b.qty_per_unit) AS reserved_qty
           FROM production_order o
           JOIN bom b ON b.product_item_id = o.product_item_id
           WHERE o.status_code = 'APPROVED'
           GROUP BY b.material_item_id) r ON r.material_item_id = i.item_id
WHERE i.item_type = 'RAW';
GO

/* ---------- R4: hours each order needs on its machine ---------- */
CREATE OR ALTER VIEW v_order_required_hours AS
SELECT o.order_id, o.order_no, o.machine_id, o.planned_week_id AS week_id, o.status_code,
       st.counts_for_load,
       (CAST(o.quantity AS FLOAT) * CAST(r.std_minutes_per_unit AS FLOAT)
        + CAST(r.setup_minutes_per_order AS FLOAT)) / 60.0                 AS required_hours
FROM production_order o
JOIN routing r       ON r.product_item_id = o.product_item_id AND r.machine_id = o.machine_id
JOIN order_status st ON st.status_code = o.status_code;
GO

/* ---------- R4: load per machine and week, overload flag, bottleneck ----------
   Load = required hours / (scheduled hours - planned downtime)          */
CREATE OR ALTER VIEW v_machine_week_load AS
WITH base AS (
    SELECT c.machine_id, m.machine_code, c.week_id, w.week_label,
           CAST(c.scheduled_hours AS FLOAT)                                     AS scheduled_hours,
           CAST(c.planned_downtime_hours AS FLOAT)                              AS planned_downtime_hours,
           CAST(c.scheduled_hours - c.planned_downtime_hours AS FLOAT)          AS available_hours,
           COALESCE((SELECT SUM(h.required_hours) FROM v_order_required_hours h
                     WHERE h.machine_id = c.machine_id AND h.week_id = c.week_id
                       AND h.counts_for_load = 1), 0)                           AS required_hours
    FROM machine_week_capacity c
    JOIN machine m       ON m.machine_id = c.machine_id
    JOIN planning_week w ON w.week_id = c.week_id
),
pct AS (
    SELECT base.*,
           100.0 * required_hours / NULLIF(available_hours, 0) AS load_pct
    FROM base
)
SELECT pct.*,
       CASE WHEN load_pct IS NULL THEN 'NOT_COMPUTABLE'
            WHEN load_pct > (SELECT param_value FROM app_parameter WHERE param_key = 'capacity_limit_pct')   THEN 'OVERLOAD'
            WHEN load_pct >= (SELECT param_value FROM app_parameter WHERE param_key = 'capacity_warning_pct') THEN 'WARNING'
            ELSE 'OK' END                                                AS load_flag,
       CASE WHEN load_pct IS NOT NULL
             AND RANK() OVER (PARTITION BY week_id ORDER BY load_pct DESC) = 1
            THEN 1 ELSE 0 END                                            AS is_most_loaded_in_week
FROM pct;
GO

/* ---------- R5: OEE / utilisation / scrap components per machine and week ----------
   Planned production time = (scheduled - planned downtime) from the capacity table.
   Occupied time = run + setup (utilisation numerator).                    */
CREATE OR ALTER VIEW v_oee_components AS
SELECT c.machine_id, m.machine_code, c.week_id,
       60.0 * CAST(c.scheduled_hours - c.planned_downtime_hours AS FLOAT)          AS planned_minutes,
       COALESCE(p.run_minutes, 0)                                                  AS run_minutes,
       COALESCE(p.occupied_minutes, 0)                                             AS occupied_minutes,
       COALESCE(p.ideal_output_minutes, 0)                                         AS ideal_output_minutes,
       COALESCE(p.total_units, 0)                                                  AS total_units,
       COALESCE(p.good_units, 0)                                                   AS good_units,
       COALESCE(p.missing_ideal_rows, 0)                                           AS missing_ideal_rows,
       COALESCE(p.log_rows, 0)                                                     AS log_rows
FROM machine_week_capacity c
JOIN machine m ON m.machine_id = c.machine_id
LEFT JOIN (
    SELECT l.machine_id, cd.week_id,
           SUM(CAST(l.run_minutes AS FLOAT))                                       AS run_minutes,
           SUM(CAST(l.run_minutes + l.setup_minutes AS FLOAT))                     AS occupied_minutes,
           SUM(CAST(r.ideal_cycle_minutes AS FLOAT) * CAST(l.total_units AS FLOAT)) AS ideal_output_minutes,
           SUM(CAST(l.total_units AS FLOAT))                                       AS total_units,
           SUM(CAST(l.good_units AS FLOAT))                                        AS good_units,
           SUM(CASE WHEN r.ideal_cycle_minutes IS NULL THEN 1 ELSE 0 END)          AS missing_ideal_rows,
           COUNT(*)                                                                AS log_rows
    FROM production_log l
    JOIN calendar_day cd     ON cd.day_date = l.log_date
    JOIN production_order o  ON o.order_id = l.order_id
    JOIN routing r           ON r.product_item_id = o.product_item_id AND r.machine_id = l.machine_id
    GROUP BY l.machine_id, cd.week_id
) p ON p.machine_id = c.machine_id AND p.week_id = c.week_id;
GO

/* KPI rules for edge cases (decided by IE, A1 §3.1 "define consistently"):
   - planned time = 0                 -> every KPI NOT_COMPUTABLE
   - run time = 0 (no production)     -> A = 0, P and Q NOT_COMPUTABLE, OEE = 0, scrap NOT_COMPUTABLE
   - ideal cycle missing for any log  -> P and OEE NOT_COMPUTABLE (R18)                         */
CREATE OR ALTER VIEW v_kpi_machine_week AS
WITH k AS (
    SELECT c.*,
           run_minutes / NULLIF(planned_minutes, 0)                                     AS availability,
           CASE WHEN missing_ideal_rows = 0 THEN ideal_output_minutes / NULLIF(run_minutes, 0) END AS performance,
           good_units / NULLIF(total_units, 0)                                          AS quality,
           occupied_minutes / NULLIF(planned_minutes, 0)                                AS utilisation,
           (total_units - good_units) / NULLIF(total_units, 0)                          AS scrap_ratio
    FROM v_oee_components c
)
SELECT k.*,
       CASE WHEN planned_minutes = 0 THEN NULL
            WHEN run_minutes = 0 THEN 0
            ELSE availability * performance * quality END                               AS oee,
       CASE WHEN planned_minutes = 0 THEN 'NOT_COMPUTABLE'
            WHEN run_minutes = 0 THEN 'NO_PRODUCTION'
            WHEN performance IS NULL OR quality IS NULL THEN 'NOT_COMPUTABLE'
            ELSE 'OK' END                                                               AS oee_status
FROM k;
GO

/* ---------- Rule Q: scrap ratio per order and quality flag ---------- */
CREATE OR ALTER VIEW v_order_quality AS
SELECT o.order_id, o.order_no, o.status_code,
       SUM(CAST(l.total_units AS FLOAT))                                        AS total_units,
       SUM(CAST(l.good_units AS FLOAT))                                         AS good_units,
       SUM(CAST(l.total_units - l.good_units AS FLOAT)) / NULLIF(SUM(CAST(l.total_units AS FLOAT)), 0) AS scrap_ratio,
       CASE WHEN 100.0 * SUM(CAST(l.total_units - l.good_units AS FLOAT)) / NULLIF(SUM(CAST(l.total_units AS FLOAT)), 0)
                 > (SELECT param_value FROM app_parameter WHERE param_key = 'scrap_limit_pct')
            THEN 1 ELSE 0 END                                                   AS quality_flag
FROM production_order o
JOIN production_log l ON l.order_id = o.order_id
GROUP BY o.order_id, o.order_no, o.status_code;
GO

/* ---------- Inventory turnover components per week (RAW materials) ----------
   Turnover = consumption value / average inventory value,
   average = (opening value + closing value) / 2, valued at standard unit cost. */
CREATE OR ALTER VIEW v_inventory_week AS
SELECT w.week_id, w.week_label, w.start_date, w.end_date,
       COALESCE((SELECT SUM(t.qty_signed * CAST(t.unit_cost AS FLOAT)) FROM v_stock_tx t
                 WHERE t.item_type = 'RAW' AND t.tx_date <  w.start_date), 0)  AS opening_value,
       COALESCE((SELECT SUM(t.qty_signed * CAST(t.unit_cost AS FLOAT)) FROM v_stock_tx t
                 WHERE t.item_type = 'RAW' AND t.tx_date <= w.end_date), 0)    AS closing_value,
       COALESCE((SELECT SUM(t.consumption_qty * CAST(t.unit_cost AS FLOAT)) FROM v_stock_tx t
                 WHERE t.item_type = 'RAW' AND t.tx_date BETWEEN w.start_date AND w.end_date), 0) AS consumption_value
FROM planning_week w;
GO

/* ---------- On-time delivery components per week ----------
   Orders due in the week (cancelled orders excluded); open overdue orders
   stay in the denominator and are not on time (A1 §3.1).               */
CREATE OR ALTER VIEW v_otd_week AS
SELECT w.week_id, w.week_label,
       COUNT(o.order_id)                                                         AS orders_due,
       SUM(CASE WHEN o.status_code = 'DELIVERED' AND o.delivered_date <= o.due_date THEN 1 ELSE 0 END) AS orders_on_time
FROM planning_week w
LEFT JOIN production_order o
       ON o.due_date BETWEEN w.start_date AND w.end_date
      AND o.status_code <> 'CANCELLED'
GROUP BY w.week_id, w.week_label;
GO

/* ---------- Open alerts list for the dashboard (R3, R15, R19) ---------- */
CREATE OR ALTER VIEW v_open_alerts AS
SELECT a.alert_id, i.item_code, i.item_name, a.raised_at, a.balance_at_raise, a.rop_at_raise,
       a.suggested_qty, a.seen_at,
       CASE WHEN a.seen_at IS NULL THEN 'NEW' ELSE 'SEEN' END AS alert_state
FROM reorder_alert a
JOIN item i ON i.item_id = a.item_id
WHERE a.closed_at IS NULL;
GO
