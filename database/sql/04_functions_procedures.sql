/* =====================================================================
   04_functions_procedures.sql  (T-SQL, SQL Server only)
   - Period functions: KPIs and load for any range of planning weeks.
     They add numerators and denominators over the period and divide once,
     so a 4-week OEE is NOT the average of four weekly OEE values.
   - fn_check_order_rules: rules M and C for a new order (A2 Table 2.1).
   - sp_post_stock_transaction: ledger insert + balance update + alert check
     in ONE database transaction (R1, R3, R16).
   - sp_change_order_status: only allowed transitions, with history (R10).
   ===================================================================== */
GO

/* ---------- Load and bottleneck over a period (R4) ---------- */
CREATE OR ALTER FUNCTION fn_load_period (@week_from INT, @week_to INT)
RETURNS TABLE
AS
RETURN
-- BODY fn_load_period
    WITH agg AS (
        SELECT machine_id, machine_code,
               SUM(required_hours)  AS required_hours,
               SUM(available_hours) AS available_hours
        FROM v_machine_week_load
        WHERE week_id BETWEEN @week_from AND @week_to
        GROUP BY machine_id, machine_code
    )
    SELECT agg.*,
           100.0 * required_hours / NULLIF(available_hours, 0) AS load_pct,
           CASE WHEN available_hours > 0
                 AND RANK() OVER (ORDER BY required_hours / NULLIF(available_hours, 0) DESC) = 1
                THEN 1 ELSE 0 END                               AS is_bottleneck
    FROM agg
-- END BODY
;
GO

/* ---------- OEE, utilisation, scrap per machine + plant row (R5) ---------- */
CREATE OR ALTER FUNCTION fn_kpi_period_machine (@week_from INT, @week_to INT)
RETURNS TABLE
AS
RETURN
-- BODY fn_kpi_period_machine
    WITH agg AS (
        SELECT CAST(machine_code AS VARCHAR(20)) AS machine_code,
               SUM(planned_minutes) AS planned_minutes, SUM(run_minutes) AS run_minutes,
               SUM(occupied_minutes) AS occupied_minutes, SUM(ideal_output_minutes) AS ideal_output_minutes,
               SUM(total_units) AS total_units, SUM(good_units) AS good_units,
               SUM(missing_ideal_rows) AS missing_ideal_rows
        FROM v_oee_components
        WHERE week_id BETWEEN @week_from AND @week_to
        GROUP BY machine_code
        UNION ALL
        SELECT 'PLANT',
               SUM(planned_minutes), SUM(run_minutes), SUM(occupied_minutes), SUM(ideal_output_minutes),
               SUM(total_units), SUM(good_units), SUM(missing_ideal_rows)
        FROM v_oee_components
        WHERE week_id BETWEEN @week_from AND @week_to
    ),
    k AS (
        SELECT agg.*,
               run_minutes / NULLIF(planned_minutes, 0)                                   AS availability,
               CASE WHEN missing_ideal_rows = 0 THEN ideal_output_minutes / NULLIF(run_minutes, 0) END AS performance,
               good_units / NULLIF(total_units, 0)                                        AS quality,
               occupied_minutes / NULLIF(planned_minutes, 0)                              AS utilisation,
               (total_units - good_units) / NULLIF(total_units, 0)                        AS scrap_ratio
        FROM agg
    )
    SELECT k.*,
           CASE WHEN planned_minutes = 0 THEN NULL
                WHEN run_minutes = 0 THEN 0
                ELSE availability * performance * quality END                             AS oee,
           CASE WHEN planned_minutes = 0 THEN 'NOT_COMPUTABLE'
                WHEN run_minutes = 0 THEN 'NO_PRODUCTION'
                WHEN performance IS NULL OR quality IS NULL THEN 'NOT_COMPUTABLE'
                ELSE 'OK' END                                                             AS oee_status
    FROM k
-- END BODY
;
GO

/* ---------- Inventory turnover and on-time delivery over a period (R5) ---------- */
CREATE OR ALTER FUNCTION fn_kpi_period_plant (@week_from INT, @week_to INT)
RETURNS TABLE
AS
RETURN
-- BODY fn_kpi_period_plant
    WITH inv AS (
        SELECT
            (SELECT opening_value FROM v_inventory_week WHERE week_id = @week_from) AS opening_value,
            (SELECT closing_value FROM v_inventory_week WHERE week_id = @week_to)   AS closing_value,
            (SELECT SUM(consumption_value) FROM v_inventory_week
              WHERE week_id BETWEEN @week_from AND @week_to)                         AS consumption_value
    ),
    otd AS (
        SELECT SUM(orders_due) AS orders_due, SUM(orders_on_time) AS orders_on_time
        FROM v_otd_week WHERE week_id BETWEEN @week_from AND @week_to
    )
    SELECT inv.opening_value, inv.closing_value, inv.consumption_value,
           (inv.opening_value + inv.closing_value) / 2.0                                AS average_inventory_value,
           inv.consumption_value / NULLIF((inv.opening_value + inv.closing_value) / 2.0, 0) AS inventory_turnover,
           otd.orders_due, otd.orders_on_time,
           1.0 * otd.orders_on_time / NULLIF(otd.orders_due, 0)                         AS on_time_delivery
    FROM inv CROSS JOIN otd
