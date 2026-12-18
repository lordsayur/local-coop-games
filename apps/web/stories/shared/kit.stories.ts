import type { Meta, StoryObj } from "@storybook/html-vite";
import * as THREE from "three";
import { expect, waitFor } from "storybook/test";
import { KIT, loadKit, type KitName } from "../../src/kit";
import { Particles } from "../../src/kit/particles";
import { stage } from "../../src/kit/stage";
import { own } from "../harness";

interface Args {
  night: boolean;
  spin: boolean;
}
/** What the story exposes to its `play` test. */
interface Kit {
  size: Record<string, THREE.Vector3>;
  min: Record<string, number>;
  particles: Particles;
}

// where each piece stands in the lineup (x, metres)
const AT: [KitName, number][] = [["coin", -8], ["crate", -6.2], ["rock", -3.8], ["block", -1], ["bridge", 1.6], ["tree", 4.4], ["tower", 7.8]];
const GOLD = 0xffd86b;

const meta: Meta<Args> = {
  title: "Kit/Prototype objects",
  parameters: { layout: "fullscreen" },
  args: { night: false, spin: true },
  render: (args) => {
    const el = document.createElement("div");
    el.style.cssText = "position:relative;width:100%;height:100vh;overflow:hidden";
    const kit: Kit = { size: {}, min: {}, particles: undefined as unknown as Kit["particles"] };
    Object.assign(el, { kit });
    const labels = new Map<THREE.Object3D, HTMLElement>();

    let off = () => {};
    let gone = false;
    const timer = setTimeout(async () => {
      const st = stage(el, { night: args.night });
      st.camera.position.set(0, 6, 22);
      st.camera.lookAt(0, 1.8, 0);
      const parts = new Particles(st.scene);
      kit.particles = parts;
      const lib = await loadKit();
      if (gone) return st.dispose();
      const spun: THREE.Object3D[] = [];
      for (const [name, x] of AT) {
        const o = lib.make(name);
        const box = new THREE.Box3().setFromObject(o);
        kit.size[name] = box.getSize(new THREE.Vector3());
        kit.min[name] = box.min.y;
        o.position.x = x;
        st.scene.add(o);
        if (name !== "bridge" && name !== "tower") spun.push(o);
        const tag = document.createElement("small");
        tag.textContent = name;
        tag.style.cssText = "position:absolute;transform:translate(-50%,0);font:700 13px system-ui;color:#fff;text-shadow:0 1px 3px #0008;pointer-events:none";
        el.append(tag);
        labels.set(o, tag);
      }
      const v = new THREE.Vector3();
      let sparkle = 0;
      st.onFrame((dt, t) => {
        if (args.spin) for (const o of spun) o.rotation.y = t * 0.6;
        parts.update(dt);
        // the coin sparkles now and then: the pickup effect every game can reuse
        sparkle -= dt;
        if (sparkle <= 0) (sparkle = 1.2), parts.burst(new THREE.Vector3(AT[0][1], 0.5, 0), GOLD, { n: 18, speed: 1.6, up: 2.2 });
        for (const [o, tag] of labels) {
          v.set(o.position.x, -0.35, 1.4).project(st.camera);
          tag.style.left = `${((v.x + 1) / 2) * el.clientWidth}px`;
          tag.style.top = `${((1 - v.y) / 2) * el.clientHeight}px`;
        }
      });
      // click the ground to throw dust and sparks there
      el.addEventListener("pointerdown", (e) => {
        const r = el.getBoundingClientRect();
        const ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), st.camera);
        const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
        if (hit) parts.burst(hit, 0xfff1c9, { n: 30, speed: 3, up: 3 });
      });
      off = () => (parts.dispose(), st.dispose());
    }, 0);
    own(() => ((gone = true), clearTimeout(timer), off()));
    return el;
  },
};
export default meta;
type Story = StoryObj<Args>;

/** Every piece of the kit in daylight, spinning. Click the ground for a spark burst. */
export const Day: Story = {};
/** The same under the moon: the coin's glow and the bloom show up. */
export const Night: Story = { args: { night: true } };

/** Every piece loads, stands on the ground the right way up and is the size it was modelled; particles work. */
export const Check: Story = {
  args: { spin: false },
  play: async ({ canvasElement }) => {
    const kit = (canvasElement.firstElementChild as unknown as { kit: Kit }).kit;
    await waitFor(() => expect(Object.keys(kit.size)).toHaveLength(KIT.length), { timeout: 15000 });
    const height: Record<KitName, number> = { crate: 0.82, block: 0.87, tower: 5.75, bridge: 0.73, tree: 3.9, rock: 0.84, coin: 0.72 };
    for (const n of KIT) {
      expect(Math.abs(kit.size[n].y - height[n]), `${n} height`).toBeLessThan(0.1); // up is +y, not the Z-up it was modelled in
      expect(Math.abs(kit.min[n] - (n === "coin" ? 0.09 : 0)), `${n} stands on the ground`).toBeLessThan(0.05);
    }
    await waitFor(() => expect(kit.particles.live()).toBeGreaterThan(0), { timeout: 3000 }); // the coin sparkle
    kit.particles.update(10); // ten seconds later (a headless browser draws too few frames to wait it out)
    expect(kit.particles.live()).toBe(0); // every spark has faded out and been recycled
  },
};
