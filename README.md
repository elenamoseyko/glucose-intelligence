# Glucose Intelligence

[**Try the interactive dashboard**](https://elenamoseyko.github.io/glucose-intelligence/) · [Applied AI Lab](https://elenamoseyko.github.io/#glucose) · [Evaluation data](data/evaluation.json)

**Does logging meals improve a glucose forecast?** For six virtual adults, adding meal logs reduced mean absolute error by **13.7% at 30 minutes** and **14.1% at 60 minutes** compared with otherwise identical models without meal logs. This is a simulation study. It cannot establish the benefit of logging meals for a real person.

[![Adult 01, 75 g lunch. Simulated CGM and 30-minute forecasts across one day.](preview.svg)](https://elenamoseyko.github.io/glucose-intelligence/)

## Try a comparison

1. Keep Adult 01 and choose **Lunch** above the chart. Move lunch from 60 to 75 grams of carbohydrates. The peak within three hours changes from 188.3 to 197.4 mg/dL.
2. Switch from **30 min** to **60 min**. Inspect the forecast for 1 PM. At the longer horizon the forecast originated at noon, before lunch was logged.
3. Turn on **Baseline** to see what simply repeating the latest reading would predict. Export the day to CSV to check individual errors.

The dashboard replays precomputed outputs in the browser. It requires no sign-in, API key or patient upload. **Educational use only. Do not use for diagnosis, dosing or treatment decisions.**

## Evaluation

The same six simulated adults contributed 14 training days and three subsequent test days each. Each time block excludes windows that would cross the split. Scores pool overlapping five-minute forecasts within the test block. They describe later days for known virtual profiles. They do not measure generalization to unseen people. The dashboard's interactive days are independent runs and do not enter these scores.

| Horizon | Test targets | Last reading MAE | Forest without meal logs MAE | Forest with meal logs MAE | With logs RMSE |
| --- | ---: | ---: | ---: | ---: | ---: |
| 30 min | 4,932 | 12.34 | 9.92 | **8.56** | 10.97 |
| 60 min | 4,896 | 18.79 | 12.81 | **11.00** | 14.45 |

All errors are in mg/dL. MAE is the average absolute miss. RMSE gives more weight to larger misses. Percent changes use values before rounding to two decimals. The latest-reading baseline uses the measurement available at the exact forecast origin.

Two random forests predict the change over 30 or 60 minutes. Features include the latest continuous glucose monitor (CGM) reading, recent differences, cyclic time of day, profile indicators and carbohydrates logged within the last three hours. Each comparison model drops just the meal features and is refit. No future meals or sensor readings enter the inputs. Grouped permutation importance measures how much test MAE increases after shuffling an input group five times. Correlated inputs and unrealistic shuffled combinations limit interpretation.

## Data and assumptions

- [Jinyu Xie's SimGlucose](https://github.com/jxx123/simglucose) v0.2.11 supplies the virtual type 1 diabetes profiles, GuardianRT sensor, Insulet pump and default basal-bolus controller. Data are synthetic throughout. No Kaggle download is required.
- Each history starts with one discarded warm-up day. The next 17 days vary meal times and amounts using fixed seeds. Separate replay runs use distinct sensor seeds from the histories and their own warm-up day.
- Five lunch runs per adult use the same morning, sensor noise and controller policy. Breakfast is 45 g at 8 AM, lunch is 30–90 g at 12:30 PM and dinner is 65 g at 6:30 PM. The controller responds to the logged meal. Each comparison shows the joint simulated response to the meal and controller.
- Logging is complete and instantaneous here. Missing meals, reporting delays and other sources of real-world variation could change the result. Testing those conditions would be a useful next step before considering a study with real data.

## Reproduce

Serve the checked-in dashboard with `python -m http.server 8000 --bind 127.0.0.1` from this directory. Visit [localhost](http://127.0.0.1:8000/). GitHub Pages serves the same files from the root of main.

To regenerate the data, use Python 3.12 in a new virtual environment. On Windows, activate it with `.venv\Scripts\Activate.ps1` in PowerShell. SimGlucose uses the older Gym package and imports pkg_resources, so the requirements pin a compatible version of setuptools.

```sh
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python pipeline/simulate.py --workers 4
python pipeline/train.py
python pipeline/preview.py
python -m unittest discover -s pipeline -v
```

[Simulation](pipeline/simulate.py) writes intermediate arrays to the ignored .cache directory. [Training](pipeline/train.py) exports evaluation metrics and one JSON file per profile. In each lunch case, cgm includes 12 preceding samples for the baseline followed by 288 daily readings. The 30 and 60 arrays each contain 288 predictions aligned by target time. CSV exports include the previous-day offset for origins before midnight. Floating-point differences between platforms can slightly change reruns.
