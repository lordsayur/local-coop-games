import jsQR from "jsqr";
import type { Cleanup } from "./games";
import { PEER_RE } from "./net";

/** Room codes avoid look-alikes (no 0/O, 1/I): see makeCode in net.ts. */
export const CODE_RE = /^[A-HJ-NP-Z2-9]{5}$/;

/**
 * What a scanned QR code may do. It is untrusted text, so only two things are taken from it:
 * the room code and the peer server. The origin is ignored on purpose: the phone always joins
 * through its own copy of the app, so a QR code can never send it to another site.
 */
export function parseJoin(text: string): { code: string; peer: string } | undefined {
  let u: URL;
  try {
    u = new URL(text.trim());
  } catch {
    return undefined;
  }
  const code = u.hash.match(/^#\/play\/(?:[^/]+\/)?([^/]+)$/)?.[1];
  const peer = u.searchParams.get("peer") ?? "";
  if (!code || !CODE_RE.test(code) || peer.length > 100 || (peer && !PEER_RE.test(peer))) return undefined;
  return { code, peer };
}

/** Open a room from a code (and the peer server it was made for), inside this same app. */
export function goPlay({ code, peer }: { code: string; peer: string }) {
  const search = peer ? `?peer=${encodeURIComponent(peer)}` : location.search;
  location.href = `${location.origin}${location.pathname}${search}#/play/${code}`;
}

function startScan(video: HTMLVideoElement, onText: (t: string) => void, onError: (m: string) => void): Cleanup {
  let stopped = false;
  let stream: MediaStream | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  (async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera API");
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      if (stopped) return stream.getTracks().forEach((t) => t.stop());
      video.srcObject = stream;
      await video.play();
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      timer = setInterval(() => {
        if (!video.videoWidth) return;
        const k = Math.min(1, 640 / video.videoWidth); // decoding 640 px wide is plenty and fast
        canvas.width = video.videoWidth * k;
        canvas.height = video.videoHeight * k;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const hit = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
        if (hit) onText(hit.data);
      }, 150);
    } catch (e) {
      const denied = (e as Error).name === "NotAllowedError";
      onError(denied ? "Camera blocked. Allow it in your browser settings, or type the room code below." : "No camera here (it needs https). Type the room code below.");
    }
  })();
  return () => {
    stopped = true;
    clearInterval(timer);
    stream?.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };
}

/** The phone's front door: your name, scan the host's QR code, or type its room code. */
export function join(app: HTMLElement, autoScan: boolean): Cleanup {
  app.className = "joinpage";
  app.innerHTML = `<h1>Join a game</h1>
    <input class="name" maxlength="16" autocomplete="off" autocapitalize="words" enterkeyhint="done" placeholder="Your name" aria-label="Your name" />
    <button class="scan">Scan the QR code</button>
    <div class="viewer" hidden><video playsinline muted></video><button class="cancel">Cancel</button></div>
    <p class="msg" role="status"></p>
    <form class="manual"><input class="code" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Room code" aria-label="Room code" /><button>Join</button></form>
    <p class="tip"></p><a href="#/">Host a game on this screen instead</a>`;
  const q = <T extends HTMLElement>(s: string) => app.querySelector<T>(s)!;
  const name = q<HTMLInputElement>(".name");
  const msg = q(".msg");
  const viewer = q(".viewer");
  const video = q<HTMLVideoElement>("video");

  // The name lives on this device: it is sent to every room you join, and editable any time.
  name.value = localStorage.getItem("lcg-name") ?? "";
  name.addEventListener("input", () => localStorage.setItem("lcg-name", name.value.trim()));
  name.addEventListener("keydown", (e) => {
    if (e.key === "Enter") name.blur();
  });

  let stop: Cleanup = () => {};
  const closeViewer = () => {
    stop();
    stop = () => {};
    viewer.hidden = true;
    q(".scan").hidden = false;
  };
  const open = () => {
    closeViewer();
    msg.textContent = "Point the camera at the QR code on the big screen.";
    viewer.hidden = false;
    q(".scan").hidden = true;
    stop = startScan(
      video,
      (text) => {
        const target = parseJoin(text);
        if (target) return closeViewer(), goPlay(target);
        msg.textContent = "That QR code is not a game code.";
      },
      (m) => (closeViewer(), (msg.textContent = m)),
    );
  };
  q(".scan").onclick = open;
  q(".cancel").onclick = () => (closeViewer(), (msg.textContent = ""));

  const code = q<HTMLInputElement>(".code");
  code.addEventListener("input", () => (code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, "")));
  q<HTMLFormElement>(".manual").onsubmit = (e) => {
    e.preventDefault();
    if (CODE_RE.test(code.value)) goPlay({ code: code.value, peer: "" });
    else msg.textContent = "Room codes are 5 letters or digits, shown under the QR code.";
  };

  const installed = matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone;
  q(".tip").textContent = installed ? "" : "Tip: add this page to your Home Screen (Share → Add to Home Screen) to join with one tap.";
  if (autoScan) open();
  return closeViewer;
}
