"""Parser for Open-Meteo multi-section CSV exports.

An Open-Meteo CSV export is not a single table. It contains:
  1. a location metadata block (latitude, longitude, elevation, timezone ...),
  2. a blank line,
  3. one or more data sections, each starting with a header row whose first
     column is ``time``. Sections are detected by their header row, and their
     kind (current / minutely_15 / hourly / daily) is inferred from the time
     values — nothing about the column set is assumed.

Column names follow ``<variable>_<model> (<unit>)``, e.g.
``wind_speed_10m_ecmwf_ifs (km/h)``. Variables are discovered from the
``_best_match`` columns, and the model suffix is whatever follows the
variable name. Units are taken from the header, never assumed.
"""
from __future__ import annotations

import csv
import io
import re
from dataclasses import dataclass, field
from pathlib import Path

import pandas as pd

COLUMN_RE = re.compile(r"^(?P<name>.+?) \((?P<unit>.*)\)$")
REFERENCE_MODEL = "best_match"


@dataclass
class ColumnInfo:
    column: str
    variable: str
    model: str
    unit: str


@dataclass
class Section:
    kind: str
    frame: pd.DataFrame            # raw wide frame, time column parsed
    columns: list[ColumnInfo]
    first_line: int                # 1-based line number of header in the file

    @property
    def models(self) -> list[str]:
        return list(dict.fromkeys(c.model for c in self.columns))

    @property
    def variables(self) -> list[str]:
        return list(dict.fromkeys(c.variable for c in self.columns))

    def units(self) -> dict[str, str]:
        """variable -> unit, taken from the reference model when available (other models may say 'undefined')."""
        out = {c.variable: c.unit for c in self.columns if c.model == REFERENCE_MODEL}
        for c in self.columns:
            if out.get(c.variable, "undefined") == "undefined" and c.unit != "undefined":
                out[c.variable] = c.unit
        return out

    def model_frame(self, model: str, variables: list[str] | None = None) -> pd.DataFrame:
        """Return a time-indexed frame of one model's variables (numeric)."""
        cols = {c.column: c.variable for c in self.columns
                if c.model == model and (variables is None or c.variable in variables)}
        df = self.frame[["time", *cols.keys()]].rename(columns=cols).set_index("time")
        return df.apply(pd.to_numeric, errors="coerce")


@dataclass
class OpenMeteoExport:
    path: Path
    metadata: dict
    sections: dict[str, Section] = field(default_factory=dict)
    total_lines: int = 0
    file_size_bytes: int = 0


def _split_columns(columns: list[str]) -> list[ColumnInfo]:
    parsed = []
    for col in columns:
        m = COLUMN_RE.match(col)
        name, unit = (m.group("name"), m.group("unit")) if m else (col, "")
        parsed.append((col, name, unit))
    variables = sorted({name[: -len("_" + REFERENCE_MODEL)] for _, name, _ in parsed
                        if name.endswith("_" + REFERENCE_MODEL)}, key=len, reverse=True)
    out = []
    for col, name, unit in parsed:
        var = next((v for v in variables if name.startswith(v + "_")), None)
        if var is None:
            out.append(ColumnInfo(col, name, "single", unit))
        else:
            out.append(ColumnInfo(col, var, name[len(var) + 1:], unit))
    return out


def _infer_kind(times: pd.Series) -> str:
    raw = times.astype(str)
    if raw.str.len().max() <= 10:
        return "daily"
    if len(times) == 1:
        return "current"
    step = pd.to_datetime(raw).diff().dropna().mode()
    if not step.empty and step.iloc[0] == pd.Timedelta(minutes=15):
        return "minutely_15"
    return "hourly"


def load_export(path: str | Path) -> OpenMeteoExport:
    path = Path(path)
    text = path.read_text(encoding="utf-8")
    lines = text.splitlines()
    export = OpenMeteoExport(path=path, metadata={}, total_lines=len(lines), file_size_bytes=path.stat().st_size)

    header_idx = [i for i, line in enumerate(lines) if line.startswith("time,")]
    if not header_idx:
        raise ValueError(f"{path} does not look like an Open-Meteo export: no 'time' header row found")

    # Metadata block: everything before the first non-empty gap / first section.
    meta_lines = [ln for ln in lines[: header_idx[0]] if ln.strip()]
    if len(meta_lines) >= 2:
        rows = list(csv.reader(meta_lines[:2]))
        for k, v in zip(rows[0], rows[1]):
            try:
                export.metadata[k] = float(v) if k in ("latitude", "longitude", "elevation", "utc_offset_seconds") else v
            except ValueError:
                export.metadata[k] = v

    bounds = header_idx + [len(lines)]
    for start, end in zip(bounds[:-1], bounds[1:]):
        chunk = [ln for ln in lines[start:end] if ln.strip()]
        frame = pd.read_csv(io.StringIO("\n".join(chunk)), na_values=["NaN", "nan", ""], low_memory=False)
        kind = _infer_kind(frame["time"])
        if kind == "daily":
            frame["time"] = pd.to_datetime(frame["time"], format="%Y-%m-%d")
        else:
            frame["time"] = pd.to_datetime(frame["time"], format="%Y-%m-%dT%H:%M")
        name = kind if kind not in export.sections else f"{kind}_{len(export.sections)}"
        export.sections[name] = Section(name, frame, _split_columns(list(frame.columns[1:])), start + 1)
    return export
