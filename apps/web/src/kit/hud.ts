import * as THREE from "three";

const a = new THREE.Vector3();
const b = new THREE.Vector3();

/**
 * Turn a HUD panel see-through while a player stands behind it, so nobody is lost under the scoreboard. Call it every
 * frame. `feet`: where the players stand; `tall`: their height, m. `view`: which of `of` side-by-side views `cam` draws.
 */
export function seeThrough(panels: (Element | null)[], cam: THREE.Camera, feet: Iterable<THREE.Vector3>, tall: number, view = 0, of = 1) {
  const root = document.querySelector(".stage");
  if (!root) return;
  const r = root.getBoundingClientRect();
  const w = r.width / of;
  const boxes: number[][] = [];
  for (const f of feet) {
    a.copy(f).project(cam);
    b.copy(f).setY(f.y + tall).project(cam);
    const [y0, y1] = [b.y, a.y].map((y) => r.top + (0.5 - y / 2) * r.height);
    const x = r.left + w * view + (a.x / 2 + 0.5) * w;
    const half = (y1 - y0) * 0.3;
    boxes.push([x - half, y0, x + half, y1]);
  }
  for (const p of panels) {
    if (!p) continue;
    const q = p.getBoundingClientRect();
    const m = p.classList.contains("behind") ? 12 : 4; // leaves later than it comes: no flicker at the edge
    p.classList.toggle("behind", q.width > 0 && boxes.some(([x0, y0, x1, y1]) => x1 > q.left - m && x0 < q.right + m && y1 > q.top - m && y0 < q.bottom + m));
  }
}
