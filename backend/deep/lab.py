"""Deep-learning lab: ten neural features trained on demand on live Open-Meteo data for one location.

Every model is trained from scratch on the past 92 days for the requested point (chronological split: the
last 14 days are held out for validation) and applied to the live 16-day forecast. Each feature reports its
validation skill against a simple baseline so a user can see whether the network actually helps.

Rules that do not change: the risk level of any hour comes from the rule-based risk engine (the assessment
thresholds); the networks add context (nowcasts, probabilities, anomalies) and never override it.
"""
from __future__ import annotations

import math
import time
from datetime import datetime, timezone

import numpy as np

from risk_engine.engine import RiskLevel, assess

from .data import LiveSeries
from .nn import MLP, Standardizer, kmeans

VAL_DAYS = 14
HORIZONS = [1, 3, 6, 12]
ENSEMBLE = 5
HAZARD_WINDOW = 12
LABELS = {int(l): l.label for l in RiskLevel}


def _r(x, d=2):
    if x is None or (isinstance(x, float) and not math.isfinite(x)):
        return None
    return round(float(x), d)


def risk_levels(s: LiveSeries, load_lbs: int) -> np.ndarray:
    v = s.v
    return np.array([int(assess(_r(v["wind_mph"][i]), _r(v["rain_in"][i], 3), _r(v["snow_in"][i], 3),
                                load_lbs).overall or 1) for i in range(s.n)])


# ---------------------------------------------------------------- features
FEATURES = ["wind", "gust", "wind_u", "wind_v", "temp", "dew", "rh", "pressure", "dp3h", "cloud", "rain", "snow",
            "visibility", "hour_sin", "hour_cos", "wind_lag1", "wind_lag3", "wind_lag6", "wind_d1"]
THERMO = ["temp", "dew", "rh", "pressure", "dp3h", "cloud", "visibility", "hour_sin", "hour_cos"]
NO_GUST = [f for f in FEATURES if f not in ("gust",)]
STATE = ["wind", "gust", "temp", "dew", "rh", "pressure", "cloud", "rain", "snow", "visibility"]


def feature_matrix(s: LiveSeries) -> np.ndarray:
    v = s.v
    w = v["wind_mph"]
    rad = np.deg2rad(v["wind_dir"])
    hours = np.array([t.hour for t in s.times])

    def lag(a, k):
        out = np.roll(a, k)
        out[:k] = a[0]
        return out

    cols = {
        "wind": w, "gust": v["gust_mph"], "wind_u": -w * np.sin(rad), "wind_v": -w * np.cos(rad),
        "temp": v["temp_f"], "dew": v["dew_f"], "rh": v["rh"], "pressure": v["pressure"],
        "dp3h": v["pressure"] - lag(v["pressure"], 3), "cloud": v["cloud"], "rain": v["rain_in"],
        "snow": v["snow_in"], "visibility": v["vis_mi"],
        "hour_sin": np.sin(2 * np.pi * hours / 24), "hour_cos": np.cos(2 * np.pi * hours / 24),
        "wind_lag1": lag(w, 1), "wind_lag3": lag(w, 3), "wind_lag6": lag(w, 6), "wind_d1": w - lag(w, 1),
    }
    return np.column_stack([cols[f] for f in FEATURES])


def cols(names):
    return [FEATURES.index(n) for n in names]


class Context:
    """Shared data for one lab run."""

    def __init__(self, s: LiveSeries, load_lbs: int):
        self.s, self.load = s, load_lbs
        self.F = np.nan_to_num(feature_matrix(s))
        self.levels = risk_levels(s, load_lbs)
        self.now = s.now_index
        self.first = 6                                       # lags need 6 h of history
        self.val_start = max(self.first + 24, self.now - VAL_DAYS * 24)
        self.models: list[dict] = []
        self.t = [t.isoformat() for t in s.times]

    def split(self, horizon: int):
        """Sample indices whose target hour t+horizon is in the past: train before val_start, val after."""
        last = self.now - horizon
        idx = np.arange(self.first, last + 1)
        return idx[idx < self.val_start - horizon], idx[idx >= self.val_start]

    def future(self, hours: int):
        return np.arange(self.now + 1, min(self.s.n, self.now + 1 + hours))

    def register(self, key, title, model: MLP, task, n_train, n_val, metrics):
        rep = model.report
        self.models.append({"key": key, "title": title, "architecture": "-".join(map(str, model.sizes)),
                            "head": model.head, "params": model.n_params, "task": task,
                            "train_samples": int(n_train), "val_samples": int(n_val), "epochs": rep.epochs,
                            "best_epoch": rep.best_epoch, "seconds": rep.seconds,
                            "train_loss": rep.train_loss, "val_loss": rep.val_loss, "metrics": metrics})


