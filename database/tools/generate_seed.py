"""
Team 32 ERP-lite - synthetic dataset + independent IE reference calculations.

Writes
  sql/05_seed_data.sql          INSERT statements (SQL Server syntax, explicit IDs)
  reference/reference_calculations.xlsx   expected values computed in Python,
                                          independently of the SQL views (F12)
  reference/reference.json      same numbers for the automatic test
Dataset (A2 §6.1): 30 items (20 raw, 10 finished), 5 machines, 4 weeks,
two 8-hour shifts on 5 days (80 h per machine-week), 0-6 h planned downtime,
110 orders, production logs on every machine-day. Fixed seed -> reproducible.
"""
import json, math, random, datetime as dt
from collections import defaultdict
from pathlib import Path

SEED = 32
rng = random.Random(SEED)
ROOT = Path(__file__).resolve().parents[1]
(ROOT / "reference").mkdir(exist_ok=True)

D0 = dt.date(2026, 11, 2)                       # Monday of week 1
WEEKS = [(w + 1, D0 + dt.timedelta(days=7 * w), D0 + dt.timedelta(days=7 * w + 6)) for w in range(4)]
DAYS = [D0 + dt.timedelta(days=i) for i in range(28)]
OPEN_DATE = D0 - dt.timedelta(days=1)          # opening balances on Sunday 1 Nov
AS_OF = DAYS[-1]                                # data end: Sunday 29 Nov 2026
def week_of(d): return (d - D0).days // 7 + 1
def workdays(w): return [d for d in DAYS if week_of(d) == w and d.weekday() < 5]

# ------------------------------------------------------------------ users
users = [(1, "manager", "Plant Manager", "MANAGER"), (2, "planner", "Production Planner", "PLANNER"),
         (3, "clerk", "Warehouse Clerk", "CLERK"), (4, "supervisor", "Shift Supervisor", "SUPERVISOR")]
U_MAN, U_PLAN, U_CLERK, U_SUP = 1, 2, 3, 4

# ------------------------------------------------------------------ machines
machines = [(1, "M1", "CNC lathe"), (2, "M2", "CNC milling centre"), (3, "M3", "Hydraulic press"),
            (4, "M4", "Injection moulding machine"), (5, "M5", "Assembly cell")]

# ------------------------------------------------------------------ items
raw_names = ["Steel bar 20 mm", "Steel sheet 2 mm", "Aluminium profile", "Brass rod", "PP granulate",
             "ABS granulate", "Rubber seal", "M6 bolt", "M8 nut", "Spring", "Bearing 6204", "Copper wire",
             "Paint (grey)", "Cardboard box", "Label roll", "Plastic film", "Washer M6", "Rivet", "Gasket", "Hinge"]
items = []   # dict per item
for k, nm in enumerate(raw_names, start=1):
    items.append(dict(item_id=k, item_code=f"RM{k:03d}", item_name=nm, item_type="RAW",
                      unit="kg" if k in (1, 2, 3, 4, 5, 6, 12, 13) else "pcs",
                      unit_cost=round(rng.uniform(2, 60), 2), lead_time_days=rng.choice([3, 4, 5, 7, 7, 10]),
                      service_level=rng.choice([0.95, 0.95, 0.95, 0.90, 0.99]),
                      order_cost=rng.choice([150, 200, 250, 300]), holding_cost_rate=0.25, ctrl=True))
fg_names = ["Shaft assembly", "Mounting bracket", "Pump housing", "Valve body", "Plastic cover",
            "Control knob", "Gear unit", "Hinge set", "Motor flange", "Cable reel"]
for k, nm in enumerate(fg_names, start=21):
    items.append(dict(item_id=k, item_code=f"FG{k-20:03d}", item_name=nm, item_type="FINISHED", unit="pcs",
                      unit_cost=round(rng.uniform(40, 250), 2), lead_time_days=rng.choice([5, 7, 7, 10]),
                      service_level=0.95, order_cost=rng.choice([300, 400, 500]), holding_cost_rate=0.25, ctrl=False))