-- END BODY
;
GO

/* ---------- Rules M and C for a new order (A2 Table 2.1) ----------
   rule_m_ok = 1 when every material of the BOM has enough free stock.
   load_after_pct = load of the chosen machine-week including this order. */
CREATE OR ALTER FUNCTION fn_check_order_rules
    (@product_item_id INT, @machine_id INT, @week_id INT, @quantity DECIMAL(12,2))
RETURNS TABLE
AS
RETURN
-- BODY fn_check_order_rules
    WITH need AS (
        SELECT b.material_item_id, @quantity * b.qty_per_unit AS need_qty, f.free_qty
        FROM bom b
        JOIN v_material_free_stock f ON f.item_id = b.material_item_id
        WHERE b.product_item_id = @product_item_id
    ),
    cap AS (
        SELECT l.required_hours, l.available_hours,
               (CAST(@quantity AS FLOAT) * CAST(r.std_minutes_per_unit AS FLOAT)
                + CAST(r.setup_minutes_per_order AS FLOAT)) / 60.0 AS this_order_hours
        FROM v_machine_week_load l
        JOIN routing r ON r.product_item_id = @product_item_id AND r.machine_id = @machine_id
        WHERE l.machine_id = @machine_id AND l.week_id = @week_id
    )
    SELECT
        CASE WHEN (SELECT COUNT(*) FROM need) = 0 THEN 0
             WHEN EXISTS (SELECT 1 FROM need WHERE need_qty > free_qty) THEN 0
             ELSE 1 END                                                     AS rule_m_ok,
        (SELECT COUNT(*) FROM need WHERE need_qty > free_qty)               AS materials_short,
        cap.this_order_hours,
        100.0 * (cap.required_hours + cap.this_order_hours) / NULLIF(cap.available_hours, 0) AS load_after_pct,
        CASE WHEN cap.available_hours IS NULL OR cap.available_hours = 0 THEN 'NOT_COMPUTABLE'
             WHEN 100.0 * (cap.required_hours + cap.this_order_hours) / cap.available_hours
                  > (SELECT param_value FROM app_parameter WHERE param_key = 'capacity_limit_pct') THEN 'OVERLOAD'
             WHEN 100.0 * (cap.required_hours + cap.this_order_hours) / cap.available_hours
                  >= (SELECT param_value FROM app_parameter WHERE param_key = 'capacity_warning_pct') THEN 'WARNING'
             ELSE 'OK' END                                                  AS rule_c_flag
    FROM cap
-- END BODY
;
GO

/* ---------- Post one stock transaction (R1, R3, R16) ----------
   Ledger insert, balance update and alert check run in one transaction.
   The balance is changed with "balance = balance + @signed" under the row
   lock of the UPDATE, so two sessions can never lose an update.        */
