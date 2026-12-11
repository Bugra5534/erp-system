/* =====================================================================
   Team 32 - ERP-lite (Integrated Shop-Floor Monitoring System)
   01_schema.sql  -  IE data model (owner: Okan Sirma, IE)
   Target: Microsoft SQL Server 2025 Express (T-SQL)

   Design rules (from Assignment 2):
   - Stock is always derived from an insert-only ledger (R1). No deletes:
     corrections are reversal transactions.
   - item_stock.balance is updated in the SAME database transaction as the
     ledger insert, with "balance = balance + qty" (never read-then-write) (R16).
   - All thresholds are rows in app_parameter, so the manager can change them.
   - No operator IDs in production logs: KPIs stay at machine level (H8).
   - Passwords: only salted hashes are stored (R17). Hashing is done by the
     back-end (e.g. PBKDF2 / bcrypt / Argon2); the string includes the salt.
   ===================================================================== */

/* ---------- 1. Users and roles (R9, R17) ---------- */
CREATE TABLE app_role (
    role_code      VARCHAR(20)   NOT NULL PRIMARY KEY,   -- MANAGER, PLANNER, CLERK, SUPERVISOR
    role_name      NVARCHAR(60)  NOT NULL
);

CREATE TABLE app_user (
    user_id        INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    username       NVARCHAR(50)  NOT NULL UNIQUE,
    full_name      NVARCHAR(100) NOT NULL,
    role_code      VARCHAR(20)   NOT NULL REFERENCES app_role(role_code),
    password_hash  NVARCHAR(255) NOT NULL,                -- salted hash string from the back-end; never plain text
    is_active      BIT           NOT NULL DEFAULT 1,
    created_at     DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME()
);

/* ---------- 2. Parameters set by the manager ---------- */
CREATE TABLE app_parameter (
    param_key      VARCHAR(50)   NOT NULL PRIMARY KEY,
    param_value    DECIMAL(18,4) NOT NULL,
    unit           NVARCHAR(20)  NULL,
    description    NVARCHAR(200) NOT NULL
);

/* Service level -> z value used in ROP (R2). Default 0.95 -> 1.65 as in A2. */
CREATE TABLE service_level_z (
    service_level  DECIMAL(5,3)  NOT NULL PRIMARY KEY,
    z_value        DECIMAL(5,3)  NOT NULL
);

/* ---------- 3. Calendar (planning weeks and days) ---------- */
CREATE TABLE planning_week (
    week_id        INT           NOT NULL PRIMARY KEY,   -- 1, 2, 3 ...
    week_label     VARCHAR(20)   NOT NULL UNIQUE,        -- e.g. 2026-W45
    start_date     DATE          NOT NULL,               -- Monday
    end_date       DATE          NOT NULL,               -- Sunday
    CHECK (end_date >= start_date)
);

CREATE TABLE calendar_day (
    day_date       DATE          NOT NULL PRIMARY KEY,
    day_index      INT           NOT NULL UNIQUE,        -- 1, 2, 3 ... consecutive (used for ROP history window)
    week_id        INT           NOT NULL REFERENCES planning_week(week_id),
    is_workday     BIT           NOT NULL
);

/* ---------- 4. Master data ---------- */
CREATE TABLE item (
    item_id            INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    item_code          VARCHAR(20)   NOT NULL UNIQUE,
    item_name          NVARCHAR(100) NOT NULL,
    item_type          VARCHAR(10)   NOT NULL CHECK (item_type IN ('RAW','FINISHED')),
    unit               NVARCHAR(10)  NOT NULL,           -- kg, pcs, m ...
    unit_cost          DECIMAL(12,2) NOT NULL CHECK (unit_cost >= 0),      -- standard cost, TL/unit (valuation for turnover)
    lead_time_days     DECIMAL(6,2)  NOT NULL CHECK (lead_time_days > 0),  -- L in ROP (calendar days)
    service_level      DECIMAL(5,3)  NOT NULL DEFAULT 0.950 REFERENCES service_level_z(service_level),
    order_cost         DECIMAL(12,2) NOT NULL CHECK (order_cost >= 0),     -- S in EOQ, TL per order
    holding_cost_rate  DECIMAL(5,3)  NOT NULL CHECK (holding_cost_rate > 0), -- H = unit_cost x rate, per year
    is_reorder_controlled BIT        NOT NULL DEFAULT 1,  -- 1 = reorder alerts (R3); 0 = make-to-order finished goods (ROP still shown)
    is_active          BIT           NOT NULL DEFAULT 1
);