item_by_id = {i["item_id"]: i for i in items}
RAW = [i["item_id"] for i in items if i["item_type"] == "RAW"]
FG = [i["item_id"] for i in items if i["item_type"] == "FINISHED"]

# routing: each product on 1-2 machines; every machine has >= 3 products
routing = {}   # (product, machine) -> dict
prim = {fg: ((n % 5) + 1) for n, fg in enumerate(FG)}         # primary machine, 2 products each
for n, fg in enumerate(FG):
    ms = [prim[fg]]
    alt = ((n + 2) % 5) + 1
    ms.append(alt)
    for m in ms:
        ideal = round(rng.uniform(0.8, 2.4), 3)
        routing[(fg, m)] = dict(ideal=ideal, std=round(ideal * rng.uniform(1.10, 1.20), 3),
                                setup=rng.choice([20, 30, 30, 40, 45]))
# one routing with unknown ideal cycle on a machine never used in logs -> shows R18 handling elsewhere
bom = {}
for fg in FG:
    for rm in rng.sample(RAW, rng.choice([2, 3, 3])):
        bom[(fg, rm)] = round(rng.uniform(0.05, 1.5), 3)
# make sure every raw material is used
for rm in RAW:
    if not any(k[1] == rm for k in bom):
        bom[(rng.choice(FG), rm)] = round(rng.uniform(0.05, 0.8), 3)

# ------------------------------------------------------------------ capacity
capacity = {}
for m, _, _ in machines:
    for w, _, _ in WEEKS:
        capacity[(m, w)] = dict(sched=80.0, down=float(rng.randint(0, 6)))

# ------------------------------------------------------------------ orders
target = {}
for m, _, _ in machines:
    for w, _, _ in WEEKS:
        target[(m, w)] = rng.uniform(0.55, 0.84)
target[(3, 4)] = 1.06            # the bottleneck week (one overload, as in A2 Fig. 6.1)
target[(3, 2)] = 0.92            # a warning week
counts = {(m, w): 5 for m in range(1, 6) for w in range(1, 5)}
counts[(3, 4)] = 7                                   # 7 orders in the bottleneck week (as in A2)
for key in rng.sample([k for k in sorted(counts) if k != (3, 4)], 2):
    counts[key] = 6
# total so far 104 load-carrying orders; + 6 that do not carry load = 110
orders = []
oid = 0
for (m, w), n in sorted(counts.items()):
    avail = capacity[(m, w)]["sched"] - capacity[(m, w)]["down"]
    hours = avail * target[(m, w)]
    prods = [fg for (fg, mm) in routing if mm == m]
    weights = [rng.uniform(0.6, 1.4) for _ in range(n)]
    for k in range(n):
        fg = rng.choice(prods)
        r = routing[(fg, m)]
        h = hours * weights[k] / sum(weights)
        qty = max(20, round(((h * 60 - r["setup"]) / r["std"]) / 10) * 10)
        oid += 1
        fri = workdays(w)[-1]
        orders.append(dict(order_id=oid, order_no=f"PO-{oid:04d}", product=fg, machine=m, week=w, qty=float(qty),
                           due=fri + dt.timedelta(days=rng.choice([1, 2, 3, 4, 7, 10])), status=None,
                           delivered=None, carries_load=True))
# 6 orders that do not carry load
for st in ["CANCELLED", "CANCELLED", "CANCELLED", "ON_HOLD", "ON_HOLD", "PENDING_DECISION"]:
    m = rng.randint(1, 5); w = rng.randint(2, 4)
    fg = rng.choice([fg for (fg, mm) in routing if mm == m])
    oid += 1
    orders.append(dict(order_id=oid, order_no=f"PO-{oid:04d}", product=fg, machine=m, week=w,
                       qty=float(rng.randint(10, 40) * 10), due=workdays(w)[-1] + dt.timedelta(days=rng.choice([0, 3, 7])),
                       status=st, delivered=None, carries_load=False))
assert len(orders) == 110