def _std(ctx, names, train_idx):
    st = Standardizer().fit(ctx.F[train_idx][:, cols(names)])
    return st, (lambda idx: st.transform(ctx.F[idx][:, cols(names)]))


# ---------------------------------------------------------------- 1. neural wind nowcast (deep ensemble)
def wind_nowcast(ctx: Context) -> dict:
    H = max(HORIZONS)
    tr, va = ctx.split(H)
    _, X = _std(ctx, FEATURES, tr)
    w = ctx.s.v["wind_mph"]
    Y = lambda idx: np.column_stack([w[idx + h] - w[idx] for h in HORIZONS])   # learn the change
    members = []
    for seed in range(ENSEMBLE):
        m = MLP([len(FEATURES), 48, 24, len(HORIZONS)], seed=seed, l2=3e-4)
        m.fit(X(tr), Y(tr), X(va), Y(va), epochs=160, lr=2e-3, seed=seed)
        members.append(m)
    pv = np.mean([m.predict(X(va)) for m in members], axis=0)
    mae = np.mean(np.abs(pv - Y(va)), axis=0)
    mae_persist = np.mean(np.abs(Y(va)), axis=0)
    ctx.register("wind_nowcast", "Neural wind nowcast (5-member ensemble)", members[0], "regression",
                 len(tr), len(va), {f"mae_{h}h": _r(a) for h, a in zip(HORIZONS, mae)})
    x_now = X(np.array([ctx.now]))
    preds = np.array([m.predict(x_now)[0] for m in members]) + w[ctx.now]
    mean, sd = np.clip(preds.mean(0), 0, None), preds.std(0)
    rows = []
    for k, h in enumerate(HORIZONS):
        i = ctx.now + h
        nwp = w[i] if i < ctx.s.n else None
        rain = ctx.s.v["rain_in"][i] if i < ctx.s.n else None
        snow = ctx.s.v["snow_in"][i] if i < ctx.s.n else None
        lvl = assess(_r(mean[k]), _r(rain, 3), _r(snow, 3), ctx.load).overall
        rows.append({"h": h, "t": ctx.t[i] if i < ctx.s.n else None, "neural_mph": _r(mean[k]),
                     "low_mph": _r(max(0, mean[k] - 1.96 * sd[k])), "high_mph": _r(mean[k] + 1.96 * sd[k]),
                     "spread_mph": _r(sd[k]), "forecast_mph": _r(nwp),
                     "level": int(lvl) if lvl else None, "label": LABELS.get(int(lvl)) if lvl else None,
                     "val_mae": _r(mae[k]), "persistence_mae": _r(mae_persist[k]),
                     "skill_pct": _r(100 * (1 - mae[k] / mae_persist[k]) if mae_persist[k] > 0 else None, 1)})
    recent = [{"t": ctx.t[i], "wind_mph": _r(w[i])} for i in range(max(0, ctx.now - 23), ctx.now + 1)]
    return {"now_wind_mph": _r(w[ctx.now]), "now": ctx.t[ctx.now], "horizons": rows, "recent": recent}


# ---------------------------------------------------------------- 2. gust estimator
def gust_estimator(ctx: Context) -> dict:
    tr, va = ctx.split(0)
    _, X = _std(ctx, NO_GUST, tr)
    g = ctx.s.v["gust_mph"]
    m = MLP([len(NO_GUST), 32, 16, 1], seed=11)
    m.fit(X(tr), g[tr], X(va), g[va], epochs=200, lr=3e-3)
    pv = m.predict(X(va))[:, 0]
    w = ctx.s.v["wind_mph"]
    ratio = float(np.median(g[tr] / np.maximum(w[tr], 1)))
    mae, mae_base = float(np.mean(np.abs(pv - g[va]))), float(np.mean(np.abs(ratio * w[va] - g[va])))
    ctx.register("gust", "Gust estimator", m, "regression", len(tr), len(va),
                 {"mae": _r(mae), "baseline_mae": _r(mae_base)})
    fut = ctx.future(48)
    pf = np.clip(m.predict(X(fut))[:, 0], 0, None)
    series = [{"t": ctx.t[i], "neural_gust_mph": _r(p), "forecast_gust_mph": _r(g[i]), "wind_mph": _r(w[i])}
              for i, p in zip(fut, pf)]
    gap = np.abs(pf - g[fut])
    return {"val_mae": _r(mae), "baseline_mae": _r(mae_base), "gust_ratio": _r(ratio),
            "skill_pct": _r(100 * (1 - mae / mae_base) if mae_base > 0 else None, 1),
            "max_disagreement_mph": _r(gap.max() if len(gap) else None), "series": series}


