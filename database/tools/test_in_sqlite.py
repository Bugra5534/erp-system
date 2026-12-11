"""
Runs the T-SQL scripts on SQLite (after a mechanical dialect conversion) and
compares every view / function result with the independent Python reference
(reference/reference.json). This checks the calculation logic (R1-R5, R15, R18);
it does not prove the T-SQL syntax - run the scripts on SQL Server for that.
"""
import json, math, re, sqlite3, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SQL = ROOT / "sql"
REF = json.loads((ROOT / "reference" / "reference.json").read_text())

def to_sqlite(text):
    text = re.sub(r"(?im)^\s*GO\s*$", "", text)
    text = re.sub(r"(?im)^\s*SET IDENTITY_INSERT .*$", "", text)
    text = text.replace("CREATE OR ALTER VIEW", "CREATE VIEW")
    text = re.sub(r"(BIG)?INT IDENTITY\(1,1\) NOT NULL PRIMARY KEY", "INTEGER PRIMARY KEY", text)
    text = text.replace("DEFAULT SYSUTCDATETIME()", "DEFAULT CURRENT_TIMESTAMP")
    text = text.replace("CAST(GETDATE() AS DATE)", "date('now')")
    text = re.sub(r"(?<![A-Za-z0-9_'])N'", "'", text)
    return text

def body(fn, **params):
    src = (SQL / "04_functions_procedures.sql").read_text()
    m = re.search(rf"-- BODY {fn}\n(.*?)-- END BODY", src, re.S)
    b = m.group(1)
    for k, v in params.items():
        b = b.replace("@" + k, str(v))
    return to_sqlite(b)

con = sqlite3.connect(":memory:")
con.row_factory = sqlite3.Row
con.execute("PRAGMA foreign_keys = ON")
for f in ["01_schema.sql", "02_reference_data.sql", "03_views.sql", "05_seed_data.sql", "06_rebuild_balances_alerts.sql"]:
    con.executescript(to_sqlite((SQL / f).read_text(encoding="utf-8")))
fk = con.execute("PRAGMA foreign_key_check").fetchall()

results = []
def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))

def close(a, b, tol):
    if a is None or b is None:
        return a is None and b is None
    return abs(a - b) <= tol

check("Seed loads with foreign keys ON, 0 FK violations", len(fk) == 0, f"{len(fk)} violations")
cnt = {r[0]: r[1] for r in con.execute(
    "SELECT 'items', COUNT(*) FROM item UNION ALL SELECT 'orders', COUNT(*) FROM production_order "
    "UNION ALL SELECT 'logs', COUNT(*) FROM production_log UNION ALL SELECT 'tx', COUNT(*) FROM stock_transaction")}
check("Row counts (30 items, 110 orders)", cnt["items"] == 30 and cnt["orders"] == 110, str(cnt))

# R1
rows = con.execute("SELECT item_code, ledger_balance, stored_balance, mismatch_flag FROM v_item_balance").fetchall()
ref_bal = {r["item_code"]: r["balance"] for r in REF["rop"]}
check("R1 stored balance = ledger for all 30 items", all(r["mismatch_flag"] == 0 for r in rows))
check("R1 ledger balance = Python reference", all(close(r["ledger_balance"], ref_bal[r["item_code"]], 0.005) for r in rows))

# R2 / R15
rop = {r["item_code"]: r for r in con.execute("SELECT * FROM v_item_rop")}
d2 = max(abs(rop[r["item_code"]]["rop"] - r["rop"]) for r in REF["rop"])
check("R2 ROP vs reference (<= 0.01 units)", d2 <= 0.01, f"max diff {d2:.2e}")
de = max(abs(rop[r["item_code"]]["eoq"] - r["eoq"]) for r in REF["rop"] if r["eoq"] is not None)
check("R15 EOQ vs reference (<= 1 unit)", de <= 1, f"max diff {de:.2e}")