# statuses for load-carrying orders
m3w4 = [o for o in orders if o["machine"] == 3 and o["week"] == 4 and o["carries_load"]]
manager_approved = m3w4[-1]["order_id"]           # approved by the manager despite the overload flag
for o in orders:
    if not o["carries_load"]:
        continue
    w = o["week"]
    if w <= 2:
        o["status"] = "DELIVERED"
    elif w == 3:
        o["status"] = rng.choice(["DELIVERED"] * 4 + ["IN_STOCK"])
    else:
        o["status"] = rng.choice(["IN_STOCK", "IN_PRODUCTION", "IN_PRODUCTION", "RELEASED", "DELIVERED"])
for o in orders:
    if o["order_id"] == manager_approved:
        o["status"] = "APPROVED"

# ------------------------------------------------------------------ production logs
logs = []
lid = 0
order_by_id = {o["order_id"]: o for o in orders}
produced = defaultdict(lambda: dict(total=0.0, good=0.0, last=None))
quality_bad_order = None
for (m, w) in sorted(counts):
    cap = capacity[(m, w)]
    shifts = [(d, s) for d in workdays(w) for s in (1, 2)]
    shift_cap = (cap["sched"] - cap["down"]) * 60 / len(shifts)      # minutes per shift
    todo = []
    for o in orders:
        if o["machine"] == m and o["week"] == w and o["status"] in ("IN_PRODUCTION", "IN_STOCK", "DELIVERED"):
            r = routing[(o["product"], m)]
            scrap = rng.uniform(0.01, 0.04)
            if quality_bad_order is None and w == 2 and m == 2:
                scrap, quality_bad_order = 0.07, o["order_id"]           # one order breaks rule Q (> 5 %)
            frac = 1.0 if o["status"] != "IN_PRODUCTION" else 0.6
            good = round(o["qty"] * frac)
            total = math.ceil(good / (1 - scrap))
            perf = rng.uniform(0.86, 0.95)
            run = total * r["ideal"] / perf
            todo.append(dict(o=o, total=total, good=good, run=run, setup=r["setup"]))
    need = sum(t["run"] + t["setup"] for t in todo)
    per_shift = min(shift_cap * 0.97, need / len(shifts) * 1.0001) if need else 0
    si, left = 0, per_shift
    for t in todo:
        rem_run, rem_tot, rem_good, setup_left = t["run"], t["total"], t["good"], t["setup"]
        while rem_run > 1e-6 and si < len(shifts):
            use_setup = min(setup_left, left)
            setup_left -= use_setup; left -= use_setup
            use_run = min(rem_run, left)
            if use_run <= 1e-6 and use_setup <= 1e-6:
                si += 1; left = per_shift; continue
            share = use_run / t["run"]
            tot_u = rem_tot if use_run >= rem_run - 1e-6 else round(t["total"] * share)
            good_u = (min(rem_good, rem_tot) if use_run >= rem_run - 1e-6
                      else min(tot_u, rem_good, math.floor(tot_u * t["good"] / t["total"])))
            d, s = shifts[si]
            lid += 1
            logs.append(dict(log_id=lid, order_id=t["o"]["order_id"], machine=m, date=d, shift=s,
                             run=round(use_run, 2), setup=round(use_setup, 2),
                             udt=float(rng.choice([0, 0, 0, 5, 10, 15])), total=float(tot_u), good=float(good_u)))
            rem_run -= use_run; rem_tot -= tot_u; rem_good -= good_u; left -= use_run
            if left <= 1e-6:
                si += 1; left = per_shift
        p = produced[t["o"]["order_id"]]
        p["total"] = sum(l["total"] for l in logs if l["order_id"] == t["o"]["order_id"])
        p["good"] = sum(l["good"] for l in logs if l["order_id"] == t["o"]["order_id"])
        p["last"] = max(l["date"] for l in logs if l["order_id"] == t["o"]["order_id"])

# delivery dates
for o in orders:
    if o["status"] == "DELIVERED":
        last = produced[o["order_id"]]["last"]
        on_time = rng.random() < 0.85
        d = o["due"] - dt.timedelta(days=rng.randint(0, 3)) if on_time else o["due"] + dt.timedelta(days=rng.randint(1, 5))
        d = max(d, last + dt.timedelta(days=1))
        if d > AS_OF:                      # cannot deliver after the end of the data
            o["status"] = "IN_STOCK"
        else:
            o["delivered"] = d

