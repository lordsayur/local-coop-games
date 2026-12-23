import * as THREE from "three";

/** A little drawing that floats in the scene and always shows (through roofs too). `draw` repaints it only when `key` changes. */
export interface Card {
  sprite: THREE.Sprite;
  draw(key: string, paint: (g: CanvasRenderingContext2D) => void): void;
  dispose(): void;
}
/** A card of w x h pixels, `height` metres tall in the scene. */
export function card(w: number, h: number, height: number): Card {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set((height * w) / h, height, 1);
  sprite.renderOrder = 10;
  let last = "";
  return {
    sprite,
    draw(key, paint) {
      if (key === last) return;
      last = key;
      g.clearRect(0, 0, w, h);
      paint(g);
      tex.needsUpdate = true;
    },
    dispose() {
      sprite.removeFromParent();
      tex.dispose();
      mat.dispose();
    },
  };
}

/** A word that floats in the scene: names over heads, the score over a coop. */
export interface Tag {
  sprite: THREE.Sprite;
  set(text: string, color: string): void;
}
export function tag(height: number): Tag {
  const c = card(512, 128, height);
  return {
    sprite: c.sprite,
    set: (text, color) =>
      c.draw(text + color, (g) => {
        g.font = "800 84px system-ui, sans-serif";
        g.lineWidth = 16;
        g.strokeStyle = "#2e2530";
        g.strokeText(text, 256, 68, 496); // canvas text: an untrusted name is only ever drawn, never parsed
        g.fillStyle = color;
        g.fillText(text, 256, 68, 496);
      }),
  };
}
