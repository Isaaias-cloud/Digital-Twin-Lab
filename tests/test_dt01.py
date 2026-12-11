import hashlib
import json
import sys
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PARTS = ROOT / "assets" / "models" / "excavator" / "parts"
MANIFEST_PATH = ROOT / "assets" / "models" / "excavator" / "manifest.json"
sys.path.insert(0, str(ROOT / "scripts"))
from export_stl import validate_stl  # noqa: E402


EXPECTED_PARTS = {
    "chassis_lower", "track_frame", "track_wheels", "track_links",
    "turret_body", "cabin", "windows", "exterior_details", "boom",
    "secondary_arm", "bucket", "boom_pins", "secondary_arm_pins",
    "bucket_pins", "hydraulic_bodies", "hydraulic_rods", "hydraulic_pins",
}


class DT01ModelTests(unittest.TestCase):
    def test_manifest_has_required_kinematics(self):
        manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        self.assertEqual(manifest["units"]["length"], "mm")
        self.assertEqual(set(manifest["joints"]), {"J1", "J2", "J3", "J4"})
        for joint in manifest["joints"].values():
            self.assertEqual(len(joint["pivot_scad"]), 3)
            self.assertEqual(len(joint["axis_scad"]), 3)
            self.assertEqual(len(joint["limits_deg"]), 2)
        self.assertIn("point_conversion", manifest["coordinate_system"])

    def test_all_component_stl_are_non_empty(self):
        manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        ids = {component["id"] for component in manifest["components"]}
        self.assertEqual(ids, EXPECTED_PARTS)
        for component in manifest["components"]:
            path = ROOT / component["stl"]
            result = validate_stl(path)
            self.assertGreater(result["triangles"], 0, component["id"])

    def test_preview_exists(self):
        manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        self.assertTrue((ROOT / manifest["validation"]["preview"]["stl"]).is_file())
        self.assertTrue((ROOT / manifest["validation"]["preview"]["png"]).is_file())

    def test_original_and_archived_copy_match(self):
        original = ROOT / "excavadora_970_top.scad"
        archived = ROOT / "models" / "source" / "excavadora_970_top.scad"
        digest = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
        self.assertEqual(digest(original), digest(archived))


if __name__ == "__main__":
    unittest.main()