# ------------------------------------------------------------------ stock ledger
tx = []
txid = 0
def add_tx(item, kind, qty, date, order=None, rev=None, note=None, user=U_CLERK):
    global txid
    txid += 1
    tx.append(dict(tx_id=txid, item=item, kind=kind, qty=round(float(qty), 2), date=date, order=order, rev=rev,
                   note=note, user=user))
    return txid
SIGN = dict(OPEN=1, RECEIPT=1, ISSUE=-1, FG_RECEIPT=1, DELIVERY=-1, ADJ_IN=1, ADJ_OUT=-1, REV_IN=1, REV_OUT=-1)
CONS = dict(ISSUE=1, DELIVERY=1)

# material need per release date
release_date = {}
for o in orders:
    if o["status"] in ("RELEASED", "IN_PRODUCTION", "IN_STOCK", "DELIVERED"):
        release_date[o["order_id"]] = workdays(o["week"])[0]
usage = defaultdict(float)
for o in orders:
    if o["order_id"] in release_date:
        for (fg, rm), q in bom.items():
            if fg == o["product"]:
                usage[rm] += o["qty"] * q
bal = defaultdict(float)
for rm in RAW:
    q = round(usage[rm] / 28 * rng.uniform(9, 16), 0) + 10       # ~ 1.5-2 weeks of usage
    add_tx(rm, "OPEN", q, OPEN_DATE, note="Opening balance"); bal[rm] += q
for fg in FG:
    q = float(rng.choice([0, 0, 20, 50, 100]))
    if q:
        add_tx(fg, "OPEN", q, OPEN_DATE, note="Opening balance"); bal[fg] += q

pending = defaultdict(list)     # date -> [(item, qty)]
on_order = set()
for d in DAYS:
    for (it, q) in pending.pop(d, []):
        add_tx(it, "RECEIPT", q, d, note="Supplier delivery"); bal[it] += q; on_order.discard(it)
    # releases: issue materials
    for o in orders:
        if release_date.get(o["order_id"]) == d:
            for (fg, rm), qpu in sorted(bom.items()):
                if fg != o["product"]:
                    continue
                need = round(o["qty"] * qpu, 2)
                if bal[rm] < need:            # expedited receipt so that stock never goes negative
                    q = math.ceil(need - bal[rm] + usage[rm] / 4)
                    add_tx(rm, "RECEIPT", q, d, note="Expedited delivery"); bal[rm] += q
                add_tx(rm, "ISSUE", need, d, order=o["order_id"], note=f"Release {o['order_no']}"); bal[rm] -= need
    # finished-goods receipts and deliveries
    for o in orders:
        p = produced.get(o["order_id"])
        if p and o["status"] in ("IN_STOCK", "DELIVERED") and p["last"] == d:
            add_tx(o["product"], "FG_RECEIPT", p["good"], d, order=o["order_id"], note=f"FG receipt {o['order_no']}")
            bal[o["product"]] += p["good"]
        if o["delivered"] == d:
            shipped = produced[o["order_id"]]["good"]          # ship the good units produced
            add_tx(o["product"], "DELIVERY", shipped, d, order=o["order_id"], note=f"Shipment {o['order_no']}")
            bal[o["product"]] -= shipped
    # planner's replenishment rule used to create the history (independent of the system's ROP):
    # reorder when stock < usage over lead time + 1 week buffer; order 3 weeks of usage
    for rm in RAW:
        daily = usage[rm] / 28
        if rm not in on_order and bal[rm] < daily * (item_by_id[rm]["lead_time_days"] + 7):
            arr = min(d + dt.timedelta(days=int(item_by_id[rm]["lead_time_days"])), AS_OF)
            pending[arr].append((rm, float(math.ceil(daily * 21))))
            on_order.add(rm)