# ---------------------------------------------------------------- 3. neural risk outlook (softmax, t+6 h)
def risk_outlook(ctx: Context) -> dict:
    h = 6
    tr, va = ctx.split(h)
    classes = sorted(set(ctx.levels[np.concatenate([tr, va])].tolist()))
    base = {"horizon_h": h, "classes": [LABELS[c] for c in classes]}
    if len(classes) < 2:
        only = classes[0] if classes else 1
        return {**base, "status": "single_class",
                "note": f"In the last {92} days every hour here was {LABELS[only]} at this load, so there is nothing "
                        "to learn a boundary from. The rule engine's forecast levels apply.",
                "probabilities": [{"label": LABELS[only], "p": 1.0}]}
    _, X = _std(ctx, FEATURES, tr)
    onehot = lambda idx: np.eye(len(classes))[[classes.index(c) for c in ctx.levels[idx + h]]]
    m = MLP([len(FEATURES), 32, 16, len(classes)], head="softmax", seed=5)
    m.fit(X(tr), onehot(tr), X(va), onehot(va), epochs=200, lr=3e-3)
    acc = float(np.mean(m.predict(X(va)).argmax(1) == onehot(va).argmax(1))) if len(va) else None
    acc_p = float(np.mean(ctx.levels[va] == ctx.levels[va + h])) if len(va) else None
    ctx.register("risk_outlook", "Risk outlook classifier (+6 h)", m, "classification", len(tr), len(va),
                 {"accuracy": _r(acc, 3), "persistence_accuracy": _r(acc_p, 3)})
    p = m.predict(X(np.array([ctx.now])))[0]
    target = ctx.now + h
    return {**base, "status": "ok", "accuracy": _r(acc, 3), "persistence_accuracy": _r(acc_p, 3),
            "probabilities": [{"label": LABELS[c], "p": _r(pi, 3)} for c, pi in zip(classes, p)],
            "most_likely": LABELS[classes[int(p.argmax())]],
            "rule_level_at_target": LABELS[int(ctx.levels[target])] if target < ctx.s.n else None,
            "target_time": ctx.t[target] if target < ctx.s.n else None}


# ---------------------------------------------------------------- 4. hazard onset probability (+ 8. saliency)
def _hazard_labels(ctx, idx, threshold):
    L = ctx.levels
    return np.array([float(L[i + 1:i + 1 + HAZARD_WINDOW].max() >= threshold) for i in idx])


def _auc(y, p):
    pos, neg = p[y == 1], p[y == 0]
    if len(pos) == 0 or len(neg) == 0:
        return None
    ranks = np.argsort(np.argsort(np.concatenate([pos, neg]))) + 1
    return float((ranks[:len(pos)].sum() - len(pos) * (len(pos) + 1) / 2) / (len(pos) * len(neg)))


def hazard_onset(ctx: Context):
    threshold = int(RiskLevel.MODERATE)
    tr, va = ctx.split(HAZARD_WINDOW)
    y_tr, y_va = _hazard_labels(ctx, tr, threshold), _hazard_labels(ctx, va, threshold)
    rate = float(y_tr.mean()) if len(y_tr) else 0.0
    base = {"threshold": LABELS[threshold], "window_h": HAZARD_WINDOW, "base_rate": _r(rate, 3)}
    if rate in (0.0, 1.0):
        return {**base, "status": "single_class",
                "note": "Over the training period the next 12 hours " + ("never" if rate == 0 else "always") +
                        f" reached {LABELS[threshold]} here at this load, so a probability model cannot be trained."}, None
    st, X = _std(ctx, FEATURES, tr)
    m = MLP([len(FEATURES), 32, 16, 1], head="sigmoid", seed=7)
    m.fit(X(tr), y_tr, X(va), y_va, epochs=200, lr=3e-3)
    pv = m.predict(X(va))[:, 0]
    brier = float(np.mean((pv - y_va) ** 2)) if len(va) else None
    brier_clim = float(np.mean((rate - y_va) ** 2)) if len(va) else None
    auc = _auc(y_va, pv)
    ctx.register("hazard", "Hazard onset probability", m, "binary", len(tr), len(va),
                 {"brier": _r(brier, 4), "climatology_brier": _r(brier_clim, 4), "auc": _r(auc, 3)})
    fut = ctx.future(48)
    pf = m.predict(X(fut))[:, 0] if len(fut) else np.array([])
    p_now = float(m.predict(X(np.array([ctx.now])))[0, 0])
    series = [{"t": ctx.t[i], "p": _r(p, 3), "rule_level": int(ctx.levels[i])} for i, p in zip(fut, pf)]
    return {**base, "status": "ok", "p_now": _r(p_now, 3), "brier": _r(brier, 4), "climatology_brier": _r(brier_clim, 4),
            "auc": _r(auc, 3), "series": series}, (m, X, va)