# R3 alerts after rebuild
alerts = sorted(r[0] for r in con.execute("SELECT item_code FROM v_open_alerts"))
exp = sorted(r["item_code"] for r in REF["rop"] if r["below_rop"])
check("R3 open alerts = items at/below ROP (reorder-controlled)", alerts == exp, f"{alerts}")

# R4
load = {(r["machine_code"], r["week_id"]): r for r in con.execute("SELECT * FROM v_machine_week_load")}
dl = max(abs(load[(r["machine"], r["week"])]["load_pct"] - r["load_pct"]) for r in REF["load"])
check("R4 load per machine-week vs reference (<= 1 pp)", dl <= 1, f"max diff {dl:.2e} pp")
fl = all(load[(r["machine"], r["week"])]["load_flag"] == r["flag"] for r in REF["load"])
check("R4 overload / warning flags match (20 machine-weeks)", fl,
      ", ".join(f"{k[0]}-W{k[1]} {v['load_pct']:.1f}% {v['load_flag']}" for k, v in load.items() if v["load_flag"] != "OK"))
top = [k for k, v in load.items() if v["is_most_loaded_in_week"] == 1 and k[1] == 4]
check("R4 most loaded machine in week 4 = M3", top == [("M3", 4)], str(top))
lp = {r["machine_code"]: r for r in con.execute(body("fn_load_period", week_from=1, week_to=4))}
dlp = max(abs(lp[r["machine"]]["load_pct"] - r["load_pct"]) for r in REF["load_period"])
bott = [k for k, v in lp.items() if v["is_bottleneck"] == 1]
exp_b = max(REF["load_period"], key=lambda r: r["load_pct"])["machine"]
check("R4 4-week load and bottleneck (fn_load_period)", dlp <= 1e-6 and bott == [exp_b], f"bottleneck {bott}")

# R5 machine-week
kw = {(r["machine_code"], r["week_id"]): r for r in con.execute("SELECT * FROM v_kpi_machine_week")}
worst = 0
for r in REF["kpi_machine_week"]:
    s = kw[(r["machine"], r["week"])]
    for a, b in [("availability", "availability"), ("performance", "performance"), ("quality", "quality"),
                 ("oee", "oee"), ("utilisation", "utilisation"), ("scrap_ratio", "scrap_ratio")]:
        if s[a] is None and r[b] is None:
            continue
        worst = max(worst, abs(s[a] - r[b]) * 100)
check("R5 OEE/A/P/Q/utilisation/scrap per machine-week (<= 0.5 pp)", worst <= 0.5, f"max diff {worst:.2e} pp")
kp = {r["machine_code"]: r for r in con.execute(body("fn_kpi_period_machine", week_from=1, week_to=4))}
worst = max(abs(kp[r["machine"]][k] - r[k]) * 100 for r in REF["kpi_period"]
            for k in ("availability", "performance", "quality", "oee", "utilisation", "scrap_ratio"))
check("R5 4-week KPIs per machine + plant (fn_kpi_period_machine)", worst <= 0.5, f"max diff {worst:.2e} pp")
pl = dict(con.execute(body("fn_kpi_period_plant", week_from=1, week_to=4)).fetchone())
check("R5 inventory turnover 4 weeks (<= 0.01 times)", close(pl["inventory_turnover"], REF["turnover_period"]["turnover"], 0.01),
      f"{pl['inventory_turnover']:.4f}")
check("R5 on-time delivery 4 weeks (<= 0.5 pp)", close(pl["on_time_delivery"] * 100, REF["otd_period"]["otd"] * 100, 0.5),
      f"{pl['orders_on_time']}/{pl['orders_due']}")
tw = {r["week_id"]: r for r in con.execute("SELECT * FROM v_inventory_week")}
check("R5 weekly turnover components match", all(
    close(tw[r["week"]]["consumption_value"] / ((tw[r["week"]]["opening_value"] + tw[r["week"]]["closing_value"]) / 2), r["turnover"], 0.01)
    for r in REF["turnover_week"]))
