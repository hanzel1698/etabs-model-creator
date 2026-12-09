"""
Required steel from ETABS concrete beam design, picked at End-I / Middle / End-J exactly as Framing Plan
Generator's get_concrete_design_results does (etabs_grid_query.py:191). Pure: no COM, so it is testable
anywhere; bridge.do_beam_design does the ETABS calls. Areas come in m² (kN-m units) and go out in mm²
(shear: mm²/m).
"""

FLEX_TABLE = "Concrete Beam Flexure Envelope - IS 456"
SHEAR_TABLE = "Concrete Beam Shear Envelope - IS 456"
ZERO_RESULTS = "Zero Results obtained. Please check if model is designed and retry after performing design"
KEYS = ("TopArea_i", "TopArea_mid", "TopArea_j", "BotArea_i", "BotArea_mid", "BotArea_j",
        "ShearArea_i", "ShearArea_mid", "ShearArea_j")


def pick_table(avail, exact, prefix):
    if exact in avail:
        return exact
    return next((k for k in avail if k.startswith(prefix)), None)


def _flex_fields(fields):
    u = loc = top = bot = -1
    for idx, fld in enumerate(fields):  # last match wins, as in FPG
        f = fld.lower()
        if "unique" in f:
            u = idx
        elif "location" in f or f == "loc":
            loc = idx
        elif "top" in f:
            top = idx
        elif "bot" in f:
            bot = idx
    return u, loc, top, bot


def _shear_fields(fields):
    at = -1
    for idx, fld in enumerate(fields):
        f = fld.lower()
        if "vrebar" in f or "at (mm2/m)" in f or "av/s" in f:
            at = idx
            break
    if at == -1:
        at = next((i for i, fld in enumerate(fields) if fld.lower() in
                   ("at", "asv", "av", "asv/s", "av/s", "shear at", "shear asv", "shear av")), -1)
    if at == -1:
        for idx, fld in enumerate(fields):
            f = fld.lower()
            if any(x in f for x in ("unique", "location", "status", "ratio", "torsion", "force", "shear force")):
                continue
            if "at" in f or "asv" in f or "av" in f or "shear" in f:
                at = idx
                break
    u = loc = -1
    for idx, fld in enumerate(fields):
        f = fld.lower()
        if "unique" in f:
            u = idx
        elif "location" in f or f == "loc":
            loc = idx
    return u, loc, at


def _parse(fields, rows, idx, value):
    """{unique name: {LOCATION: value}}; rows are lists in field order."""
    out = {}
    if -1 in idx:
        return None
    for r in rows:
        out.setdefault(r[idx[0]], {})[str(r[idx[1]]).upper()] = value(r)
    return out


def _stations(m):
    i = mid = j = None
    for k in m:  # last match wins, as in FPG
        ku = k.upper()
        if "END-I" in ku or ku == "I":
            i = k
        elif "MID" in ku or "CENTER" in ku or "MIDDLE" in ku:
            mid = k
        elif "END-J" in ku or ku == "J":
            j = k
    return i, mid, j


def demand_from_tables(flex_fields, flex_rows, shear_fields, shear_rows, name_to_id):
    """({app id: {TopArea_i…ShearArea_j, DataWarnings?}}, warnings). Only names in name_to_id are kept;
    other beams in the tables are counted in a warning. Returns (None, warnings) when the flexure
    columns cannot be found, so the caller can fall back to GetSummaryResultsBeam."""
    warnings = []
    fi = _flex_fields(flex_fields)
    flex = _parse(flex_fields, flex_rows, fi[:2], lambda r: (r[fi[2]], r[fi[3]]))
    if flex is None:
        return None, [f"Flexure table columns not recognised: {', '.join(flex_fields)}"]
    si = _shear_fields(shear_fields)
    shear = _parse(shear_fields, shear_rows, si[:2], lambda r: r[si[2]])
    if shear is None:
        warnings.append(f"Shear table columns not recognised: {', '.join(shear_fields)}")
        shear = {}
    demand = {}
    for name, t_map in flex.items():
        if name not in name_to_id:
            continue
        s_map = shear.get(name)
        unreadable = []

        def area(v):
            if v is None or v == "" or v == "None" or v == "N/A":
                return 0.0
            try:
                return float(v) * 1e6
            except ValueError:
                unreadable.append(str(v))  # e.g. "O/S" for an overstressed section
                return 0.0

        ti, tm, tj = _stations(t_map)
        si_, sm_, sj_ = _stations(s_map) if s_map else (None, None, None)
        d = {
            "TopArea_i": area(t_map[ti][0]) if ti else 0.0,
            "TopArea_mid": area(t_map[tm][0]) if tm else 0.0,
            "TopArea_j": area(t_map[tj][0]) if tj else 0.0,
            "BotArea_i": area(t_map[ti][1]) if ti else 0.0,
            "BotArea_mid": area(t_map[tm][1]) if tm else 0.0,
            "BotArea_j": area(t_map[tj][1]) if tj else 0.0,
            "ShearArea_i": area(s_map[si_]) if si_ else 0.0,
            "ShearArea_mid": area(s_map[sm_]) if sm_ else 0.0,
            "ShearArea_j": area(s_map[sj_]) if sj_ else 0.0,
        }
        notes = []
        missing = [label for label, key in (
            ("flexure End-I", ti), ("flexure Middle", tm), ("flexure End-J", tj),
            ("shear End-I", si_), ("shear Middle", sm_), ("shear End-J", sj_)) if not key]
        if missing:
            notes.append(f"ETABS gave no {', '.join(missing)} result; that demand was taken as 0.")
        if unreadable:
            notes.append(f"ETABS reported non-numeric steel areas ({', '.join(sorted(set(unreadable)))}); "
                         "they were taken as 0. Check the design in ETABS.")
        if notes:
            d["DataWarnings"] = notes
        demand[name_to_id[name]] = d
    skipped = len([n for n in flex if n not in name_to_id])
    if skipped:
        warnings.append(f"{skipped} ETABS beams are not in this model and were skipped")
    return demand, warnings


def demand_from_summary(locations, top, bot, shear):
    """GetSummaryResultsBeam arrays -> demand: first, nearest-to-middle and last station."""
    locations = list(locations)
    mid = (min(locations) + max(locations)) / 2.0
    i, j = 0, len(locations) - 1
    m = min(range(len(locations)), key=lambda k: abs(locations[k] - mid))
    return {f"{p}_{s}": a[x] * 1e6 for p, a in (("TopArea", top), ("BotArea", bot), ("ShearArea", shear))
            for s, x in (("i", i), ("mid", m), ("j", j))}


def all_zero(demand):
    """FPG's sanity check: a designed model always has some flexural steel somewhere."""
    return bool(demand) and sum(d[k] for d in demand.values() for k in KEYS[:6]) <= 0.0
