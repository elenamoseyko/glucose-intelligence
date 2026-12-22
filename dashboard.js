"use strict";

(() => {
  const $ = id => document.getElementById(id);
  const txt = (id, value) => { $(id).textContent = value; };
  const average = array => array.reduce((a, b) => a + b, 0) / array.length;
  const errors = (actual, predicted) => actual.map((v, i) => Math.abs(v - predicted[i]));
  const pad = value => String(value).padStart(2, "0");
  const colors = { blue: "#3868cb", teal: "#24817c", berry: "#985375", grey: "#7184a4" };
  const state = { profile: 1, lunch: 75, horizon: 30, view: "day", forecast: true, baseline: false, metric: "mae" };
  const profiles = new Map();
  let meta, day, chart, focusIndex, loaded = false;

  function clock(index, compact = false) {
    const mins = (index * meta.step + 1440) % 1440;
    const h = Math.floor(mins / 60);
    return (h % 12 || 12) + (compact && !(mins % 60) ? "" : ":" + pad(mins % 60)) + (h < 12 ? " AM" : " PM");
  }

  function peakAfterLunch(values) {
    const start = meta.meals[1][0] / meta.step;
    const slice = values.slice(start, start + 180 / meta.step + 1);
    const value = Math.max(...slice);
    return { value, time: start + slice.indexOf(value), slice };
  }

  function currentDay() {
    const raw = profiles.get(state.profile)[state.lunch];
    const forecast = raw[state.horizon];
    const count = forecast.length;
    const offset = raw.cgm.length - count - state.horizon / meta.step;
    const cgm = raw.cgm.slice(-count);
    const baseline = raw.cgm.slice(offset, offset + count);
    const meals = meta.meals.map(([t, g], i) => ({
      i: t / meta.step, g: i === 1 ? state.lunch : g, name: ["Breakfast", "Lunch", "Dinner"][i]
    }));
    return { cgm, forecast, baseline, meals, peak: peakAfterLunch(cgm),
             modelError: errors(cgm, forecast), baseError: errors(cgm, baseline) };
  }

  function spark(id, values, color) {
    const chunk = Math.ceil(values.length / 36);
    const points = [];
    for (let i = 0; i < values.length; i += chunk) points.push(average(values.slice(i, i + chunk)));
    const lo = Math.min(...points), span = Math.max(...points) - lo || 1;
    const path = points.map((p, i) => (i ? "L" : "M") + (i * 96 / (points.length - 1)).toFixed(2)
      + " " + (32 - (p - lo) * 29 / span).toFixed(2)).join("");
    const el = $(id);
    el.setAttribute("viewBox", "0 0 96 40");
    el.setAttribute("preserveAspectRatio", "none");
    el.innerHTML = `<defs><linearGradient id="${id}Shade" x1="0" y1="0" x2="0" y2="1">
        <stop stop-color="${color}" stop-opacity=".22"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
      <path d="${path}L96 40H0Z" stroke="none" fill="url(#${id}Shade)"/>
      <path d="${path}" stroke="${color}" stroke-width="1.7" vector-effect="non-scaling-stroke"/>`;
  }

  function stats() {
    txt("average", average(day.cgm).toFixed(1));
    txt("peak", day.peak.value.toFixed(1));
    txt("peakTime", clock(day.peak.time) + " · 3-hour window");
    txt("error", average(day.modelError).toFixed(1));
    txt("baseError", average(day.baseError).toFixed(1));
    txt("dayError", state.horizon + " min · MAE");
    spark("avgMini", day.cgm, colors.blue);
    spark("peakMini", day.peak.slice, colors.teal);
    spark("errMini", day.modelError, colors.berry);
    spark("baseMini", day.baseError, colors.grey);
    txt("legendForecast", state.horizon + " min forecast");
  }

  function bars(target, rows, digits = 2) {
    const limit = Math.max(...rows.map(r => r[1])) || 1;
    $(target).innerHTML = rows.map(([name, val, paint]) =>
      `<div class="bar"><span>${name}</span><span class="track" aria-hidden="true"><i style="width:${100 * val / limit}%;background:${paint}"></i></span><strong>${val.toFixed(digits)}</strong></div>`
    ).join("");
  }

  function lunch() {
    const g = state.lunch;
    $("carbs").value = g;
    $("carbs").style.setProperty("--fill", (g - 30) / 60 * 100 + "%");
    $("carbs").setAttribute("aria-valuetext", g + " grams");
    txt("grams", g);
    selectButton("steps", g);
    const ref = meta.meals[1][1];
    const reference = peakAfterLunch(profiles.get(state.profile)[ref].cgm.slice(-day.cgm.length));
    const diff = Number((day.peak.value - reference.value).toFixed(1));
    const rows = [[g + " g", day.peak.value, colors.blue]];
    if (ref !== g) rows.push([ref + " g", reference.value, "#94addd"]);
    bars("peaks", rows, 1);
    $("effect").innerHTML = g === ref
      ? "This is the 60 g reference lunch. Select another amount to compare peaks in mg/dL."
      : diff === 0 ? "Both lunches have the same peak in mg/dL."
        : `The peak is <b>${Math.abs(diff).toFixed(1)} mg/dL ${diff > 0 ? "higher" : "lower"}</b> than with a 60 g lunch.`;
  }

  function evaluation() {
    const { horizon: h, metric } = state;
    const m = meta.metrics[h], score = m.model[metric], noLog = m.noMeal[metric], last = m.baseline[metric];
    const label = metric === "mae" ? "Mean absolute error" : "Root mean squared error";
    txt("testLabel", `${h} min ahead · ${m.nTest.toLocaleString("en-US")} forecasts across ${meta.profiles.length} profiles on ${meta.testDays} later days each`);
    txt("measure", label + " in mg/dL · Lower is better");
    bars("accuracy", [["With meal logs", score, colors.blue], ["Without meal logs", noLog, "#93addf"],
                      ["Last reading", last, colors.grey]]);
    const percent = b => (100 * Math.abs(1 - score / b)).toFixed(1) + "% " + (score < b ? "lower" : "higher");
    $("finding").innerHTML = `With meal logs, ${metric.toUpperCase()} was <b>${percent(noLog)}</b> than without them and <b>${percent(last)}</b> than the last-reading baseline.`;
    bars("factors", Object.entries(m.importance).sort((a, b) => b[1] - a[1])
      .map(([name, n], i) => [name, n, i === 0 ? colors.teal : "#7cbab9"]));
  }

  function draw() {
    if (!day) return;
    const graph = $("graph");
    const w = graph.clientWidth, height = graph.clientHeight;
    if (w < 100 || height < 80) return;
    const tight = w < 500, zoom = state.view === "lunch", step = meta.step;
    const left = tight ? 30 : 39, right = w - (tight ? 12 : 25), top = 32, bottom = height - 28;
    const start = zoom ? 660 / step : 0, end = zoom ? 990 / step : 1440 / step;
    const last = Math.min(day.cgm.length - 1, end);
    const keys = ["cgm", "forecast", "baseline"];
    const values = keys.flatMap(k => day[k].slice(start, last + 1));
    const unit = Math.max(...values) - Math.min(...values) > 130 ? 40 : 30;
    const lo = Math.max(0, Math.floor((Math.min(...values) - 6) / unit) * unit);
    const hi = Math.ceil((Math.max(...values) + 6) / unit) * unit;
    const x = i => left + (right - left) * (i - start) / (end - start);
    const y = v => bottom - (bottom - top) * (v - lo) / (hi - lo);
    chart = { w, height, top, bottom, left, right, x, y, start, end, last };
    graph.setAttribute("viewBox", `0 0 ${w} ${height}`);
    graph.setAttribute("aria-valuemin", start);
    graph.setAttribute("aria-valuemax", last);
    let svg = `<defs><linearGradient id="tint" x1="0" y1="0" x2="0" y2="1">
        <stop stop-color="#6395f2" stop-opacity=".28"/><stop offset="1" stop-color="#6395f2" stop-opacity=".02"/>
      </linearGradient></defs><text x="1" y="14">mg/dL</text>`;
    const mid = day.meals[1].i;
    svg += `<rect x="${x(mid)}" y="${top}" height="${bottom-top}" width="${x(mid+180/step)-x(mid)}" fill="#f2f6ff" stroke="none"/>`;
    for (let level = lo; level <= hi; level += unit) {
      svg += `<path d="M${left} ${y(level)}H${right}" stroke="#e5eaf3" stroke-width="1"/>
              <text x="${left-7}" y="${y(level)+4}" text-anchor="end">${level}</text>`;
    }
    const hours = zoom ? [11, 12, 13, 14, 15, 16]
      : tight ? [0, 6, 12, 18, 24] : [0, 4, 8, 12, 16, 20, 24];
    for (const hour of hours) {
      const i = hour * 60 / step;
      const label = tight ? clock(i, true).replace(" AM", "a").replace(" PM", "p") : clock(i, true);
      svg += `<text text-anchor="middle" x="${x(i)}" y="${height-5}">${label}</text>`;
    }
    for (const m of day.meals) {
      if (m.i < start || m.i > end) continue;
      const name = w < 580 && !zoom ? m.name : m.name + " · " + m.g + " g";
      svg += `<path d="M${x(m.i)} 23V${bottom}" stroke="${m.i === mid ? "#90afe2" : "#becbdf"}" stroke-width="1.2" stroke-dasharray="3 5"/>
              <text class="mealLabel ${m.i === mid ? "lunchLabel" : ""}" x="${x(m.i)}" y="14" text-anchor="middle">${name}</text>`;
    }
    const line = series => series.slice(start, last + 1).map((v, i) =>
      (i ? "L" : "M") + x(start + i).toFixed(2) + " " + y(v).toFixed(2)).join("");
    const actual = line(day.cgm);
    svg += `<path d="${actual}L${x(last)} ${bottom}H${left}Z" stroke="none" fill="url(#tint)"/>`;
    if (state.baseline) svg += `<path d="${line(day.baseline)}" stroke="#51697b" stroke-width="1.9" stroke-dasharray="1 4"/>`;
    svg += `<path d="${actual}" stroke="${colors.blue}" stroke-width="${tight ? 2.1 : 2.6}"/>`;
    if (state.forecast) svg += `<path d="${line(day.forecast)}" stroke="${colors.berry}" stroke-width="${tight ? 1.8 : 2.1}" stroke-dasharray="6 4"/>`;
    svg += `<circle cx="${x(day.peak.time)}" cy="${y(day.peak.value)}" r="4.7" fill="${colors.blue}" stroke="white" stroke-width="2"/><g id="cursor"></g>`;
    graph.innerHTML = svg;
    inspect(day.peak.time, document.activeElement === graph);
  }

  function inspect(i, show = true) {
    if (!chart) return;
    const { w, x, y, top, bottom, last, start } = chart;
    i = Math.max(start, Math.min(i, last));
    focusIndex = i;
    const at = x(i), g = $("graph");
    const values = [["Simulated", day.cgm[i], colors.blue]];
    if (state.forecast) values.push(["Forecast", day.forecast[i], colors.berry]);
    if (state.baseline) values.push(["Baseline", day.baseline[i], "#51697b"]);
    const origin = i - state.horizon / meta.step;
    const earlier = clock(origin) + (origin < 0 ? " yesterday" : "");
    const meal = day.meals.find(m => m.i === i);
    const note = meal ? ` · ${meal.name} ${meal.g} g` : "";
    g.setAttribute("aria-valuenow", i);
    g.setAttribute("aria-valuetext", clock(i) + note + ", " + values.map(([n, v]) => n + " " + v.toFixed(1)).join(", ") + " mg/dL");
    const tip = $("tip");
    tip.hidden = !show;
    if (!show) {
      $("cursor").innerHTML = "";
      return;
    }
    $("cursor").innerHTML = `<path d="M${at} ${top}V${bottom}" stroke="#596882" stroke-width="1"/>` +
      values.map(([, v, color]) => `<circle cx="${at}" cy="${y(v)}" r="4.5" fill="${color}" stroke="#fff"/>`).join("");
    tip.innerHTML = `<strong>${clock(i)}${note}</strong>` +
      values.map(([n, v]) => `<div><span>${n}</span><b>${v.toFixed(1)}</b></div>`).join("") +
      `<small>mg/dL${values.length > 1 ? " · As of " + earlier : ""}</small>`;
    tip.style.left = Math.max(0, at + 15 + tip.offsetWidth < w ? at + 15 : at - tip.offsetWidth - 15) + "px";
    tip.style.top = top + "px";
  }

  function selectButton(group, value) {
    for (const el of $(group).querySelectorAll("button")) {
      el.setAttribute("aria-pressed", String(el.dataset.value === String(value)));
    }
  }

  function render() {
    day = currentDay();
    stats();
    lunch();
    evaluation();
    draw();
    txt("announce", `Adult ${pad(state.profile)}, lunch ${state.lunch} grams, ${state.horizon}-minute mean absolute error ${average(day.modelError).toFixed(1)} mg/dL.`);
  }

  function download() {
    const lines = ["virtual_profile,lunch_g,target_time,origin_day_offset,forecast_origin,horizon_min,simulated_cgm_mg_dl,forecast_mg_dl,baseline_mg_dl,absolute_error_mg_dl,meal_at_target_g"];
    const time = i => {
      const m = (i * meta.step + 1440) % 1440;
      return pad(Math.floor(m / 60)) + ":" + pad(m % 60);
    };
    day.cgm.forEach((v, i) => {
      const origin = i - state.horizon / meta.step;
      lines.push(["adult-" + pad(state.profile), state.lunch, time(i), origin < 0 ? -1 : 0,
                  time(origin), state.horizon, v, day.forecast[i], day.baseline[i],
                  day.modelError[i].toFixed(1), day.meals.find(m => m.i === i)?.g ?? 0].join(","));
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" }));
    a.download = `simglucose-adult-${pad(state.profile)}-${state.lunch}g-${state.horizon}min.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function events() {
    $("profile").onchange = e => {
      state.profile = Number(e.target.value);
      render();
    };
    $("carbs").oninput = e => {
      state.lunch = Number(e.target.value);
      render();
    };
    $("resetLunch").onclick = () => {
      state.lunch = meta.meals[1][1];
      render();
    };
    for (const [id, key] of Object.entries({ horizon: "horizon", window: "view", steps: "lunch", metric: "metric" })) {
      $(id).onclick = e => {
        const button = e.target.closest("button");
        if (!button) return;
        const v = button.dataset.value;
        state[key] = typeof state[key] === "number" ? Number(v) : v;
        selectButton(id, v);
        if (key === "metric") evaluation();
        else if (key === "view") draw();
        else render();
      };
    }
    for (const [id, key] of [["forecastToggle", "forecast"], ["baseToggle", "baseline"]]) {
      $(id).onclick = () => {
        state[key] = !state[key];
        $(id).setAttribute("aria-pressed", String(state[key]));
        draw();
      };
    }
    $("export").onclick = download;
    const graph = $("graph");
    graph.onpointermove = graph.onpointerdown = e => {
      if (!chart) return;
      const { start, end, left, right } = chart;
      const pos = e.clientX - graph.getBoundingClientRect().left;
      inspect(Math.round(start + (pos - left) * (end - start) / (right - left)));
    };
    graph.onpointerleave = e => { if (e.pointerType !== "touch") inspect(focusIndex, false); };
    graph.onblur = () => inspect(focusIndex, false);
    graph.onfocus = () => inspect(focusIndex);
    graph.onkeydown = e => {
      if (!chart) return;
      const next = { ArrowRight: focusIndex + 1, ArrowUp: focusIndex + 1,
                     ArrowLeft: focusIndex - 1, ArrowDown: focusIndex - 1,
                     Home: chart.start, End: chart.last, Escape: focusIndex };
      if (Object.hasOwn(next, e.key)) {
        e.preventDefault();
        inspect(next[e.key], e.key !== "Escape");
      }
    };
    document.addEventListener("pointerdown", e => {
      if (!graph.contains(e.target) && !$("tip").hidden) inspect(focusIndex, false);
    });
    new ResizeObserver(draw).observe($("chart"));
    const links = [...document.querySelectorAll("nav a")];
    function highlight() {
      const atBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 3;
      const active = atBottom && $("explain").open ? "#method" :
        $("evaluation").getBoundingClientRect().top < innerHeight * 0.5 || atBottom ? "#evaluation" : "#overview";
      links.forEach(a => {
        if (a.hash === active) a.setAttribute("aria-current", "location");
        else a.removeAttribute("aria-current");
      });
    }
    const method = () => {
      if (location.hash === "#method") $("explain").open = true;
      highlight();
    };
    document.querySelector("nav a[href='#method']").onclick = () => { $("explain").open = true; };
    $("explain").ontoggle = highlight;
    window.addEventListener("scroll", highlight, { passive: true });
    window.addEventListener("hashchange", method);
    method();
    if (["#method", "#evaluation", "#daily"].includes(location.hash)) $(location.hash.slice(1)).scrollIntoView();
  }

  async function read(name) {
    const response = await fetch("data/" + name + ".json");
    if (!response.ok) throw new Error("Could not read " + name);
    return response.json();
  }

  async function init() {
    txt("loading", "Loading the simulated day…");
    try {
      meta = await read("evaluation");
      // Only precomputed lunch choices can be opened from the Lab preview.
      const requested = Number(new URLSearchParams(location.search).get("lunch"));
      if (meta.lunches.includes(requested)) state.lunch = requested;
      await Promise.all(meta.profiles.map(async id => {
        profiles.set(id, await read("adult-" + id));
      }));
      $("profile").innerHTML = meta.profiles.map(id => `<option value="${id}">Adult ${pad(id)}</option>`).join("");
      $("steps").innerHTML = meta.lunches.map(g => `<button data-value="${g}" aria-label="${g} grams">${g}</button>`).join("");
      $("loading").hidden = true;
      $("dashboard").hidden = false;
      $("profile").disabled = $("export").disabled = false;
      render();
      if (!loaded) events();
      loaded = true;
    } catch (e) {
      console.error(e);
      $("dashboard").hidden = true;
      $("loading").hidden = false;
      $("profile").disabled = $("export").disabled = true;
      $("loading").innerHTML = 'Could not load the simulation. Use GitHub Pages or a local web server. <button>Try again</button>';
      $("loading").querySelector("button").onclick = init;
    }
  }
  init();
})();