CREATE TABLE machine (
    machine_id     INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    machine_code   VARCHAR(20)   NOT NULL UNIQUE,
    machine_name   NVARCHAR(100) NOT NULL,
    is_active      BIT           NOT NULL DEFAULT 1
);

/* Which finished product can run on which machine, and its times */
CREATE TABLE routing (
    product_item_id        INT           NOT NULL REFERENCES item(item_id),
    machine_id             INT           NOT NULL REFERENCES machine(machine_id),
    std_minutes_per_unit   DECIMAL(10,4) NOT NULL CHECK (std_minutes_per_unit > 0),   -- planning time -> load (R4)
    ideal_cycle_minutes    DECIMAL(10,4) NULL CHECK (ideal_cycle_minutes > 0),        -- OEE performance (R5); NULL = unknown -> "not computable" (R18)
    setup_minutes_per_order DECIMAL(10,2) NOT NULL DEFAULT 0 CHECK (setup_minutes_per_order >= 0),
    PRIMARY KEY (product_item_id, machine_id)
);

/* One-level bill of materials (rule M) */
CREATE TABLE bom (
    product_item_id    INT           NOT NULL REFERENCES item(item_id),
    material_item_id   INT           NOT NULL REFERENCES item(item_id),
    qty_per_unit       DECIMAL(12,4) NOT NULL CHECK (qty_per_unit > 0),
    PRIMARY KEY (product_item_id, material_item_id),
    CHECK (product_item_id <> material_item_id)
);

/* Shift calendar aggregated per machine and week (R4, OEE planned time) */
CREATE TABLE machine_week_capacity (
    machine_id              INT          NOT NULL REFERENCES machine(machine_id),
    week_id                 INT          NOT NULL REFERENCES planning_week(week_id),
    scheduled_hours         DECIMAL(8,2) NOT NULL CHECK (scheduled_hours >= 0),        -- e.g. 2 shifts x 8 h x 5 days = 80
    planned_downtime_hours  DECIMAL(8,2) NOT NULL DEFAULT 0 CHECK (planned_downtime_hours >= 0),
    PRIMARY KEY (machine_id, week_id),
    CHECK (planned_downtime_hours <= scheduled_hours)
);

/* ---------- 5. Orders and workflow (process map, R10) ---------- */
CREATE TABLE order_status (
    status_code    VARCHAR(20)   NOT NULL PRIMARY KEY,
    status_name    NVARCHAR(60)  NOT NULL,
    sort_order     INT           NOT NULL,
    counts_for_load BIT          NOT NULL               -- 1 = order occupies capacity (R4)
);

/* Allowed transitions; anything not listed is illegal (R10). from_status NULL = creation. */
CREATE TABLE order_status_transition (
    transition_id  INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    from_status    VARCHAR(20)   NULL REFERENCES order_status(status_code),
    to_status      VARCHAR(20)   NOT NULL REFERENCES order_status(status_code),
    allowed_role   VARCHAR(20)   NOT NULL,              -- a role_code, or SYSTEM for automatic steps
    note           NVARCHAR(200) NULL
);

CREATE TABLE production_order (
    order_id           INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    order_no           VARCHAR(20)   NOT NULL UNIQUE,
    product_item_id    INT           NOT NULL REFERENCES item(item_id),
    machine_id         INT           NOT NULL REFERENCES machine(machine_id),
    planned_week_id    INT           NOT NULL REFERENCES planning_week(week_id),
    quantity           DECIMAL(12,2) NOT NULL CHECK (quantity > 0),
    due_date           DATE          NOT NULL,
    status_code        VARCHAR(20)   NOT NULL REFERENCES order_status(status_code),
    delivered_date     DATE          NULL,                  -- set at DELIVERED (OTD, R5)
    created_by         INT           NOT NULL REFERENCES app_user(user_id),
    created_at         DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME(),
    FOREIGN KEY (product_item_id, machine_id) REFERENCES routing(product_item_id, machine_id),
    CHECK (delivered_date IS NULL OR status_code = 'DELIVERED')
);

CREATE TABLE order_status_history (
    history_id     INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    order_id       INT           NOT NULL REFERENCES production_order(order_id),
    from_status    VARCHAR(20)   NULL REFERENCES order_status(status_code),
    to_status      VARCHAR(20)   NOT NULL REFERENCES order_status(status_code),
    changed_by     INT           NOT NULL REFERENCES app_user(user_id),
    changed_at     DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME(),
    reason         NVARCHAR(300) NULL                       -- required for manager decisions
);

