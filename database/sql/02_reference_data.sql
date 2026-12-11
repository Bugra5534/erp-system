/* =====================================================================
   02_reference_data.sql  -  fixed lookup rows (needed in every database,
   not only in the test dataset)
   ===================================================================== */

INSERT INTO app_role (role_code, role_name) VALUES
 ('MANAGER',    N'Plant manager (approvals, parameters, users)'),
 ('PLANNER',    N'Production planner'),
 ('CLERK',      N'Warehouse clerk'),
 ('SUPERVISOR', N'Shift supervisor');

/* Thresholds of the process rules - the manager can change these values */
INSERT INTO app_parameter (param_key, param_value, unit, description) VALUES
 ('capacity_warning_pct', 85,   N'%',    N'Rule C: load from this value up to the limit shows a warning'),
 ('capacity_limit_pct',   100,  N'%',    N'Rule C / R4: load above this value is an overload'),
 ('scrap_limit_pct',      5,    N'%',    N'Rule Q: order scrap ratio above this value raises a quality flag'),
 ('demand_window_days',   28,   N'days', N'ROP: number of calendar days of demand history used for d-bar and sigma-d'),
 ('days_per_year',        365,  N'days', N'EOQ: annual demand D = d-bar x days_per_year');

/* z values (one-sided normal); A2 uses z = 1.65 for 95 % */
INSERT INTO service_level_z (service_level, z_value) VALUES
 (0.900, 1.280), (0.950, 1.650), (0.975, 1.960), (0.990, 2.330);

/* Order statuses (process map, A2 Fig. 2.1) */
INSERT INTO order_status (status_code, status_name, sort_order, counts_for_load) VALUES
 ('PENDING_DECISION', N'Waiting for manager decision (rule M or C failed)', 1, 0),
 ('APPROVED',         N'Approved',                                         2, 1),
 ('ON_HOLD',          N'On hold (re-checked when stock or capacity changes)', 3, 0),
 ('CANCELLED',        N'Cancelled',                                        4, 0),
 ('RELEASED',         N'Released to production, material issued',          5, 1),
 ('IN_PRODUCTION',    N'In production',                                    6, 1),
 ('IN_STOCK',         N'Finished goods in stock',                          7, 1),
 ('DELIVERED',        N'Delivered to customer',                            8, 1);

/* Allowed transitions (R10). Every other transition must be rejected. */
INSERT INTO order_status_transition (from_status, to_status, allowed_role, note) VALUES
 (NULL,               'APPROVED',         'SYSTEM',     N'Rules V, M and C pass: approved automatically under the planner''s name'),
 (NULL,               'PENDING_DECISION', 'SYSTEM',     N'Rule M or C fails: manager must decide'),
 ('PENDING_DECISION', 'APPROVED',         'MANAGER',    N'Approve, or move to another week / machine (reason required)'),
 ('PENDING_DECISION', 'ON_HOLD',          'MANAGER',    N'Hold (reason required)'),
 ('PENDING_DECISION', 'CANCELLED',        'MANAGER',    N'Reject (reason required)'),
 ('ON_HOLD',          'APPROVED',         'SYSTEM',     N'Re-check of rules M and C passes'),
 ('ON_HOLD',          'CANCELLED',        'MANAGER',    N'Reject a held order (reason required)'),
 ('APPROVED',         'CANCELLED',        'MANAGER',    N'Cancel before release (reason required)'),
 ('APPROVED',         'RELEASED',         'PLANNER',    N'Release: material issued from stock'),
 ('APPROVED',         'RELEASED',         'MANAGER',    N'Release: material issued from stock'),
 ('RELEASED',         'IN_PRODUCTION',    'SYSTEM',     N'First production log saved'),
 ('IN_PRODUCTION',    'IN_STOCK',         'CLERK',      N'Finished-goods receipt (good units only)'),
 ('IN_STOCK',         'DELIVERED',        'CLERK',      N'Shipment; delivery date recorded');

/* Stock transaction kinds: quantity is always positive, direction gives the sign */
INSERT INTO stock_tx_kind (tx_kind, direction, is_consumption, description) VALUES
 ('OPEN',       1, 0, N'Opening balance'),
 ('RECEIPT',    1, 0, N'Raw-material receipt from supplier'),
 ('ISSUE',     -1, 1, N'Raw-material issue to production (order release)'),
 ('FG_RECEIPT', 1, 0, N'Finished-goods receipt from production (good units)'),
 ('DELIVERY',  -1, 1, N'Finished-goods shipment to customer'),
 ('ADJ_IN',     1, 0, N'Count correction, increase'),
 ('ADJ_OUT',   -1, 0, N'Count correction, decrease'),
 ('REV_IN',     1, 0, N'Reversal of an outgoing transaction (reversal_of_tx_id required)'),
 ('REV_OUT',   -1, 0, N'Reversal of an incoming transaction (reversal_of_tx_id required)');
