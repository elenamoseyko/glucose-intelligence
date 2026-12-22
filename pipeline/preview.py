"""Render a compact GitHub figure using the default dashboard scenario."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
case = json.loads((ROOT / "data/adult-1.json").read_text())["75"]
cgm = case["cgm"][-288:]
predicted = case["30"]
mae = sum(abs(x - y) for x, y in zip(cgm, predicted)) / len(cgm)


def path(values):
    return " ".join(f"{'L' if i else 'M'}{72+i*3.5:.1f},{363-v*1.17:.1f}" for i, v in enumerate(values))


svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1140 416" width="1140" height="416">
<title>Simulated glucose and 30-minute forecasts for Adult 01 with a 75 g lunch</title>
<defs><linearGradient id="a" x1="0" y1="0" x2="0" y2="1">
<stop stop-color="#5489ef" stop-opacity=".25"/><stop offset="1" stop-color="#5489ef" stop-opacity=".01"/></linearGradient></defs>
<rect width="1140" height="416" fill="#f4f7fc" rx="16"/>
<rect x="12" y="12" width="1116" height="392" fill="white" rx="12" stroke="#dce3ef"/>
<g font-family="Arial, sans-serif" fill="#526583" font-size="15">
<text x="40" y="55" font-size="25" font-weight="600" fill="#202c45">Adult 01 · 75 g lunch</text>
<text x="40" y="84">SimGlucose   /   24 hours   /   mg/dL</text>
<path d="M428 52h30" stroke="#3868cb" stroke-width="3"/>
<text x="469" y="57" font-size="17">Simulated CGM</text>
<path d="M634 52h30" stroke="#985375" stroke-width="3" stroke-dasharray="7 4"/>
<text x="675" y="57" font-size="17">30 min forecast</text>
<rect x="597" y="120" width="126" height="198" fill="#f2f6ff"/>
"""
svg += f'<text x="1095" y="57" text-anchor="end" fill="#493449" font-size="19" font-weight="600">MAE {mae:.1f} mg/dL</text>'
for level in (40, 80, 120, 160, 200):
    y = 363 - level * 1.17
    svg += f'<path d="M72 {y:.1f}h1008" stroke="#e3eaf4"/><text x="57" y="{y+5:.1f}" text-anchor="end">{level}</text>'
for i, label in enumerate(["12 AM", "4 AM", "8 AM", "12 PM", "4 PM", "8 PM", "12 AM"]):
    svg += f'<text x="{72+i*168}" y="359" text-anchor="middle">{label}</text>'
for x, meal in [(408, "Breakfast"), (597, "Lunch"), (849, "Dinner")]:
    svg += f'<path d="M{x} 115V318" stroke="#acbedc" stroke-dasharray="5 5"/><text x="{x}" y="105" text-anchor="middle">{meal}</text>'
svg += f'<path d="{path(cgm)} V318H72Z" fill="url(#a)"/>'
svg += f'<path d="{path(cgm)}" fill="none" stroke="#3868cb" stroke-width="3" stroke-linejoin="round"/>'
svg += f'<path d="{path(predicted)}" fill="none" stroke="#985375" stroke-width="2.5" stroke-dasharray="7 4"/></g></svg>'
(ROOT / "preview.svg").write_text(svg + "\n")