# a count correction and a mistaken issue that is reversed (exercise R1 / consumption netting)
add_tx(5, "ADJ_OUT", 3, dt.date(2026, 11, 13), note="Cycle count correction")
bad = add_tx(8, "ISSUE", 40, dt.date(2026, 11, 18), note="Entered on the wrong item")
add_tx(8, "REV_IN", 40, dt.date(2026, 11, 18), rev=bad, note=f"Reversal of tx {bad}")
for t in tx[-3:]:
    bal[t["item"]] += SIGN[t["kind"]] * t["qty"]
assert all(v >= -1e-9 for v in bal.values()), "negative stock in generated data"

# ------------------------------------------------------------------ status history
hist = []
hid = 0
def h(order, fr, to, user, when, reason=None):
    global hid
    hid += 1
    hist.append(dict(history_id=hid, order=order, fr=fr, to=to, user=user,
                     at=dt.datetime.combine(when, dt.time(9, 0)) + dt.timedelta(minutes=hid), reason=reason))
for o in orders:
    created = workdays(o["week"])[0] - dt.timedelta(days=7)
    o["created_at"] = dt.datetime.combine(created, dt.time(8, 30))
    oid_ = o["order_id"]
    if o["status"] in ("CANCELLED", "ON_HOLD", "PENDING_DECISION"):
        h(oid_, None, "PENDING_DECISION", U_PLAN, created)
        if o["status"] == "CANCELLED":
            h(oid_, "PENDING_DECISION", "CANCELLED", U_MAN, created + dt.timedelta(days=1), "Customer withdrew the order")
        elif o["status"] == "ON_HOLD":
            h(oid_, "PENDING_DECISION", "ON_HOLD", U_MAN, created + dt.timedelta(days=1), "Material short; waiting for supplier delivery")
        continue
    if oid_ == manager_approved:
        h(oid_, None, "PENDING_DECISION", U_PLAN, created)
        h(oid_, "PENDING_DECISION", "APPROVED", U_MAN, created + dt.timedelta(days=1),
          "Rule C overload accepted: urgent customer order, overtime planned")
        continue
    h(oid_, None, "APPROVED", U_PLAN, created)
    if oid_ in release_date:
        h(oid_, "APPROVED", "RELEASED", U_PLAN, release_date[oid_])
    p = produced.get(oid_)
    if p and p["last"]:
        first = min(l["date"] for l in logs if l["order_id"] == oid_)
        h(oid_, "RELEASED", "IN_PRODUCTION", U_SUP, first)
        if o["status"] in ("IN_STOCK", "DELIVERED"):
            h(oid_, "IN_PRODUCTION", "IN_STOCK", U_CLERK, p["last"])
        if o["status"] == "DELIVERED":
            h(oid_, "IN_STOCK", "DELIVERED", U_CLERK, o["delivered"])

# ================================================================== write SQL
def q(v):
    if v is None: return "NULL"
    if isinstance(v, bool): return "1" if v else "0"
    if isinstance(v, (int, float)): return repr(v) if isinstance(v, float) else str(v)
    if isinstance(v, dt.datetime): return f"'{v:%Y-%m-%d %H:%M:%S}'"
    if isinstance(v, dt.date): return f"'{v:%Y-%m-%d}'"
    return "N'" + str(v).replace("'", "''") + "'"
out = ["/* =====================================================================",
       "   05_seed_data.sql - synthetic test dataset (generated by tools/generate_seed.py, seed 32)",
       "   30 items, 5 machines, 4 weeks (2-29 Nov 2026), 110 orders, production logs, stock ledger.",
       "   Run AFTER 01-04. Then run 06_rebuild_balances_alerts.sql.",
       "   Users have a locked placeholder hash: set real passwords through the back-end (R17).",
       "   ===================================================================== */", ""]
def insert(table, cols, rows, identity=False):
    if identity: out.append(f"SET IDENTITY_INSERT {table} ON;")
    for k in range(0, len(rows), 500):
        out.append(f"INSERT INTO {table} ({', '.join(cols)}) VALUES")
        out.append(",\n".join("  (" + ", ".join(q(v) for v in r) + ")" for r in rows[k:k + 500]) + ";")
    if identity: out.append(f"SET IDENTITY_INSERT {table} OFF;")
    out.append("")