ow = {r["week_id"]: r for r in con.execute("SELECT * FROM v_otd_week")}
check("R5 weekly OTD components match", all(ow[r["week"]]["orders_due"] == r["orders_due"] and ow[r["week"]]["orders_on_time"] == r["on_time"]
                                            for r in REF["otd_week"]))
qf = sorted(r[0] for r in con.execute("SELECT order_no FROM v_order_quality WHERE quality_flag = 1"))
check("Rule Q quality flag (scrap > 5 %)", qf == sorted(REF["quality_flag_orders"]), str(qf))

# R18: remove one ideal cycle -> P and OEE must become NOT_COMPUTABLE, not 0
con.execute("SAVEPOINT r18")
m3 = con.execute("SELECT l.machine_id, o.product_item_id, cd.week_id FROM production_log l JOIN production_order o ON o.order_id=l.order_id "
                 "JOIN calendar_day cd ON cd.day_date=l.log_date LIMIT 1").fetchone()
con.execute("UPDATE routing SET ideal_cycle_minutes = NULL WHERE product_item_id=? AND machine_id=?", (m3[1], m3[0]))
r = con.execute("SELECT performance, oee, oee_status FROM v_kpi_machine_week WHERE machine_id=? AND week_id=?", (m3[0], m3[2])).fetchone()
check("R18 missing ideal cycle -> OEE NOT_COMPUTABLE (NULL, not 0)", r["oee"] is None and r["oee_status"] == "NOT_COMPUTABLE", dict(r))
con.execute("ROLLBACK TO r18"); con.execute("RELEASE r18")

# Rule M / C function
o = con.execute("SELECT product_item_id, machine_id FROM routing WHERE machine_id = 3 LIMIT 1").fetchone()
rc = dict(con.execute(body("fn_check_order_rules", product_item_id=o[0], machine_id=3, week_id=4, quantity=100)).fetchone())
check("Rules M/C: extra order on M3 week 4 is flagged OVERLOAD", rc["rule_c_flag"] == "OVERLOAD", f"load after {rc['load_after_pct']:.1f}%")
rc2 = dict(con.execute(body("fn_check_order_rules", product_item_id=o[0], machine_id=3, week_id=4, quantity=1000000)).fetchone())
check("Rules M/C: huge order fails rule M (material short)", rc2["rule_m_ok"] == 0, f"{rc2['materials_short']} materials short")

# R10 transitions
allowed = {(r[0], r[1]) for r in con.execute("SELECT from_status, to_status FROM order_status_transition")}
hist_bad = [r for r in con.execute("SELECT from_status, to_status FROM order_status_history") if (r[0], r[1]) not in allowed]
check("R10 every stored history step is an allowed transition", not hist_bad, f"{len(hist_bad)} illegal")
illegal = [("DELIVERED", "APPROVED"), ("CANCELLED", "RELEASED"), ("PENDING_DECISION", "RELEASED"), ("APPROVED", "DELIVERED")]
check("R10 sample illegal transitions are not in the allowed table", all(t not in allowed for t in illegal))
last = {r[0]: r[1] for r in con.execute(
    "SELECT h.order_id, h.to_status FROM order_status_history h WHERE h.history_id = "
    "(SELECT MAX(history_id) FROM order_status_history x WHERE x.order_id = h.order_id)")}
cur = {r[0]: r[1] for r in con.execute("SELECT order_id, status_code FROM production_order")}
check("R10 last history step = current status for all 110 orders", last == cur)

