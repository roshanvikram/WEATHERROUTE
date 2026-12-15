"""Build all dataset artefacts: cleaned data, quality report, insights, model evaluation, audit markdown.

Run with:  python manage.py build_dataset_reports
The raw file in data/raw is only read, never modified.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

from . import insights, modeling, quality
from .cleaning import clean_hourly, issue_time_of, model_view, to_risk_inputs
from .loader import load_export

REPO_ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = REPO_ROOT / "data" / "raw"
PROCESSED_DIR = REPO_ROOT / "data" / "processed"


def build(raw_path: Path | None = None, out_dir: Path = PROCESSED_DIR, docs_dir: Path | None = REPO_ROOT / "docs"):
    raw_path = raw_path or sorted(RAW_DIR.glob("*.csv"))[0]
    out_dir.mkdir(parents=True, exist_ok=True)
    export = load_export(raw_path)
    section, cleaned, clean_report = clean_hourly(export)
    view = model_view(section, cleaned)
    us = to_risk_inputs(view)

    us_out = us.copy()
    us_out.index.name = "time_utc"
    us_out.round(4).to_csv(out_dir / "hourly_best_match_clean.csv")

    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "file": {"name": raw_path.name, "size_bytes": export.file_size_bytes, "lines": export.total_lines,
                 "sha256": quality.sha256(raw_path), "format": "Open-Meteo multi-section CSV"},
        "metadata": export.metadata,
        "sections": quality.section_summary(export),
        "models": section.models,
        "variables": quality.variable_catalog(export),
        "content": quality.content_flags(export, clean_report),
        "cleaning": clean_report.to_dict(),
        "missing_by_model": quality.missing_report(export),
        "distribution_best_match": quality.distribution_report(view, us),
        "correlation_best_match": quality.correlation_report(us),
        "outliers": quality.outlier_report(export),
    }
    issue = issue_time_of(export)
    ins = {
        "location": {"latitude": export.metadata.get("latitude"), "longitude": export.metadata.get("longitude"),
                     "elevation_m": export.metadata.get("elevation"), "name": "Berlin, Germany (dataset point)"},
        "periods": {"issue_time": clean_report.issue_time,
                    "archived": [str(us[us.period == "archived"].index.min()), str(us[us.period == "archived"].index.max())],
                    "forecast_snapshot": [str(us[us.period == "forecast"].index.min()), str(us[us.period == "forecast"].index.max())]},
        "risk_backtest": insights.risk_backtest(us),
        "temporal_patterns": insights.temporal_patterns(us),
        "gust_factor": insights.gust_factor(us),
        "weather_codes": insights.weather_code_frequency(us),
        "model_agreement": insights.model_agreement(export, issue),
        "usage_note": ("Historical insights for one location only. Never used as a forecast for a route; "
                       "live route weather comes from the Open-Meteo forecast API."),
    }
    model_eval = modeling.evaluate(us)

    (out_dir / "quality_report.json").write_text(json.dumps(report, indent=2, default=str))
    (out_dir / "insights.json").write_text(json.dumps(ins, indent=2, default=str))
    (out_dir / "model_evaluation.json").write_text(json.dumps(model_eval, indent=2, default=str))
    if docs_dir is not None:
        from .audit_markdown import render
        docs_dir.mkdir(parents=True, exist_ok=True)
        (docs_dir / "dataset_audit.md").write_text(render(report, ins, model_eval))
    return report, ins, model_eval