def saliency(ctx: Context, fitted) -> dict:
    if fitted is None:
        return {"status": "unavailable", "note": "Saliency explains the hazard model, which could not be trained here."}
    m, X, va = fitted
    Xv = X(va)
    grads = m.input_gradient(Xv, 0)
    imp = np.mean(np.abs(grads * Xv), axis=0)
    x_now = X(np.array([ctx.now]))
    g_now = (m.input_gradient(x_now, 0) * x_now)[0]
    total = imp.sum() or 1.0
    ranking = sorted(({"feature": f, "importance": _r(i / total, 4), "now_contribution": _r(c, 4)}
                      for f, i, c in zip(FEATURES, imp, g_now)), key=lambda r: -r["importance"])
    return {"status": "ok", "method": "mean |gradient × input| over the validation hours (logit units)",
            "ranking": ranking}


# ---------------------------------------------------------------- 5. autoencoder anomaly detector
def anomaly(ctx: Context) -> dict:
    tr, va = ctx.split(0)
    st, X = _std(ctx, STATE, np.concatenate([tr, va]))
    ae = MLP([len(STATE), 12, 4, 12, len(STATE)], activations=["tanh", "linear", "tanh"], seed=3, l2=1e-4)
    ae.fit(X(tr), X(tr), X(va), X(va), epochs=200, lr=3e-3)
    err = lambda idx: np.mean((ae.predict(X(idx)) - X(idx)) ** 2, axis=1)
    hist = err(np.concatenate([tr, va]))
    thr = float(np.percentile(hist, 99))
    ctx.register("anomaly", "Autoencoder anomaly detector", ae, "reconstruction", len(tr), len(va),
                 {"threshold_p99": _r(thr, 4), "val_recon_mse": _r(float(err(va).mean()), 4)})
    fut = ctx.future(24 * 7)
    e = err(fut) if len(fut) else np.array([])
    per = (ae.predict(X(fut)) - X(fut)) ** 2 if len(fut) else np.zeros((0, len(STATE)))
    series, flagged = [], []
    for i, ei, pf in zip(fut, e, per):
        row = {"t": ctx.t[i], "score": _r(ei, 4), "anomalous": bool(ei > thr)}
        series.append(row)
        if ei > thr:
            top = [STATE[j] for j in np.argsort(-pf)[:3]]
            flagged.append({**row, "drivers": top, "wind_mph": _r(ctx.s.v["wind_mph"][i]),
                            "temp_f": _r(ctx.s.v["temp_f"][i]), "rain_in": _r(ctx.s.v["rain_in"][i], 3),
                            "snow_in": _r(ctx.s.v["snow_in"][i], 3)})
    return {"threshold": _r(thr, 4), "history_p50": _r(float(np.median(hist)), 4), "series": series,
            "flagged": flagged[:40], "flagged_count": len(flagged)}


