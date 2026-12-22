"""Generate seeded 5-minute SimGlucose series. Run this before train.py."""
import argparse
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timedelta
import os
from pathlib import Path

os.environ.setdefault("MPLBACKEND", "Agg")
import numpy as np
from simglucose.actuator.pump import InsulinPump
from simglucose.controller.basal_bolus_ctrller import BBController
from simglucose.patient.t1dpatient import T1DPatient
from simglucose.sensor.cgm import CGMSensor
from simglucose.simulation.env import Observation, T1DSimEnv
from simglucose.simulation.scenario import CustomScenario

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache"
STEP = 5
DAY = 1440 // STEP
PROFILES = range(1, 7)
LUNCHES = (30, 45, 60, 75, 90)
TRAIN_DAYS, TEST_DAYS = 14, 3
MEALS = ((480, 45), (750, 60), (1110, 65))
START = datetime(2025, 1, 1)


def meal_plan(profile, lunch):
    """Minutes from midnight on day zero. Day zero is always a warm-up."""
    if lunch is not None:
        return [*MEALS, (1440 + MEALS[0][0], MEALS[0][1]),
                (1440 + MEALS[1][0], lunch), (1440 + MEALS[2][0], MEALS[2][1])]
    rng = np.random.default_rng(9100 + profile)
    schedule = []
    for day in range(1 + TRAIN_DAYS + TEST_DAYS):
        for (minute, _), limits in zip(MEALS, [(5, 15), (6, 19), (7, 20)]):
            when = 1440 * day + minute + STEP * int(rng.integers(-12, 13))
            grams = 5 * int(rng.integers(*limits))
            schedule.append((when, grams))
    return schedule


def run(profile, lunch=None):
    name = f"adult#{profile:03}"
    seed = (1100 if lunch is None else 2100) + profile
    start = START if lunch is None else START + timedelta(days=1 + TRAIN_DAYS + TEST_DAYS)
    days = 1 + TRAIN_DAYS + TEST_DAYS if lunch is None else 2
    schedule = meal_plan(profile, lunch)
    events = [(start + timedelta(minutes=t), g) for t, g in schedule]
    env = T1DSimEnv(T1DPatient.withName(name, seed=seed),
                    CGMSensor.withName("GuardianRT", seed=seed),
                    InsulinPump.withName("Insulet"), CustomScenario(start, events))
    assert env.sample_time == STEP
    policy = BBController()

    def action(cgm, carbs):
        return policy.policy(Observation(cgm), 0, False, patient_name=name,
                             sample_time=STEP, meal=carbs / STEP)

    glucose = np.empty(DAY * days)
    grams = np.zeros_like(glucose)
    for t, g in schedule:
        assert t % STEP == 0
        grams[t // STEP] = g
    cgm, last_meal = env.CGM_hist[0], 0
    # The default policy returns a constant basal action between meal reports.
    idle = action(cgm, 0)
    for i in range(len(glucose)):
        glucose[i] = cgm
        command = action(cgm, last_meal) if last_meal else idle
        last_meal = 0
        # Keep the sensor sample at the interval boundary, avoiding the
        # five-minute moving average returned by the high-level env.step().
        for _ in range(STEP):
            meal, _, bg, cgm = env.mini_step(command)
            last_meal += meal
            if not (10 <= bg <= 600 and np.isfinite(cgm)):
                raise ValueError(f"Simulation stopped at {env.time} for {name}")
        assert grams[i] == last_meal
    # Only simulated CGM and logged carbohydrates enter the ML pipeline.
    return np.column_stack([np.round(glucose, 1), grams])


def generate(task):
    profile, lunch = task
    series = run(profile, lunch)
    key = f"{profile}-{lunch or 'history'}"
    np.save(CACHE / key, series, allow_pickle=False)
    return key


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=min(os.cpu_count() or 1, 4))
    args = parser.parse_args()
    CACHE.mkdir(exist_ok=True)
    jobs = [(profile, meal) for meal in (None, *LUNCHES) for profile in PROFILES]
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        for result in pool.map(generate, jobs):
            print("Generated", result, flush=True)
