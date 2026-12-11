import { MeshStandardMaterial, MeshPhongMaterial } from "three";

const COLORS = {
  yellow: 0xff9609,
  dark: 0x212424,
  steel: 0x6b706e,
  glass: 0x213840,
  chrome: 0xb8bdbf,
  paint: 0xe8e8dc,
};

const MATERIAL_BY_COMPONENT = {
  chassis_lower: ["steel", "dark"],
  track_frame: ["dark"],
  track_wheels: ["dark"],
  track_links: ["dark"],
  turret_body: ["yellow"],
  cabin: ["paint"],
  windows: ["glass"],
  exterior_details: ["dark"],
  boom: ["yellow"],
  secondary_arm: ["yellow"],
  bucket: ["steel"],
  boom_pins: ["chrome"],
  secondary_arm_pins: ["chrome"],
  bucket_pins: ["chrome"],
  hydraulic_bodies: ["steel"],
  hydraulic_rods: ["chrome"],
  hydraulic_pins: ["chrome"],
};

export function createMaterial(componentId, manifest) {
  const names = MATERIAL_BY_COMPONENT[componentId] ?? manifest.components.find((item) => item.id === componentId)?.materials ?? ["steel"];
  const color = COLORS[names[0]] ?? COLORS.steel;
  if (componentId === "windows") {
    return new MeshPhongMaterial({ color, transparent: true, opacity: 0.62, shininess: 110, side: 2 });
  }
  return new MeshStandardMaterial({ color, roughness: componentId.includes("pins") ? 0.28 : 0.62, metalness: ["steel", "chrome"].includes(names[0]) ? 0.68 : 0.08 });
}

export function createHydraulicMaterial(kind) {
  return new MeshStandardMaterial({
    color: kind === "rod" ? COLORS.chrome : COLORS.steel,
    roughness: kind === "rod" ? 0.22 : 0.38,
    metalness: 0.78,
  });
}