# ---------------------------------------------------------------- 6. regimes + 9. analog days
def regimes_and_analogs(ctx: Context):
    hist = np.arange(ctx.first, ctx.now + 1)
    st, X = _std(ctx, STATE, hist)
    ae = MLP([len(STATE), 16, 2, 16, len(STATE)], activations=["tanh", "linear", "tanh"], seed=9, l2=1e-4)
    cut = int(len(hist) * 0.85)
    ae.fit(X(hist[:cut]), X(hist[:cut]), X(hist[cut:]), X(hist[cut:]), epochs=200, lr=3e-3)
    ctx.register("regimes", "Weather-regime autoencoder (2-D latent) + k-means", ae, "embedding",
                 cut, len(hist) - cut, {"val_recon_mse": _r(ae.loss(X(hist[cut:]), X(hist[cut:])), 4)})
    Z = ae.hidden(X(hist), 1)
    k = 4
    C, lab = kmeans(Z, k, seed=0)
    v = ctx.s.v
    summaries = []
    for j in range(k):
        mask = hist[lab == j]
        if len(mask) == 0:
            continue
        s = {"id": j, "share": _r(len(mask) / len(hist), 3), "wind_mph": _r(v["wind_mph"][mask].mean()),
             "gust_mph": _r(v["gust_mph"][mask].mean()), "temp_f": _r(v["temp_f"][mask].mean(), 1),
             "rain_hours_pct": _r(100 * np.mean(v["rain_in"][mask] > 0.004), 1),
             "snow_hours_pct": _r(100 * np.mean(v["snow_in"][mask] > 0.004), 1),
             "cloud_pct": _r(v["cloud"][mask].mean(), 0), "centroid": [_r(c, 3) for c in C[j]]}
        s["name"] = _regime_name(s)
        summaries.append(s)
    seen: dict[str, int] = {}
    for s in sorted(summaries, key=lambda s: -s["share"]):
        seen[s["name"]] = seen.get(s["name"], 0) + 1
        if seen[s["name"]] > 1:
            s["name"] = f'{s["name"]} ({"II III IV".split()[seen[s["name"]] - 2]})'

    names = {s["id"]: s["name"] for s in summaries}
    fut = ctx.future(24 * 7)
    Zf = ae.hidden(X(fut), 1) if len(fut) else np.zeros((0, 2))
    lf = np.argmin(((Zf[:, None, :] - C[None]) ** 2).sum(-1), axis=1) if len(fut) else np.array([], int)
    rng = np.random.default_rng(0)
    pick = np.sort(rng.choice(len(hist), size=min(600, len(hist)), replace=False))
    points = [{"x": _r(Z[i, 0], 3), "y": _r(Z[i, 1], 3), "c": int(lab[i]), "kind": "past"} for i in pick]
    points += [{"x": _r(z[0], 3), "y": _r(z[1], 3), "c": int(c), "kind": "forecast", "t": ctx.t[i]}
               for i, z, c in zip(fut, Zf, lf)]
    timeline = [{"t": ctx.t[i], "regime": int(c), "name": names.get(int(c))} for i, c in zip(fut, lf)]
    regimes = {"k": k, "regimes": summaries, "points": points, "timeline": timeline}

    # 9. analog days: mean latent vector per UTC day; nearest past days for each upcoming day
    def day_key(i):
        return ctx.s.times[i].date()
    past_days, fut_days = {}, {}
    for i, z in zip(hist, Z):
        past_days.setdefault(day_key(i), []).append((i, z))
    for i, z in zip(fut, Zf):
        fut_days.setdefault(day_key(i), []).append((i, z))
    today = ctx.s.times[ctx.now].date()
    past = {d: rows for d, rows in past_days.items() if len(rows) >= 20 and d < today}
    p_keys = list(past)
    P = np.array([np.mean([z for _, z in past[d]], axis=0) for d in p_keys]) if p_keys else np.zeros((0, 2))

    def day_stats(idx):
        idx = np.array(idx)
        return {"max_wind_mph": _r(v["wind_mph"][idx].max()), "max_gust_mph": _r(v["gust_mph"][idx].max()),
                "rain_in": _r(v["rain_in"][idx].sum(), 2), "snow_in": _r(v["snow_in"][idx].sum(), 2),
                "max_level": LABELS[int(ctx.levels[idx].max())]}
    analogs = []
    for d, rows in sorted(fut_days.items()):
        if len(rows) < 12 or not len(P):
            continue
        q = np.mean([z for _, z in rows], axis=0)
        dist = np.sqrt(((P - q) ** 2).sum(1))
        top = np.argsort(dist)[:3]
        scale = float(np.median(dist)) or 1.0
        analogs.append({"date": d.isoformat(), "forecast": day_stats([i for i, _ in rows]),
                        "matches": [{"date": p_keys[j].isoformat(), "similarity": _r(math.exp(-dist[j] / scale), 3),
                                     "observed": day_stats([i for i, _ in past[p_keys[j]]])} for j in top]})
    return regimes, {"days": analogs[:7]}


