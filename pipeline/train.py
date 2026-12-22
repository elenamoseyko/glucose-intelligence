"""Fit direct random forest forecasts, score chronological holdouts and export the demo."""
import json
import os

import numpy as np
from sklearn.ensemble import RandomForestRegressor

from simulate import CACHE, DAY, STEP, TRAIN_DAYS, TEST_DAYS, LUNCHES, PROFILES, MEALS, ROOT

LOOKBACK = 180 // STEP
HORIZONS = (30, 60)
GROUPS = {"Glucose history": slice(0, 7), "Time of day": slice(7, 9),
          "Virtual profile": slice(9, 9 + len(PROFILES)),
          "Meal log": slice(9 + len(PROFILES), None)}


def features(values, profile, origin):
    """Every row is built from information available at the forecast origin."""
    cgm, carbs = values.T
    assert origin.min() >= LOOKBACK and origin.max() < len(values)
    now = cgm[origin]
    clock = origin % DAY * 2 * np.pi / DAY
    cols = [now] + [now - cgm[origin - m // STEP] for m in (5, 10, 15, 30, 60, 120)]
    cols.extend([np.sin(clock), np.cos(clock)])
    cols.extend(np.full(len(now), int(p == profile)) for p in PROFILES)
    # Logs are available at the scheduled meal time. No future meals enter.
    window = carbs[origin[:, None] - np.arange(LOOKBACK + 1)]
    elapsed = np.where(window > 0, np.arange(LOOKBACK + 1), LOOKBACK + 1).min(axis=1)
    recent = window.sum(axis=1)
    cols.extend([recent, elapsed * STEP, window[:, :6].sum(axis=1),
                 window[:, :12].sum(axis=1), window[:, :24].sum(axis=1)])
    return np.column_stack(cols)


def examples(values, profile, first, end, horizon):
    # Block boundaries exclude overlap in inputs AND outcomes across splits.
    steps = horizon // STEP
    origins = np.arange(first + LOOKBACK, end - steps)
    return features(values, profile, origins), values[origins + steps, 0]


def pooled(histories, first, end, horizon):
    rows = [examples(series, k, first, end, horizon) for k, series in histories.items()]
    return tuple(np.concatenate(col) for col in zip(*rows))


def fit(x, y):
    model = RandomForestRegressor(n_estimators=100, max_depth=16,
                                  min_samples_leaf=6, max_features=0.8,
                                  random_state=2026, n_jobs=min(5, os.cpu_count() or 1))
    # Predict the change. Adding it to the latest reading recovers the level.
    return model.fit(x, y - x[:, 0])


def score(y, pred):
    diff = pred - y
    return {"mae": round(float(np.mean(abs(diff))), 3),
            "rmse": round(float(np.sqrt(np.mean(diff ** 2))), 3)}


def evaluate(train, test, horizon):
    x, y = train
    a, b = test
    cutoff = GROUPS["Meal log"].start
    model, no_log = fit(x, y), fit(x[:, :cutoff], y)
    metrics = {"nTrain": len(y), "nTest": len(b),
               "model": score(b, a[:, 0] + model.predict(a)),
               "noMeal": score(b, a[:, 0] + no_log.predict(a[:, :cutoff])),
               "baseline": score(b, a[:, 0]), "importance": {}}
    # Jointly shuffle each group on the held-out set, five times. Keep the
    # latest reading as the unaltered offset in the change-to-level conversion.
    rng = np.random.default_rng(300 + horizon)
    for label, sl in GROUPS.items():
        loss = []
        for _ in range(5):
            z = a.copy()
            z[:, sl] = a[rng.permutation(len(b)), sl]
            loss.append(np.mean(abs(a[:, 0] + model.predict(z) - b)))
        metrics["importance"][label] = round(float(np.mean(loss)) - metrics["model"]["mae"], 3)
    return model, metrics


def load_series(profile, key):
    return np.load(CACHE / f"{profile}-{key}.npy", allow_pickle=False)


def main():
    out = ROOT / "data"
    out.mkdir(exist_ok=True)
    history = {i: load_series(i, "history") for i in PROFILES}
    split = (1 + TRAIN_DAYS) * DAY
    end = split + TEST_DAYS * DAY
    models, metrics = {}, {}
    for horizon in HORIZONS:
        train = pooled(history, DAY, split, horizon)
        test = pooled(history, split, end, horizon)
        models[horizon], metrics[horizon] = evaluate(train, test, horizon)
        print(horizon, metrics[horizon], flush=True)
    meta = {"step": STEP, "profiles": list(PROFILES), "lunches": LUNCHES, "meals": MEALS,
            "trainDays": TRAIN_DAYS, "testDays": TEST_DAYS, "metrics": metrics}
    (out / "evaluation.json").write_text(json.dumps(meta, indent=2) + "\n")
    for i in PROFILES:
        cases = {}
        for lunch in LUNCHES:
            data = load_series(i, lunch)
            # Include one hour of prior observations for the baseline.
            case = {"cgm": data[DAY - max(HORIZONS) // STEP:, 0].tolist()}
            for h, model in models.items():
                origin = np.arange(DAY, 2 * DAY) - h // STEP
                x = features(data, i, origin)
                case[str(h)] = np.round(x[:, 0] + model.predict(x), 1).tolist()
            cases[str(lunch)] = case
        (out / f"adult-{i}.json").write_text(json.dumps(cases, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
