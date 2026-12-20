import * as THREE from "three";

/** A word that floats in the scene and always shows (through roofs too): names over heads, the score over a coop. */
export interface Tag {
  sprite: THREE.Sprite;
  set(text: string, color: string): void;
}
export function tag(height: number): Tag {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const g = c.getContext("2d")!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true }));
  sprite.scale.set(height * 4, height, 1);
  sprite.renderOrder = 10;
  let last = "";
  return {
    sprite,
    set(text, color) {
      if (text + color === last) return;
      last = text + color;
      g.clearRect(0, 0, 512, 128);
      g.font = "800 84px system-ui, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.lineWidth = 16;
      g.lineJoin = "round";
      g.strokeStyle = "#2e2530";
      g.strokeText(text, 256, 68, 496); // canvas text: an untrusted name is only ever drawn, never parsed
      g.fillStyle = color;
      g.fillText(text, 256, 68, 496);
      tex.needsUpdate = true;
    },
  };
}