insert("app_user", ["user_id", "username", "full_name", "role_code", "password_hash"],
       [(u[0], u[1], u[2], u[3], "!LOCKED-set-by-backend") for u in users], identity=True)
insert("planning_week", ["week_id", "week_label", "start_date", "end_date"],
       [(w, f"2026-W{s.isocalendar()[1]:02d}", s, e) for w, s, e in WEEKS])
insert("calendar_day", ["day_date", "day_index", "week_id", "is_workday"],
       [(d, k + 1, week_of(d), d.weekday() < 5) for k, d in enumerate(DAYS)])
insert("item", ["item_id", "item_code", "item_name", "item_type", "unit", "unit_cost", "lead_time_days",
                "service_level", "order_cost", "holding_cost_rate", "is_reorder_controlled"],
       [(i["item_id"], i["item_code"], i["item_name"], i["item_type"], i["unit"], i["unit_cost"],
         float(i["lead_time_days"]), i["service_level"], float(i["order_cost"]), i["holding_cost_rate"], i["ctrl"]) for i in items],
       identity=True)
insert("machine", ["machine_id", "machine_code", "machine_name"], machines, identity=True)
insert("routing", ["product_item_id", "machine_id", "std_minutes_per_unit", "ideal_cycle_minutes", "setup_minutes_per_order"],
       [(fg, m, r["std"], r["ideal"], float(r["setup"])) for (fg, m), r in sorted(routing.items())])
insert("bom", ["product_item_id", "material_item_id", "qty_per_unit"], [(fg, rm, v) for (fg, rm), v in sorted(bom.items())])
insert("machine_week_capacity", ["machine_id", "week_id", "scheduled_hours", "planned_downtime_hours"],
       [(m, w, c["sched"], c["down"]) for (m, w), c in sorted(capacity.items())])
insert("production_order", ["order_id", "order_no", "product_item_id", "machine_id", "planned_week_id", "quantity",
                            "due_date", "status_code", "delivered_date", "created_by", "created_at"],
       [(o["order_id"], o["order_no"], o["product"], o["machine"], o["week"], o["qty"], o["due"], o["status"],
         o["delivered"], U_PLAN, o["created_at"]) for o in orders], identity=True)
insert("order_status_history", ["history_id", "order_id", "from_status", "to_status", "changed_by", "changed_at", "reason"],
       [(x["history_id"], x["order"], x["fr"], x["to"], x["user"], x["at"], x["reason"]) for x in hist], identity=True)
insert("stock_transaction", ["tx_id", "item_id", "tx_kind", "quantity", "tx_date", "order_id", "reversal_of_tx_id", "note", "created_by"],
       [(t["tx_id"], t["item"], t["kind"], t["qty"], t["date"], t["order"], t["rev"], t["note"], t["user"]) for t in tx],
       identity=True)
insert("production_log", ["log_id", "order_id", "machine_id", "log_date", "shift_no", "run_minutes", "setup_minutes",
                          "unplanned_downtime_minutes", "total_units", "good_units", "logged_by"],
       [(l["log_id"], l["order_id"], l["machine"], l["date"], l["shift"], l["run"], l["setup"], l["udt"], l["total"],
         l["good"], U_SUP) for l in logs], identity=True)
(ROOT / "sql" / "05_seed_data.sql").write_text("\n".join(out), encoding="utf-8")

# ================================================================== independent reference (F12)
R = {}
# balances (R1)
ledger = defaultdict(float)
for t in tx:
    ledger[t["item"]] += SIGN[t["kind"]] * t["qty"]
# ROP / EOQ (R2, R15): window = 28 calendar days up to AS_OF, zero-demand days included
cons_day = defaultdict(float)
kind_of = {t["tx_id"]: t["kind"] for t in tx}
for t in tx:
    c = t["qty"] if t["kind"] in CONS else (-t["qty"] if t["rev"] and kind_of[t["rev"]] in CONS else 0)
    cons_day[(t["item"], t["date"])] += c
