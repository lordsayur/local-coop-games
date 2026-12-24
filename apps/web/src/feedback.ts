// "Feedback" button and form, the same on the big screen and on the phone controller. A message becomes a
// public GitHub issue through the relay Worker (`/feedback` in apps/relay/worker.js), which holds the token:
// players need no GitHub account. If that fails, the form offers GitHub's own new-issue page, filled in.

export const REPO = "https://github.com/lordsayur/local-coop-games";
const KINDS = { bug: ["🐞", "Bug"], suggestion: ["💡", "Suggestion"], feedback: ["💬", "Feedback"] };
// not relayBase(): the desktop app's own relay has no internet side
const POST = (import.meta.env.VITE_RELAY ?? "").replace(/^ws/, "http").replace(/\/+$/, "");

let dialog: HTMLDialogElement | undefined; // one for the page: closing it by accident keeps the text
let place = "";

function build(): HTMLDialogElement {
  const d = document.createElement("dialog");
  d.className = "feedback";
  d.setAttribute("aria-label", "Send feedback");
  d.innerHTML = `<form><h2>Tell us about it</h2>
    <div class="modes" role="radiogroup" aria-label="What is it?">${Object.entries(KINDS)
      .map(([id, [icon, label]], i) => `<label class="mode"><input type="radio" name="kind" value="${id}"${i ? "" : " checked"}><span aria-hidden="true">${icon}</span> ${label}</label>`)
      .join("")}</div>
    <textarea name="text" required maxlength="1000" rows="5" aria-label="Your message" placeholder="What happened, or what would make it better?"></textarea>
    <small>Posted publicly on <a href="${REPO}" target="_blank" rel="noopener">GitHub</a> with the game and your browser type. Leave out names and private details.</small>
    <p class="msg" role="status"></p>
    <div class="actions"><button type="button" class="close">Close</button><button class="send">Send</button></div></form>`;
  const form = d.querySelector("form")!;
  const text = d.querySelector("textarea")!;
  const msg = d.querySelector<HTMLElement>(".msg")!;
  const send = d.querySelector<HTMLButtonElement>(".send")!;
  const link = (label: string, href: string) => {
    const a = document.createElement("a");
    a.textContent = label;
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener";
    return a;
  };
  d.querySelector<HTMLButtonElement>(".close")!.onclick = () => d.close();
  // typing here must not drive a player: the big screen and the controllers listen on the window
  for (const ev of ["keydown", "keyup", "mousedown"]) d.addEventListener(ev, (e) => e.stopPropagation());
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const kind = String(new FormData(form).get("kind")) as keyof typeof KINDS;
    const message = text.value.trim();
    if (!message) return void (msg.textContent = "Write a few words first.");
    send.disabled = true;
    msg.textContent = "Sending…";
    try {
      if (!POST) throw new Error("no relay in this build");
      // a plain string body: a "simple" request, so no CORS preflight
      const r = await fetch(`${POST}/feedback`, { method: "POST", body: JSON.stringify({ kind, text: message, place }), signal: AbortSignal.timeout(15_000) });
      if (!r.ok) throw new Error(String(r.status));
      const { url } = (await r.json()) as { url: string };
      msg.replaceChildren("Sent, thank you! ", link("See it on GitHub", url.startsWith(`${REPO}/`) ? url : `${REPO}/issues`));
      text.value = "";
    } catch {
      // no `labels` here: GitHub answers 404 to people who may not set them
      const q = new URLSearchParams({ title: `[${KINDS[kind][1]}] `, body: `${message}\n\n(${place})` });
      msg.replaceChildren("Could not send it. ", link("Post it on GitHub yourself", `${REPO}/issues/new?${q}`), " (needs an account), or try again later.");
    }
    send.disabled = false;
  });
  document.body.append(d);
  return d;
}

/** A round begins: the form must not cover it. What was typed is still there next time. */
export const closeFeedback = () => dialog?.close();

/** The round button that opens the form. `where` says which screen and game it was pressed on. */
export function feedbackButton(where: () => string): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "theme fb";
  b.textContent = "💬";
  b.title = "Feedback, suggestions and bugs";
  b.setAttribute("aria-label", "Send feedback, a suggestion or a bug");
  b.onclick = () => {
    place = where();
    dialog ??= build();
    dialog.querySelector(".msg")!.textContent = "";
    dialog.showModal();
  };
  return b;
}