CREATE OR ALTER PROCEDURE sp_post_stock_transaction
    @item_id            INT,
    @tx_kind            VARCHAR(15),
    @quantity           DECIMAL(12,2),
    @tx_date            DATE,
    @user_id            INT,
    @order_id           INT           = NULL,
    @reversal_of_tx_id  INT           = NULL,
    @note               NVARCHAR(200) = NULL,
    @new_balance        DECIMAL(14,2) = NULL OUTPUT,
    @alert_raised       BIT           = 0    OUTPUT,
    @new_tx_id          INT           = NULL OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @direction SMALLINT, @signed DECIMAL(14,2), @rop FLOAT, @eoq FLOAT;
    SET @alert_raised = 0;

    /* Rule V / R8: reject invalid input before anything is written */
    IF @quantity IS NULL OR @quantity <= 0
        THROW 50001, N'Quantity must be greater than zero.', 1;
    SELECT @direction = direction FROM stock_tx_kind WHERE tx_kind = @tx_kind;
    IF @direction IS NULL
        THROW 50002, N'Unknown transaction type.', 1;
    IF NOT EXISTS (SELECT 1 FROM item WHERE item_id = @item_id AND is_active = 1)
        THROW 50003, N'Unknown or inactive item.', 1;
    IF @tx_kind IN ('REV_IN','REV_OUT') AND @reversal_of_tx_id IS NULL
        THROW 50004, N'A reversal must name the transaction it reverses.', 1;

    SET @signed = @direction * @quantity;

    BEGIN TRY
        BEGIN TRANSACTION;

        IF NOT EXISTS (SELECT 1 FROM item_stock WITH (UPDLOCK, HOLDLOCK) WHERE item_id = @item_id)
            INSERT INTO item_stock (item_id, balance) VALUES (@item_id, 0);

        INSERT INTO stock_transaction (item_id, tx_kind, quantity, tx_date, order_id, reversal_of_tx_id, note, created_by)
        VALUES (@item_id, @tx_kind, @quantity, @tx_date, @order_id, @reversal_of_tx_id, @note, @user_id);
        SET @new_tx_id = SCOPE_IDENTITY();

        /* atomic update; an outgoing quantity larger than the stock is rejected */
        UPDATE item_stock
           SET balance    = balance + @signed,
               last_tx_id = @new_tx_id,
               updated_at = SYSUTCDATETIME()
         WHERE item_id = @item_id
           AND balance + @signed >= 0;

        IF @@ROWCOUNT = 0
            THROW 50005, N'Not enough stock for this issue.', 1;

        SELECT @new_balance = balance FROM item_stock WHERE item_id = @item_id;

        /* R3: raise once at or below ROP; close when the balance recovers above ROP */
        SELECT @rop = r.rop, @eoq = r.eoq
          FROM v_item_rop r JOIN item i ON i.item_id = r.item_id
         WHERE r.item_id = @item_id AND i.is_reorder_controlled = 1;   -- make-to-order items get no alert

        IF @rop IS NOT NULL AND @new_balance <= @rop
           AND NOT EXISTS (SELECT 1 FROM reorder_alert WHERE item_id = @item_id AND closed_at IS NULL)
        BEGIN
            INSERT INTO reorder_alert (item_id, raised_by_tx_id, balance_at_raise, rop_at_raise, suggested_qty)
            VALUES (@item_id, @new_tx_id, @new_balance, @rop, CEILING(@eoq));
            SET @alert_raised = 1;
        END
        ELSE IF @rop IS NOT NULL AND @new_balance > @rop
        BEGIN
            UPDATE reorder_alert
               SET closed_at = SYSUTCDATETIME(), closed_by_tx_id = @new_tx_id
             WHERE item_id = @item_id AND closed_at IS NULL;
        END

        INSERT INTO audit_log (table_name, record_id, action, changed_by, details)
        VALUES ('stock_transaction', CAST(@new_tx_id AS VARCHAR(50)), 'INSERT', @user_id,
                CONCAT('{"item_id":', @item_id, ',"kind":"', @tx_kind, '","qty":', @quantity, '}'));

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END;
GO

/* ---------- Change order status (R10) ----------
   @is_system = 1 for automatic steps (rule checks, first production log). */
CREATE OR ALTER PROCEDURE sp_change_order_status
    @order_id        INT,
    @to_status       VARCHAR(20),
    @user_id         INT,
    @reason          NVARCHAR(300) = NULL,
    @delivered_date  DATE          = NULL,
    @is_system       BIT           = 0
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @from_status VARCHAR(20), @role VARCHAR(20);

    SELECT @role = role_code FROM app_user WHERE user_id = @user_id AND is_active = 1;
    IF @role IS NULL
        THROW 50010, N'Unknown or inactive user.', 1;

    BEGIN TRY
        BEGIN TRANSACTION;

        SELECT @from_status = status_code
          FROM production_order WITH (UPDLOCK, HOLDLOCK)
         WHERE order_id = @order_id;
        IF @from_status IS NULL
            THROW 50011, N'Unknown order.', 1;

        IF NOT EXISTS (SELECT 1 FROM order_status_transition
                        WHERE from_status = @from_status AND to_status = @to_status
                          AND allowed_role = CASE WHEN @is_system = 1 THEN 'SYSTEM' ELSE @role END)
            THROW 50012, N'This status change is not allowed for this order or role.', 1;

        IF @role = 'MANAGER' AND @is_system = 0
           AND @from_status IN ('PENDING_DECISION','ON_HOLD','APPROVED')
           AND @to_status IN ('APPROVED','ON_HOLD','CANCELLED')
           AND (@reason IS NULL OR LTRIM(RTRIM(@reason)) = '')
            THROW 50013, N'A reason is required for a manager decision.', 1;

        IF @to_status = 'DELIVERED' AND @delivered_date IS NULL
            THROW 50014, N'Delivery date is required.', 1;

        UPDATE production_order
           SET status_code    = @to_status,
               delivered_date = CASE WHEN @to_status = 'DELIVERED' THEN @delivered_date ELSE delivered_date END
         WHERE order_id = @order_id;

        INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, reason)
        VALUES (@order_id, @from_status, @to_status, @user_id, @reason);

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END;
GO