z = {0.90: 1.28, 0.95: 1.65, 0.975: 1.96, 0.99: 2.33}
rop_rows = []
for i in items:
    xs = [cons_day[(i["item_id"], d)] for d in DAYS]
    n = len(xs); mean = sum(xs) / n
    sd = math.sqrt(sum((x - mean) ** 2 for x in xs) / (n - 1))
    L = i["lead_time_days"]; zz = z[i["service_level"]]
    rop = mean * L + zz * sd * math.sqrt(L)
    H = i["unit_cost"] * i["holding_cost_rate"]; D = mean * 365
    eoq = math.sqrt(2 * D * i["order_cost"] / H) if mean > 0 else None
    rop_rows.append(dict(item_code=i["item_code"], item_type=i["item_type"], balance=round(ledger[i["item_id"]], 2),
                         d_bar=mean, sigma_d=sd, L=L, z=zz, rop=rop, eoq=eoq,
                         below_rop=int(i["ctrl"] and ledger[i["item_id"]] <= rop)))
R["rop"] = rop_rows
# load (R4)
req = defaultdict(float)
for o in orders:
    if o["status"] not in ("CANCELLED", "ON_HOLD", "PENDING_DECISION"):
        r = routing[(o["product"], o["machine"])]
        req[(o["machine"], o["week"])] += (o["qty"] * r["std"] + r["setup"]) / 60
load_rows = []
for (m, w), c in sorted(capacity.items()):
    av = c["sched"] - c["down"]
    load_rows.append(dict(machine=f"M{m}", week=w, required_h=req[(m, w)], available_h=av, load_pct=100 * req[(m, w)] / av,
                          flag="OVERLOAD" if 100 * req[(m, w)] / av > 100 else ("WARNING" if 100 * req[(m, w)] / av >= 85 else "OK")))
R["load"] = load_rows
per = []
for m in range(1, 6):
    rq = sum(req[(m, w)] for w in range(1, 5)); av = sum(capacity[(m, w)]["sched"] - capacity[(m, w)]["down"] for w in range(1, 5))
    per.append(dict(machine=f"M{m}", required_h=rq, available_h=av, load_pct=100 * rq / av))
R["load_period"] = per
# OEE etc (R5)
def kpi(filter_m=None, weeks=(1, 2, 3, 4)):
    planned = sum((capacity[(m, w)]["sched"] - capacity[(m, w)]["down"]) * 60 for (m, w) in capacity
                  if w in weeks and (filter_m is None or m == filter_m))
    ls = [l for l in logs if week_of(l["date"]) in weeks and (filter_m is None or l["machine"] == filter_m)]
    run = sum(l["run"] for l in ls); occ = sum(l["run"] + l["setup"] for l in ls)
    ideal = sum(routing[(order_by_id[l["order_id"]]["product"], l["machine"])]["ideal"] * l["total"] for l in ls)
    tot = sum(l["total"] for l in ls); good = sum(l["good"] for l in ls)
    A = run / planned; P = ideal / run if run else None; Qy = good / tot if tot else None
    return dict(planned_min=planned, run_min=run, availability=A, performance=P, quality=Qy,
                oee=A * P * Qy if run else 0.0, utilisation=occ / planned, scrap_ratio=(tot - good) / tot if tot else None)
R["kpi_machine_week"] = [dict(machine=f"M{m}", week=w, **kpi(m, (w,))) for m in range(1, 6) for w in range(1, 5)]
R["kpi_period"] = [dict(machine=f"M{m}", **kpi(m)) for m in range(1, 6)] + [dict(machine="PLANT", **kpi())]
# inventory turnover (RAW, standard cost)
def inv_value(upto, strict):
    return sum(SIGN[t["kind"]] * t["qty"] * item_by_id[t["item"]]["unit_cost"] for t in tx
               if item_by_id[t["item"]]["item_type"] == "RAW" and ((t["date"] < upto) if strict else (t["date"] <= upto)))
def cons_value(a, b):
    return sum(cons_day[(i, d)] * item_by_id[i]["unit_cost"] for (i, d) in cons_day
               if item_by_id[i]["item_type"] == "RAW" and a <= d <= b)