def _regime_name(s: dict) -> str:
    if s["snow_hours_pct"] and s["snow_hours_pct"] > 15:
        return "Snowy"
    if s["rain_hours_pct"] and s["rain_hours_pct"] > 30:
        return "Wet & unsettled"
    if s["wind_mph"] and s["wind_mph"] > 16:
        return "Windy"
    if s["temp_f"] is not None and s["temp_f"] < 32:
        return "Cold & calm"
    if s["cloud_pct"] is not None and s["cloud_pct"] < 35:
        return "Clear & calm"
    return "Overcast & calm"


# ---------------------------------------------------------------- 7. precipitation type
PTYPES = ["none", "rain", "snow"]


def _ptype(v, i):
    if v["snow_in"][i] > 0.004:
        return 2
    if v["rain_in"][i] > 0.004:
        return 1
    return 0


def precip_type(ctx: Context) -> dict:
    tr, va = ctx.split(0)
    v = ctx.s.v
    y = np.array([_ptype(v, i) for i in range(ctx.s.n)])
    present = sorted(set(y[np.concatenate([tr, va])].tolist()))
    counts = {PTYPES[c]: int(np.sum(y[np.concatenate([tr, va])] == c)) for c in range(3)}
    fut = ctx.future(24 * 7)
    nwp = [{"t": ctx.t[i], "forecast": PTYPES[y[i]]} for i in fut]
    if len(present) < 2:
        return {"status": "single_class", "history_counts": counts, "series": nwp,
                "note": f"Every past hour here was '{PTYPES[present[0]]}', so the classifier has nothing to separate."}
    _, X = _std(ctx, THERMO, tr)
    oh = lambda idx: np.eye(len(present))[[present.index(c) for c in y[idx]]]
    m = MLP([len(THERMO), 24, 12, len(present)], head="softmax", seed=13)
    m.fit(X(tr), oh(tr), X(va), oh(va), epochs=200, lr=3e-3)
    acc = float(np.mean(m.predict(X(va)).argmax(1) == oh(va).argmax(1))) if len(va) else None
    majority = max(present, key=lambda c: np.sum(y[tr] == c))
    acc_major = float(np.mean(y[va] == majority)) if len(va) else None
    ctx.register("precip_type", "Precipitation-type classifier", m, "classification", len(tr), len(va),
                 {"accuracy": _r(acc, 3), "majority_accuracy": _r(acc_major, 3)})
    P = m.predict(X(fut)) if len(fut) else np.zeros((0, len(present)))
    series = []
    for row, p in zip(nwp, P):
        probs = {PTYPES[c]: _r(pi, 3) for c, pi in zip(present, p)}
        series.append({**row, "neural": PTYPES[present[int(p.argmax())]], "probs": probs})
    agree = float(np.mean([s["neural"] == s["forecast"] for s in series])) if series else None
    return {"status": "ok", "history_counts": counts, "accuracy": _r(acc, 3), "majority_accuracy": _r(acc_major, 3),
            "agreement_with_forecast": _r(agree, 3), "series": series}


# ---------------------------------------------------------------- run everything
def run_lab(s: LiveSeries, load_lbs: int) -> dict:
    started = time.perf_counter()
    ctx = Context(s, load_lbs)
    out = {"latitude": s.latitude, "longitude": s.longitude, "load_lbs": load_lbs,
           "fetched_at": s.fetched_at.isoformat(), "now": ctx.t[ctx.now],
           "history_hours": int(ctx.now + 1), "forecast_hours": int(s.n - ctx.now - 1),
           "validation_days": VAL_DAYS, "source": "open-meteo",
           "data_note": "Past hours are Open-Meteo's best-estimate model data for those hours (not station "
                        "observations); future hours are the live forecast. Risk levels always come from the "
                        "rule engine; the networks add context and never override it."}
    out["wind_nowcast"] = wind_nowcast(ctx)
    out["gust"] = gust_estimator(ctx)
    out["risk_outlook"] = risk_outlook(ctx)
    out["hazard"], fitted = hazard_onset(ctx)
    out["saliency"] = saliency(ctx, fitted)
    out["anomaly"] = anomaly(ctx)
    out["regimes"], out["analogs"] = regimes_and_analogs(ctx)
    out["precip_type"] = precip_type(ctx)
    out["models"] = ctx.models
    out["runtime_seconds"] = round(time.perf_counter() - started, 2)
    return out
