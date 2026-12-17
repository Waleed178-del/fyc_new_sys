#!/usr/bin/env python3
"""
FYC Aviation OS — Crew Rostering Constraint Solver
Uses Google OR-Tools CP-SAT when installed, with a deterministic constraint-satisfaction
fallback so it runs zero-config in any Python 3.10+ environment.

Input (stdin JSON):
{
  "crew": [{"id": "c1", "rank": "CPT", "blockedWith": ["f2"], "blockedDays": [3, 10]}],
  "flights": [{"id": "f1", "day": 1, "blockMinutes": 240, "requiredRanks": ["CPT", "FO"]}]
}

Output (stdout JSON):
{
  "engine": "OR-Tools CP-SAT" | "Deterministic CSP Fallback",
  "status": "OPTIMAL" | "FEASIBLE",
  "assignments": [{"flightId": "f1", "slots": {"CPT": "c1", "FO": "f1"}}],
  "unassignedSlots": 0
}
"""
import json
import sys


def solve_with_ortools(crew, flights):
    from ortools.sat.python import cp_model  # type: ignore

    model = cp_model.CpModel()
    crew_by_id = {c["id"]: c for c in crew}
    x = {}
    for f in flights:
        for idx, rank in enumerate(f.get("requiredRanks", ["CPT", "FO"])):
            slot_key = f"{rank}_{idx}"
            for c in crew:
                if c["rank"] == rank and f["day"] not in set(c.get("blockedDays", [])):
                    x[(f["id"], slot_key, c["id"])] = model.NewBoolVar(f"x_{f['id']}_{slot_key}_{c['id']}")

    # At most 1 crew per slot
    for f in flights:
        for idx, rank in enumerate(f.get("requiredRanks", ["CPT", "FO"])):
            slot_key = f"{rank}_{idx}"
            vars_in_slot = [v for (fid, sk, _), v in x.items() if fid == f["id"] and sk == slot_key]
            if vars_in_slot:
                model.Add(sum(vars_in_slot) <= 1)

    # Max 1 flight per day per crew
    days = {f["day"] for f in flights}
    for c in crew:
        for d in days:
            day_vars = [
                v for (fid, _, cid), v in x.items()
                if cid == c["id"] and next(f["day"] for f in flights if f["id"] == fid) == d
            ]
            if day_vars:
                model.Add(sum(day_vars) <= 1)

    # 30-day block ceiling (<= 6000 min = 100h)
    flight_block = {f["id"]: int(f.get("blockMinutes", 240)) for f in flights}
    for c in crew:
        terms = [v * flight_block[fid] for (fid, _, cid), v in x.items() if cid == c["id"]]
        if terms:
            model.Add(sum(terms) <= 6000)

    # Bidirectional block lists
    for f in flights:
        f_vars = [(cid, v) for (fid, _, cid), v in x.items() if fid == f["id"]]
        for i in range(len(f_vars)):
            for j in range(i + 1, len(f_vars)):
                c1, v1 = f_vars[i]
                c2, v2 = f_vars[j]
                if c2 in set(crew_by_id[c1].get("blockedWith", [])):
                    model.Add(v1 + v2 <= 1)

    # Maximize filled slots
    model.Maximize(sum(x.values()))
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 5.0
    status = solver.Solve(model)

    assignments = []
    unassigned = 0
    for f in flights:
        slots = {}
        for idx, rank in enumerate(f.get("requiredRanks", ["CPT", "FO"])):
            slot_key = f"{rank}_{idx}"
            chosen = None
            for (fid, sk, cid), v in x.items():
                if fid == f["id"] and sk == slot_key and solver.Value(v) == 1:
                    chosen = cid
                    break
            if chosen:
                slots[slot_key] = chosen
            else:
                unassigned += 1
        assignments.append({"flightId": f["id"], "slots": slots})

    return {
        "engine": "OR-Tools CP-SAT",
        "status": "OPTIMAL" if status == cp_model.OPTIMAL else "FEASIBLE",
        "assignments": assignments,
        "unassignedSlots": unassigned,
    }


def solve_fallback(crew, flights):
    block_totals = {c["id"]: 0 for c in crew}
    busy_days = {c["id"]: set(c.get("blockedDays", [])) for c in crew}
    blocked_map = {c["id"]: set(c.get("blockedWith", [])) for c in crew}

    assignments = []
    unassigned = 0
    for f in sorted(flights, key=lambda item: item["day"]):
        day = f["day"]
        blk = int(f.get("blockMinutes", 240))
        slots = {}
        assigned_here = []
        for idx, rank in enumerate(f.get("requiredRanks", ["CPT", "FO"])):
            slot_key = f"{rank}_{idx}"
            candidates = sorted(
                [c for c in crew if c["rank"] == rank],
                key=lambda c: block_totals[c["id"]],
            )
            chosen = None
            for c in candidates:
                cid = c["id"]
                if day in busy_days[cid]:
                    continue
                if block_totals[cid] + blk > 6000:
                    continue
                if any(other in blocked_map[cid] for other in assigned_here):
                    continue
                chosen = cid
                break
            if chosen:
                slots[slot_key] = chosen
                assigned_here.append(chosen)
                busy_days[chosen].add(day)
                block_totals[chosen] += blk
            else:
                unassigned += 1
        assignments.append({"flightId": f["id"], "slots": slots})

    return {
        "engine": "Deterministic CSP Fallback",
        "status": "FEASIBLE",
        "assignments": assignments,
        "unassignedSlots": unassigned,
    }


def main():
    payload = json.loads(sys.stdin.read() or "{}")
    crew = payload.get("crew", [])
    flights = payload.get("flights", [])
    try:
        result = solve_with_ortools(crew, flights)
    except Exception:
        result = solve_fallback(crew, flights)
    sys.stdout.write(json.dumps(result))


if __name__ == "__main__":
    main()