turn = []
for w, s, e in WEEKS:
    o_, c_, cv = inv_value(s, True), inv_value(e, False), cons_value(s, e)
    turn.append(dict(week=w, opening_value=o_, closing_value=c_, consumption_value=cv, turnover=cv / ((o_ + c_) / 2)))
o_, c_, cv = inv_value(WEEKS[0][1], True), inv_value(WEEKS[-1][2], False), cons_value(WEEKS[0][1], WEEKS[-1][2])
R["turnover_week"] = turn
R["turnover_period"] = dict(opening_value=o_, closing_value=c_, consumption_value=cv, turnover=cv / ((o_ + c_) / 2))
# OTD
otd = []
for w, s, e in WEEKS:
    due = [o for o in orders if s <= o["due"] <= e and o["status"] != "CANCELLED"]
    ok = [o for o in due if o["status"] == "DELIVERED" and o["delivered"] <= o["due"]]
    otd.append(dict(week=w, orders_due=len(due), on_time=len(ok), otd=len(ok) / len(due) if due else None))
R["otd_week"] = otd
due = sum(x["orders_due"] for x in otd); ok = sum(x["on_time"] for x in otd)
R["otd_period"] = dict(orders_due=due, on_time=ok, otd=ok / due)
R["quality_flag_orders"] = [o["order_no"] for o in orders
                            if produced.get(o["order_id"]) and produced[o["order_id"]]["total"]
                            and (produced[o["order_id"]]["total"] - produced[o["order_id"]]["good"]) / produced[o["order_id"]]["total"] > 0.05]
R["counts"] = dict(items=len(items), machines=len(machines), orders=len(orders), logs=len(logs), tx=len(tx),
                   machine_days=len({(l["machine"], l["date"]) for l in logs}), history=len(hist),
                   status=dict((s, sum(1 for o in orders if o["status"] == s)) for s in sorted({o["status"] for o in orders})))
(ROOT / "reference" / "reference.json").write_text(json.dumps(R, indent=1, default=str))

# workbook for the report / for Okan's hand checks
from openpyxl import Workbook
from openpyxl.styles import Font
wb = Workbook(); first = True
def sheet(name, rows, note):
    global first
    ws = wb.active if first else wb.create_sheet()
    first = False
    ws.title = name
    ws.append([note]); ws["A1"].font = Font(italic=True)
    if isinstance(rows, dict): rows = [rows]
    cols = list(rows[0].keys())
    ws.append(cols)
    for c in ws[2]: c.font = Font(bold=True)
    for r in rows:
        ws.append([round(v, 6) if isinstance(v, float) else v for v in r.values()])
    for col in ws.columns:
        ws.column_dimensions[col[1].column_letter].width = max(12, max(len(str(c.value or "")) for c in col[1:]) + 2)
sheet("ROP_EOQ", rop_rows, "R2/R15: ROP = d*L + z*sd*sqrt(L); EOQ = sqrt(2DS/H); window 2-29 Nov 2026 (28 days, zero days included)")
sheet("Load_week", load_rows, "R4: load = required h / (scheduled - planned downtime)")
sheet("Load_period", per, "R4: 4-week load per machine (sum of hours, divided once)")
sheet("KPI_machine_week", R["kpi_machine_week"], "R5: A = run/planned; P = ideal*total/run; Q = good/total; utilisation = (run+setup)/planned")
sheet("KPI_period", R["kpi_period"], "R5: weeks 1-4 combined")
sheet("Turnover", turn + [dict(week="1-4", **R["turnover_period"])], "R5: consumption value / ((opening+closing)/2), RAW items at standard cost")
sheet("OTD", otd + [dict(week="1-4", **R["otd_period"])], "R5: delivered on/before due / orders due (cancelled excluded)")
wb.save(ROOT / "reference" / "reference_calculations.xlsx")
print(json.dumps(R["counts"]))
print("most loaded:", max(load_rows, key=lambda r: r["load_pct"]))
print("plant:", R["kpi_period"][-1]); print("otd:", R["otd_period"]); print("turnover:", R["turnover_period"]["turnover"])
print("quality flag:", R["quality_flag_orders"]); print("below ROP:", [r["item_code"] for r in rop_rows if r["below_rop"]])