# R3 + R16 logic of sp_post_stock_transaction, emulated step by step
def post(item_id, kind, qty, date):
    d = con.execute("SELECT direction FROM stock_tx_kind WHERE tx_kind=?", (kind,)).fetchone()[0]
    con.execute("BEGIN")
    cur_ = con.execute("INSERT INTO stock_transaction (item_id, tx_kind, quantity, tx_date, created_by) VALUES (?,?,?,?,3)",
                       (item_id, kind, qty, date))
    tx = cur_.lastrowid
    n = con.execute("UPDATE item_stock SET balance = balance + ?, last_tx_id = ? WHERE item_id = ? AND balance + ? >= 0",
                    (d * qty, tx, item_id, d * qty)).rowcount
    if n == 0:
        con.execute("ROLLBACK"); return "rejected"
    bal = con.execute("SELECT balance FROM item_stock WHERE item_id=?", (item_id,)).fetchone()[0]
    rr = con.execute("SELECT r.rop, r.eoq FROM v_item_rop r JOIN item i ON i.item_id=r.item_id "
                     "WHERE r.item_id=? AND i.is_reorder_controlled=1", (item_id,)).fetchone()
    raised = 0
    if rr and rr[0] is not None:
        open_ = con.execute("SELECT 1 FROM reorder_alert WHERE item_id=? AND closed_at IS NULL", (item_id,)).fetchone()
        if bal <= rr[0] and not open_:
            con.execute("INSERT INTO reorder_alert (item_id, raised_by_tx_id, balance_at_raise, rop_at_raise, suggested_qty) "
                        "VALUES (?,?,?,?,?)", (item_id, tx, bal, rr[0], math.ceil(rr[1]))); raised = 1
        elif bal > rr[0]:
            con.execute("UPDATE reorder_alert SET closed_at=CURRENT_TIMESTAMP, closed_by_tx_id=? WHERE item_id=? AND closed_at IS NULL", (tx, item_id))
    con.execute("COMMIT")
    return raised
con.isolation_level = None
item = con.execute("SELECT s.item_id, s.balance, s.rop FROM v_stock_status s WHERE item_type='RAW' AND below_rop=0 ORDER BY item_id LIMIT 1").fetchone()
gap = item["balance"] - item["rop"]
seq = [post(item["item_id"], "ADJ_OUT", round(gap + 1, 2), "2026-11-29"),     # falls below ROP -> alert
       post(item["item_id"], "ADJ_OUT", 1, "2026-11-29"),                     # still below -> no second alert
       post(item["item_id"], "RECEIPT", round(gap + 50, 2), "2026-11-29"),    # recovers -> alert closed
       post(item["item_id"], "ADJ_OUT", round(gap + 60, 2), "2026-11-29")]    # below again -> new alert
n_alerts = con.execute("SELECT COUNT(*) FROM reorder_alert WHERE item_id=?", (item["item_id"],)).fetchone()[0]
check("R3 alert raised once, closed on recovery, raised again after a new drop", seq == [1, 0, 0, 1] and n_alerts == 2, f"{seq}, {n_alerts} alerts")
rej = post(item["item_id"], "ISSUE", 10**7, "2026-11-29")
check("R8 issue larger than stock is rejected, nothing saved", rej == "rejected")
# SQLite stores DECIMAL as binary float, so compare with a tolerance here (SQL Server DECIMAL is exact)
diff = con.execute("SELECT MAX(ABS(stored_balance - ledger_balance)) FROM v_item_balance").fetchone()[0]
check("R1 balance still equals ledger after the scripted transactions", diff < 1e-6, f"max diff {diff:.1e}")

ok = sum(1 for r in results if r[1])
print(f"{ok}/{len(results)} checks passed\n")
for n, passed, d in results:
    print(("PASS " if passed else "FAIL ") + n + (f"  [{d}]" if d else ""))
(ROOT / "reference" / "test_results.txt").write_text(
    f"{ok}/{len(results)} checks passed (SQLite logic test)\n\n" +
    "\n".join(("PASS " if p else "FAIL ") + n + (f"  [{d}]" if d else "") for n, p, d in results))
sys.exit(0 if ok == len(results) else 1)
