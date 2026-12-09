"""python -m unittest bridge/test_beam_design.py  (no ETABS or comtypes needed)"""
import importlib.util
import os
import sys
import types
import unittest

sys.path.insert(0, os.path.dirname(__file__))
for _m in ("comtypes", "comtypes.client"):  # bridge.py imports them at load; the route test fakes ETABS
    sys.modules.setdefault(_m, types.ModuleType(_m))
_spec = importlib.util.spec_from_file_location("etabs_bridge", os.path.join(os.path.dirname(__file__), "bridge.py"))
B = importlib.util.module_from_spec(_spec)  # by path: from the repo root "bridge" is this folder, not bridge.py
_spec.loader.exec_module(B)
from beam_design import (FLEX_TABLE, SHEAR_TABLE, all_zero, demand_from_summary,  # noqa: E402
                         demand_from_tables, pick_table)

FLEX = ["Story", "Label", "UniqueName", "Location", "AsTop", "AsBot"]
SHEAR = ["Story", "Label", "UniqueName", "Location", "VRebar(Av/s)"]


def flex(name, i=("0.0004", "0.0002"), m=("0.0001", "0.0003"), j=("0.0005", "0.0002")):
    return [["1F", "B1", name, loc, t, b] for loc, (t, b) in (("End-I", i), ("Middle", m), ("End-J", j))]


def shear(name):
    return [["1F", "B1", name, loc, v] for loc, v in (("End-I", "0.0006"), ("Middle", "0.0003"), ("End-J", "0.0007"))]


class Demand(unittest.TestCase):
    def test_envelope_stations(self):
        d, w = demand_from_tables(FLEX, flex("12"), SHEAR, shear("12"), {"12": "beam-a"})
        self.assertEqual(w, [])
        got = d["beam-a"]
        want = {"TopArea_i": 400, "TopArea_mid": 100, "TopArea_j": 500, "BotArea_i": 200, "BotArea_mid": 300,
                "BotArea_j": 200, "ShearArea_i": 600, "ShearArea_mid": 300, "ShearArea_j": 700}
        for k, v in want.items():
            self.assertAlmostEqual(got[k], v, 6, k)
        self.assertNotIn("DataWarnings", got)

    def test_unknown_guid_skipped(self):
        d, w = demand_from_tables(FLEX, flex("12") + flex("99") + flex("98"), SHEAR, shear("12"), {"12": "beam-a"})
        self.assertEqual(list(d), ["beam-a"])
        self.assertEqual(w, ["2 ETABS beams are not in this model and were skipped"])

    def test_missing_shear_warns(self):
        d, _ = demand_from_tables(FLEX, flex("12"), SHEAR, [], {"12": "a"})
        self.assertEqual((d["a"]["ShearArea_i"], d["a"]["ShearArea_mid"], d["a"]["ShearArea_j"]), (0.0, 0.0, 0.0))
        self.assertEqual(d["a"]["DataWarnings"], [
            "ETABS gave no shear End-I, shear Middle, shear End-J result; that demand was taken as 0."])

    def test_non_numeric_area_warns(self):
        d, _ = demand_from_tables(FLEX, flex("12", m=("O/S", "0.0003")), SHEAR, shear("12"), {"12": "a"})
        self.assertEqual(d["a"]["TopArea_mid"], 0.0)
        self.assertEqual(d["a"]["DataWarnings"], [
            "ETABS reported non-numeric steel areas (O/S); they were taken as 0. Check the design in ETABS."])

    def test_unrecognised_flexure_columns_signal_fallback(self):
        d, w = demand_from_tables(["Name", "Station"], [], SHEAR, [], {})
        self.assertIsNone(d)
        self.assertTrue(w[0].startswith("Flexure table columns not recognised"))

    def test_summary_fallback_picks_nearest_middle(self):
        d = demand_from_summary([0.0, 1.0, 2.4, 3.0], [1e-4, 2e-4, 3e-4, 4e-4], [0, 0, 0, 0], [5e-4, 6e-4, 7e-4, 8e-4])
        self.assertAlmostEqual(d["TopArea_mid"], 200, 6)  # 1.0 is nearest the middle (1.5), not 2.4
        self.assertAlmostEqual(d["TopArea_i"], 100, 6)
        self.assertAlmostEqual(d["ShearArea_j"], 800, 6)

    def test_pick_table_and_all_zero(self):
        self.assertEqual(pick_table(["x", FLEX_TABLE], FLEX_TABLE, "Concrete Beam Flexure Envelope"), FLEX_TABLE)
        self.assertEqual(pick_table(["Concrete Beam Shear Envelope - ACI 318-19"], SHEAR_TABLE,
                                    "Concrete Beam Shear Envelope"), "Concrete Beam Shear Envelope - ACI 318-19")
        z = dict.fromkeys(("TopArea_i", "TopArea_mid", "TopArea_j", "BotArea_i", "BotArea_mid", "BotArea_j",
                           "ShearArea_i", "ShearArea_mid", "ShearArea_j"), 0.0)
        self.assertTrue(all_zero({"a": z}))
        self.assertFalse(all_zero({}))


class FakeModel:
    """Just enough of SapModel for do_beam_design: beams '12' (app id a) and '99' (ETABS only)."""
    def __init__(self):
        self.units = 5
        self.calls = []
        m = self

        class Frame:
            def Count(self): return 2
            def GetNameList(self, *a): return [2, ["12", "99"], 0]
            def GetGUID(self, n, _): return [{"12": B.to_guid("a"), "99": B.to_guid("zz")}[n], 0]

        class Design:
            def GetSummaryResultsBeam(self, n): return [3, 0, 0]  # designed

            def StartDesign(self): m.calls.append("StartDesign"); return 0

        class Tables:
            def GetAvailableTables(self): return [2, [FLEX_TABLE, SHEAR_TABLE], 0]

            def GetTableForDisplayArray(self, key, *a):
                m.calls.append(("units", m.units))
                f, rows = (FLEX, flex("12") + flex("99")) if key == FLEX_TABLE else (SHEAR, shear("12"))
                return [0, 0, f, len(rows), [x for r in rows for x in r], 0]

        self.FrameObj, self.DesignConcrete, self.DatabaseTables = Frame(), Design(), Tables()

    def GetPresentUnits(self): return self.units

    def SetPresentUnits(self, u): self.units = u


class Route(unittest.TestCase):
    def test_do_beam_design_maps_ids_and_restores_units(self):
        fake = FakeModel()
        B.sm = lambda: fake
        out = B.do_beam_design({"ids": ["a", "b"]})
        self.assertEqual(list(out["demand"]), ["a"])
        self.assertAlmostEqual(out["demand"]["a"]["TopArea_i"], 400, 6)
        self.assertEqual(out["warnings"], ["1 beams of this model are not in ETABS (push first)",
                                           "1 ETABS beams are not in this model and were skipped"])
        self.assertFalse(out["designRan"])
        self.assertNotIn("StartDesign", fake.calls)
        self.assertIn(("units", 6), fake.calls)
        self.assertEqual(fake.units, 5)


if __name__ == "__main__":
    unittest.main()
