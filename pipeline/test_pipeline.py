"""Run with python -m unittest discover -s pipeline -v."""
import json
import unittest

import numpy as np

from simulate import DAY, STEP, TRAIN_DAYS, TEST_DAYS, LUNCHES, PROFILES, ROOT, MEALS, meal_plan
from train import features, examples, LOOKBACK, HORIZONS


class ForecastTests(unittest.TestCase):
    def test_inputs_see_no_future(self):
        rng = np.random.default_rng(42)
        data = rng.normal(size=(2 * DAY, 2))
        i = DAY
        before = features(data, 2, np.array([i]))
        data[i + 1:] = 0
        np.testing.assert_array_equal(before, features(data, 2, np.array([i])))
        data[i, 1] += 75
        self.assertFalse(np.allclose(before, features(data, 2, np.array([i]))))

    def test_targets_and_split(self):
        series = np.column_stack([np.arange(3 * DAY), np.zeros(3 * DAY)])
        for h in HORIZONS:
            x, y = examples(series, 1, 0, 2 * DAY, h)
            u, v = examples(series, 1, 2 * DAY, 3 * DAY, h)
            np.testing.assert_equal(y, x[:, 0] + h // STEP)
            np.testing.assert_equal(v, u[:, 0] + h // STEP)
            self.assertLess(y.max(), u[0, 0] - LOOKBACK)
            self.assertEqual(v.max(), len(series) - 1)

    def test_scenarios(self):
        for profile in PROFILES:
            rows = json.loads((ROOT / f"data/adult-{profile}.json").read_text())
            self.assertEqual(set(map(int, rows)), set(LUNCHES))
            ref = rows["60"]
            lunch_idx = MEALS[1][0] // STEP
            for g in LUNCHES:
                schedule = meal_plan(profile, g)
                self.assertEqual(schedule[-2], (1440 + MEALS[1][0], g))
                case = rows[str(g)]
                self.assertEqual(len(case["cgm"]), DAY + 60 // STEP)
                self.assertTrue(np.isfinite(case["cgm"]).all())
                first = lunch_idx + 60 // STEP + 1
                self.assertEqual(case["cgm"][:first], ref["cgm"][:first])
                if g != 60:
                    self.assertNotEqual(case["cgm"][first:], ref["cgm"][first:])
                for h in HORIZONS:
                    forecast = case[str(h)]
                    self.assertEqual(len(forecast), DAY)
                    self.assertTrue(np.isfinite(forecast).all())
                    # No change to the forecast before the first origin at lunch.
                    cutoff = lunch_idx + h // STEP
                    self.assertEqual(forecast[:cutoff], ref[str(h)][:cutoff])

    def test_evaluation(self):
        meta = json.loads((ROOT / "data/evaluation.json").read_text())
        self.assertEqual(meta["step"], STEP)
        self.assertEqual(meta["profiles"], list(PROFILES))
        for horizon in HORIZONS:
            scores = meta["metrics"][str(horizon)]
            for field, days in (("nTrain", TRAIN_DAYS), ("nTest", TEST_DAYS)):
                self.assertEqual(scores[field], (DAY * days - LOOKBACK - horizon // STEP) * len(PROFILES))
            for model in ("model", "noMeal", "baseline"):
                self.assertGreater(scores[model]["mae"], 0)
                self.assertGreaterEqual(scores[model]["rmse"], scores[model]["mae"])
