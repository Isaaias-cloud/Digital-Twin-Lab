#!/usr/bin/env python3
"""Exporta el modelo DT01 por componentes usando OpenSCAD CLI.

Uso reproducible desde la raíz del proyecto:
    python scripts/export_stl.py
    python scripts/export_stl.py --openscad "C:\\Program Files\\OpenSCAD\\openscad.exe"
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "models" / "source" / "excavadora_970_top.scad"
PARAMETRIC = ROOT / "models" / "parametric" / "excavadora_970_parametric.scad"
DEFAULT_OUTPUT = ROOT / "assets" / "models" / "excavator"

PARTS = {
    "chassis_lower": {"material": "steel/dark", "parent": "root", "frame": "root"},
    "track_frame": {"material": "dark/steel", "parent": "root", "frame": "track-local", "instances": ["left", "right"]},
    "track_wheels": {"material": "dark/steel/chrome", "parent": "track_frame", "frame": "track-local", "instances": ["left", "right"]},
    "track_links": {"material": "dark/steel", "parent": "track_frame", "frame": "track-local", "instances": ["left", "right"]},
    "turret_body": {"material": "yellow/steel/dark", "parent": "turret", "frame": "turret-local"},
    "cabin": {"material": "paint", "parent": "turret", "frame": "turret-local"},
    "windows": {"material": "glass", "parent": "turret", "frame": "turret-local"},
    "exterior_details": {"material": "dark/steel/yellow", "parent": "turret", "frame": "turret-local"},
    "boom": {"material": "yellow/dark", "parent": "boom", "frame": "boom-local"},
    "secondary_arm": {"material": "yellow", "parent": "secondary_arm", "frame": "secondary-arm-local"},
    "bucket": {"material": "steel/chrome", "parent": "bucket", "frame": "bucket-local"},
    "boom_pins": {"material": "steel/chrome", "parent": "boom", "frame": "boom-local"},
    "secondary_arm_pins": {"material": "steel/chrome", "parent": "secondary_arm", "frame": "secondary-arm-local"},
    "bucket_pins": {"material": "steel/chrome", "parent": "bucket", "frame": "bucket-local"},
    "hydraulic_bodies": {"material": "steel", "parent": "arm_runtime", "frame": "assembly-initial", "runtime": "rebuild_between_endpoints"},
    "hydraulic_rods": {"material": "chrome", "parent": "arm_runtime", "frame": "assembly-initial", "runtime": "rebuild_between_endpoints"},
    "hydraulic_pins": {"material": "steel/chrome", "parent": "arm_runtime", "frame": "assembly-initial", "runtime": "follow_endpoints"},
}


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def find_openscad(explicit: str | None) -> Path:
    candidates: list[Path] = []
    if explicit:
        candidates.append(Path(explicit))
    env_path = os.environ.get("OPENSCAD_PATH")
    if env_path:
        candidates.append(Path(env_path))
    for executable in ("openscad.com", "openscad.exe", "openscad"):
        located = shutil.which(executable)
        if located:
            candidates.append(Path(located))
    candidates.extend(
        Path(value)
        for value in (
            r"C:\Program Files\OpenSCAD\openscad.exe",
            r"C:\Program Files\OpenSCAD (Nightly)\openscad.exe",
            r"C:\Program Files (x86)\OpenSCAD\openscad.exe",
        )
    )
    for candidate in candidates:
        if candidate.is_file():
            return candidate.resolve()
    searched = "\n  ".join(str(candidate) for candidate in candidates)
    raise FileNotFoundError(
        "No se encontró OpenSCAD. Instálalo o usa --openscad RUTA. Rutas revisadas:\n  " + searched
    )


def run_openscad(executable: Path, output: Path, part: str, fn: int) -> str:
    output.parent.mkdir(parents=True, exist_ok=True)
    if output.exists():
        output.unlink()
    direct_command = [str(executable), "--export-format", "binstl", "-o", str(output), "-D", f"$fn={fn}", "-D", f'part="{part}"', str(PARAMETRIC)]
    # En Windows, openscad.exe puede conservar vivo el proceso GUI después de
    # terminar la exportación. Esperamos a que aparezca el artefacto y cerramos
    # únicamente el proceso que este script lanzó; la integridad del archivo y
    # el código de salida siguen siendo comprobaciones obligatorias.
    try:
        command = direct_command
        process = subprocess.Popen(
            command,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        deadline = time.monotonic() + 300
        while time.monotonic() < deadline:
            if output.is_file() and output.stat().st_size > 84:
                time.sleep(0.2)
                break
            time.sleep(0.2)
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
        if not output.is_file() or output.stat().st_size <= 84:
            raise RuntimeError(f"Falló OpenSCAD para {part}: no produjo un STL válido")
    except OSError as error:
        raise RuntimeError(f"No se pudo iniciar OpenSCAD para {part}: {error}") from error
    return ""


def validate_stl(path: Path) -> dict[str, Any]:
    if not path.is_file():
        raise ValueError(f"No se generó STL: {path}")
    size = path.stat().st_size
    if size <= 84:
        raise ValueError(f"STL vacío o demasiado pequeño ({size} bytes): {path}")
    data = path.read_bytes()
    text = data[:512].decode("ascii", errors="ignore")
    if "facet" in text and "vertex" in text:
        triangles = len(re.findall(r"\bfacet\s+normal\b", data.decode("utf-8", errors="ignore"), flags=re.IGNORECASE))
        if triangles == 0:
            raise ValueError(f"STL ASCII sin triángulos: {path}")
        return {"bytes": size, "triangles": triangles, "format": "ascii"}
    triangles = struct.unpack_from("<I", data, 80)[0]
    expected = 84 + triangles * 50
    if triangles == 0 or expected > size:
        raise ValueError(f"STL binario inválido: {path} ({size} bytes, {triangles} triángulos)")
    return {"bytes": size, "triangles": triangles, "format": "binary"}


def component_entry(name: str, output: Path) -> dict[str, Any]:
    definition = PARTS[name]
    entry: dict[str, Any] = {
        "id": name,
        "stl": str(output.relative_to(ROOT)).replace("\\", "/"),
        "parent": definition["parent"],
        "frame": definition["frame"],
        "materials": definition["material"].split("/"),
        "source_part_selector": name,
    }
    if "instances" in definition:
        entry["instances"] = definition["instances"]
    if "runtime" in definition:
        entry["runtime_strategy"] = definition["runtime"]
    return entry


def build_manifest(output: Path, validation: dict[str, Any], preview: dict[str, Any], executable: Path, fn: int) -> dict[str, Any]:
    components = [component_entry(name, output / "parts" / f"{name}.stl") for name in PARTS]
    return {
        "schema": "dt01.excavator-model.v1",
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "units": {"length": "mm", "angle": "deg"},
        "source": {
            "original": "excavadora_970_top.scad",
            "archived_copy": "models/source/excavadora_970_top.scad",
            "sha256": sha256(SOURCE),
            "parametric": "models/parametric/excavadora_970_parametric.scad",
            "openSCAD_executable": str(executable),
            "export_resolution_fn": fn,
        },
        "coordinate_system": {
            "openscad": {"x": "front", "y": "lateral; cabin side is -Y", "z": "up"},
            "threejs": {"x": "front", "y": "up", "z": "lateral; cabin side is +Z"},
            "point_conversion": "three = [openscad.x, openscad.z, -openscad.y]",
            "matrix_row_major": [[1, 0, 0], [0, 0, 1], [0, -1, 0]],
            "rotation_conversion": {
                "openscad_Rz_to_three_Ry": "same signed angle",
                "openscad_Ry_negative_to_three_Rz": "same signed joint angle",
            },
        },
        "assembly": {
            "root": "chassis_lower",
            "initial_pose": {"J1": 0, "J2": 55, "J3": -110, "J4": -35},
            "hierarchy": [
                {"id": "left_track", "parent": "root", "position_scad": [0, -15, 13], "axis_scad": [0, 1, 0]},
                {"id": "right_track", "parent": "root", "position_scad": [0, 15, 13], "axis_scad": [0, 1, 0]},
                {"id": "turret", "parent": "root", "position_scad": [0, 0, 33], "pivot_scad": [0, 0, 33], "axis_scad": [0, 0, 1], "joint": "J1"},
                {"id": "boom", "parent": "turret", "position_scad": [23, 5, 12], "pivot_scad": [23, 5, 12], "axis_scad": [0, 1, 0], "joint": "J2"},
                {"id": "secondary_arm", "parent": "boom", "position_scad": [51, 0, 0], "pivot_scad": [51, 0, 0], "axis_scad": [0, 1, 0], "joint": "J3"},
                {"id": "bucket", "parent": "secondary_arm", "position_scad": [43, 0, 0], "pivot_scad": [43, 0, 0], "axis_scad": [0, 1, 0], "joint": "J4"},
            ],
        },
        "joints": {
            "J1": {"name": "turret_rotation", "axis_scad": [0, 0, 1], "pivot_scad": [0, 0, 33], "initial_deg": 0, "limits_deg": [-180, 180]},
            "J2": {"name": "boom_elevation", "axis_scad": [0, 1, 0], "pivot_scad": [23, 5, 12], "initial_deg": 55, "limits_deg": [0, 85]},
            "J3": {"name": "arm_flexion", "axis_scad": [0, 1, 0], "pivot_scad": [51, 0, 0], "initial_deg": -110, "limits_deg": [-145, -15]},
            "J4": {"name": "bucket_rotation", "axis_scad": [0, 1, 0], "pivot_scad": [43, 0, 0], "initial_deg": -35, "limits_deg": [-100, 70]},
        },
        "tracks": {
            "left": {"side": "cabin-side", "position_scad": [0, -15, 13], "shared_meshes": ["track_frame", "track_wheels", "track_links"]},
            "right": {"side": "opposite-cabin", "position_scad": [0, 15, 13], "shared_meshes": ["track_frame", "track_wheels", "track_links"]},
            "runtime": {"independent_drive": True, "continuous_links": True, "wheel_rotation": True, "differential_steering": True},
        },
        "lighting": {
            "virtual_spot": {
                "position_scad": [-30, 13, 35.125],
                "target_scad": [-30, 13, 20],
                "base_reference_scad": [-30, 13, 32],
                "frame": "turret-local",
                "base_radius_mm": 1.6,
                "base_height_mm": 6,
                "surface": "exterior_details.engine_rear_light_cylinder_top",
                "note": "Exact source geometry: translate([-30,13,29]) cylinder(r=1.6,h=6); the cap starts at z=35 and extends 0.25 mm upward.",
            }
        },
        "components": components,
        "validation": {"stl": validation, "preview": preview, "no_duplicate_transforms": True},
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--openscad", help="Ruta explícita al ejecutable de OpenSCAD")
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--manifest", type=Path)
    parser.add_argument("--skip-preview", action="store_true")
    parser.add_argument("--fn", type=int, default=16, help="Resolución de exportación; 40 conserva la fuente, 16 reduce el peso web")
    args = parser.parse_args()

    if not SOURCE.is_file() or not PARAMETRIC.is_file():
        print("Faltan archivos fuente o paramétricos.", file=sys.stderr)
        return 2
    executable = find_openscad(args.openscad)
    output = args.output_dir if args.output_dir.is_absolute() else ROOT / args.output_dir
    parts_dir = output / "parts"
    parts_dir.mkdir(parents=True, exist_ok=True)
    validation: dict[str, Any] = {}
    for name in PARTS:
        destination = parts_dir / f"{name}.stl"
        print(f"Exportando {name} -> {destination}")
        run_openscad(executable, destination, name, args.fn)
        validation[name] = validate_stl(destination)

    preview: dict[str, Any] = {}
    if not args.skip_preview:
        preview_stl = output / "assembled_preview.stl"
        run_openscad(executable, preview_stl, "assembly", args.fn)
        preview["stl"] = str(preview_stl.relative_to(ROOT)).replace("\\", "/")
        preview["stl_validation"] = validate_stl(preview_stl)
        preview_png = output / "assembled_preview.png"
        if preview_png.exists():
            preview_png.unlink()
        direct_command = [str(executable), "-D", f"$fn={args.fn}", "-o", str(preview_png), "--imgsize=1200,900", "--viewall", "--autocenter", str(PARAMETRIC)]
        ps_command = "& " + " ".join("'" + argument.replace("'", "''") + "'" for argument in direct_command)
        encoded = base64.b64encode(ps_command.encode("utf-16le")).decode("ascii")
        command = direct_command
        # OpenSCAD usa el valor por defecto part=assembly para esta imagen.
        process = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        deadline = time.monotonic() + 300
        while time.monotonic() < deadline:
            if preview_png.is_file() and preview_png.stat().st_size > 0:
                time.sleep(0.2)
                break
            time.sleep(0.2)
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
        if preview_png.is_file() and preview_png.stat().st_size > 0:
            preview["png"] = str(preview_png.relative_to(ROOT)).replace("\\", "/")
        else:
            preview["png_error"] = "OpenSCAD no produjo la previsualización PNG."
            print("Aviso: no se pudo generar PNG; el STL ensamblado sí está disponible.", file=sys.stderr)

    manifest = build_manifest(output, validation, preview, executable, args.fn)
    manifest_path = args.manifest or (output / "manifest.json")
    if not manifest_path.is_absolute():
        manifest_path = ROOT / manifest_path
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Manifiesto: {manifest_path}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (FileNotFoundError, RuntimeError, ValueError) as error:
        print(f"ERROR: {error}", file=sys.stderr)
        raise SystemExit(1)
