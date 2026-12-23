import type { Meta, StoryObj } from "@storybook/html-vite";
import * as THREE from "three";
import { expect, waitFor } from "storybook/test";
import { buddy, type Look } from "../../src/kit/buddy";
import { hat, TEAM_COLORS } from "../../src/games/ayam-art";
import { stage } from "../../src/kit/stage";
import { own } from "../harness";

interface Args {
  spin: boolean;
  /** Time of day, 0-24. */
  hour: number;
}

// each game's outfit, as its host builds it (Biru, Kuning)
const LOOKS: [string, (team: number) => Look, boolean][] = [
  ["Coin Clash", (t) => ({ shirt: t ? 0xe86a5a : 0x5fc4a8, stripes: 0xf3eee4, cap: TEAM_COLORS[t], strap: TEAM_COLORS[t], shorts: 0xc9a86e, hem: 0.55 }), false],
  ["Ayam Rush", (t) => ({ shirt: TEAM_COLORS[t], strap: t ? 0xe86a5a : 0x5fc4a8, shorts: 0x6b5a45, hem: 0.28, towel: 0xf1ebdc, hat: true }), true],
  ["Panjat Kelapa", (t) => ({ shirt: TEAM_COLORS[t], shorts: 0x4a4f5c, strap: 0x3fae6a, sling: true, hat: !!t }), true],
  ["Tambang Rush", (t) => ({ shirt: t ? 0x5fb89a : 0xe07a5a, shorts: t ? 0x2f5fa8 : 0x4a4650, cap: t ? undefined : TEAM_COLORS[0] }), false],
];

const meta: Meta<Args> = {
  title: "Kit/Figures",
  parameters: { layout: "fullscreen" },
  args: { spin: false, hour: 10 },
  argTypes: { hour: { control: { type: "range", min: 0, max: 24, step: 0.1 } } },
  render: (args) => {
    const el = document.createElement("div");
    el.style.cssText = "position:relative;width:100%;height:100vh;overflow:hidden";
    const figs: THREE.Box3[] = [];
    Object.assign(el, { figs });
    let off = () => {};
    const timer = setTimeout(() => {
      const st = stage(el, { hour: args.hour });
      st.camera.position.set(0, 1.5, 6);
      st.camera.lookAt(0, 0.92, 0);
      const spun: THREE.Object3D[] = [];
      LOOKS.forEach(([name, look, hats], gi) =>
        [0, 1].forEach((t) => {
          const f = buddy(look(t));
          if (hats) {
            const h = hat(t);
            if (gi === 2 && !t) h.position.set(0, 0.32, -0.13), h.rotation.set(-Math.PI / 2 - 0.12, 0, 0); // Panjat's Biru wears it on its back
            f.chest.add(h);
          }
          f.root.position.set((gi - 1.5) * 1.75 + (t - 0.5) * 0.8, 0, 0);
          f.armL.rotation.z = -0.1;
          f.armR.rotation.z = 0.1;
          st.scene.add(f.root);
          figs.push(new THREE.Box3().setFromObject(f.root));
          spun.push(f.root);
          if (t) return;
          const tag = document.createElement("small");
          tag.textContent = name;
          tag.style.cssText = `position:absolute;bottom:16%;left:${50 + (gi - 1.5) * 21}%;transform:translate(-50%,0);font:700 15px system-ui;color:#fff;text-shadow:0 1px 3px #0008`;
          el.append(tag);
        }),
      );
      st.onFrame((_dt, t) => {
        for (const o of spun) o.rotation.y = args.spin ? t * 0.8 : 0;
      });
      off = () => st.dispose();
    }, 0);
    own(() => (clearTimeout(timer), off()));
    return el;
  },
};
export default meta;
type Story = StoryObj<Args>;

/** Each game's kampong man, Biru then Kuning: slim, seven heads tall, t-shirt, shorts, selipar. Every one stands on the ground and is about 1.75 m tall. */
export const Lineup: Story = {
  play: async ({ canvasElement }) => {
    const figs = (canvasElement.firstElementChild as unknown as { figs: THREE.Box3[] }).figs;
    await waitFor(() => expect(figs).toHaveLength(8), { timeout: 10000 });
    for (const b of figs) {
      expect(Math.abs(b.min.y), "stands on its soles").toBeLessThan(0.02);
      expect(b.max.y).toBeGreaterThan(1.65);
    }
  },
};
/** Turning round: the back (the rope and parang, Biru's terendak) and the sides. */
export const Spin: Story = { args: { spin: true } };
/** Under the moon. */
export const Night: Story = { args: { hour: 22 } };
