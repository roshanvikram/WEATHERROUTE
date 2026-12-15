from pathlib import Path

from django.core.management.base import BaseCommand

from data_pipeline.build import build


class Command(BaseCommand):
    help = "Audit, clean and analyse the Open-Meteo dataset in data/raw; write data/processed and docs/dataset_audit.md"

    def add_arguments(self, parser):
        parser.add_argument("--raw", type=Path, default=None, help="Path to the raw CSV (default: first in data/raw)")

    def handle(self, *args, raw=None, **options):
        report, insights, model_eval = build(raw)
        sec = {s["section"]: s["rows"] for s in report["sections"]}
        self.stdout.write(self.style.SUCCESS(
            f"Built dataset reports: sections={sec}, models={len(report['models'])}, "
            f"archived hours={report['cleaning']['archived_rows']}, forecast hours={report['cleaning']['forecast_rows']}"))
        self.stdout.write(f"Model evaluation: {model_eval['conclusion']}")