/* ---------- 6. Stock ledger (R1, R16) ---------- */
CREATE TABLE stock_tx_kind (
    tx_kind        VARCHAR(15)   NOT NULL PRIMARY KEY,
    direction      SMALLINT      NOT NULL CHECK (direction IN (1,-1)),
    is_consumption BIT           NOT NULL,                  -- 1 = counts as usage / demand (ROP, turnover)
    description    NVARCHAR(100) NOT NULL
);

CREATE TABLE stock_transaction (
    tx_id              INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    item_id            INT           NOT NULL REFERENCES item(item_id),
    tx_kind            VARCHAR(15)   NOT NULL REFERENCES stock_tx_kind(tx_kind),
    quantity           DECIMAL(12,2) NOT NULL CHECK (quantity > 0),   -- always positive; sign comes from stock_tx_kind.direction
    tx_date            DATE          NOT NULL,
    order_id           INT           NULL REFERENCES production_order(order_id),
    reversal_of_tx_id  INT           NULL REFERENCES stock_transaction(tx_id),
    note               NVARCHAR(200) NULL,
    created_by         INT           NOT NULL REFERENCES app_user(user_id),
    created_at         DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE INDEX ix_stock_tx_item_date ON stock_transaction(item_id, tx_date);

/* Current balance, kept in step with the ledger inside one transaction */
CREATE TABLE item_stock (
    item_id        INT           NOT NULL PRIMARY KEY REFERENCES item(item_id),
    balance        DECIMAL(14,2) NOT NULL DEFAULT 0,
    last_tx_id     INT           NULL REFERENCES stock_transaction(tx_id),
    updated_at     DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME()
);

/* ---------- 7. Reorder alerts (R3, R15, R19) ---------- */
CREATE TABLE reorder_alert (
    alert_id           INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    item_id            INT           NOT NULL REFERENCES item(item_id),
    raised_at          DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME(),
    raised_by_tx_id    INT           NULL REFERENCES stock_transaction(tx_id),
    balance_at_raise   DECIMAL(14,2) NOT NULL,
    rop_at_raise       DECIMAL(14,2) NOT NULL,
    suggested_qty      DECIMAL(14,2) NULL,                 -- EOQ (R15)
    seen_by            INT           NULL REFERENCES app_user(user_id),
    seen_at            DATETIME2(0)  NULL,                 -- R19
    closed_at          DATETIME2(0)  NULL,                 -- set when balance recovers above ROP
    closed_by_tx_id    INT           NULL REFERENCES stock_transaction(tx_id)
);
/* At most one open alert per item: "raised once, no new alert until recovered" (R3) */
CREATE UNIQUE INDEX ux_alert_one_open_per_item ON reorder_alert(item_id) WHERE closed_at IS NULL;

/* ---------- 8. Production log (OEE, utilisation, scrap - R5) ---------- */
CREATE TABLE production_log (
    log_id                      INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    order_id                    INT           NOT NULL REFERENCES production_order(order_id),
    machine_id                  INT           NOT NULL REFERENCES machine(machine_id),
    log_date                    DATE          NOT NULL REFERENCES calendar_day(day_date),
    shift_no                    TINYINT       NOT NULL CHECK (shift_no IN (1,2,3)),
    run_minutes                 DECIMAL(8,2)  NOT NULL CHECK (run_minutes >= 0),
    setup_minutes               DECIMAL(8,2)  NOT NULL DEFAULT 0 CHECK (setup_minutes >= 0),
    unplanned_downtime_minutes  DECIMAL(8,2)  NOT NULL DEFAULT 0 CHECK (unplanned_downtime_minutes >= 0),
    total_units                 DECIMAL(12,2) NOT NULL CHECK (total_units >= 0),
    good_units                  DECIMAL(12,2) NOT NULL CHECK (good_units >= 0),
    logged_by                   INT           NOT NULL REFERENCES app_user(user_id),   -- the supervisor who typed it, not an operator
    created_at                  DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME(),
    CHECK (good_units <= total_units),
    UNIQUE (order_id, log_date, shift_no)
);
CREATE INDEX ix_prodlog_machine_date ON production_log(machine_id, log_date);

/* ---------- 9. Audit log (R14) ---------- */
CREATE TABLE audit_log (
    audit_id       BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    table_name     VARCHAR(50)   NOT NULL,
    record_id      VARCHAR(50)   NOT NULL,
    action         VARCHAR(10)   NOT NULL CHECK (action IN ('INSERT','UPDATE')),
    changed_by     INT           NOT NULL REFERENCES app_user(user_id),
    changed_at     DATETIME2(0)  NOT NULL DEFAULT SYSUTCDATETIME(),
    details        NVARCHAR(1000) NULL                      -- JSON with old/new values
);
