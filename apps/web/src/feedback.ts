// "Feedback" button and form, the same on the big screen and on the phone controller. A message becomes a
// public GitHub issue through the relay Worker (`/feedback` in apps/relay/worker.js), which holds the token:
// players need no GitHub account. If that fails, the form offers GitHub's own new-issue page, filled in.

import { games } from "./games";

export const REPO = "https://github.com/lordsayur/local-coop-games";
/** Each kind asks its own questions, so every report has the same shape. The first must be answered. */
const KINDS = {
  bug: { icon: "🐞", label: "Bug", asks: ["What happened?", "What should have happened?", "How can we make it happen again?"] },
  suggestion: { icon: "💡", label: "Suggestion", asks: ["What is your idea?", "How would it make the game better?"] },
  feedback: { icon: "💬", label: "Feedback", asks: ["What did you think of it?", "What was the best part?", "What was the worst part?"] },
};
type Kind = keyof typeof KINDS;
const TOPICS = [...games.map((g) => g.title), "App / other"];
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
      .map(([id, { icon, label }], i) => `<label class="mode"><input type="radio" name="kind" value="${id}"${i ? "" : " checked"}><span aria-hidden="true">${icon}</span> ${label}</label>`)
      .join("")}</div>
    <fieldset><legend>Which game? <i>Pick one or more</i></legend><div class="picks">${TOPICS.map((t) => `<label class="pick"><input type="checkbox" name="game" value="${t}"> ${t}</label>`).join("")}</div></fieldset>
    ${[0, 1, 2].map((i) => `<label class="ask"><span></span><textarea maxlength="600" rows="${i ? 2 : 3}"${i ? "" : " required"}></textarea></label>`).join("")}
    <small>Posted publicly on <a href="${REPO}" target="_blank" rel="noopener">GitHub</a> with the game and your browser type. Leave out names and private details.</small>
    <div class="foot"><p class="msg" role="status"></p>
    <div class="actions"><button type="button" class="close">Close</button><button class="send">Send</button></div></div></form>`;
  const form = d.querySelector("form")!;
  const asks = [...d.querySelectorAll<HTMLElement>(".ask")];
  const texts = [...d.querySelectorAll("textarea")];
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
  const kindNow = () => String(new FormData(form).get("kind")) as Kind;
  // the questions follow the kind; what was typed stays in its box
  const ask = () => asks.forEach((el, i) => {
    const q = KINDS[kindNow()].asks[i];
    el.hidden = !q;
    el.querySelector("span")!.textContent = q ? `${q}${i ? " (optional)" : ""}` : "";
  });
  form.addEventListener("change", () => (ask(), (msg.textContent = "")));
  ask();
  d.querySelector<HTMLButtonElement>(".close")!.onclick = () => d.close();
  // typing here must not drive a player: the big screen and the controllers listen on the window
  for (const ev of ["keydown", "keyup", "mousedown"]) d.addEventListener(ev, (e) => e.stopPropagation());
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const kind = kindNow();
    const about = new FormData(form).getAll("game").map(String);
    if (!about.length) return d.querySelector<HTMLElement>(".pick input")!.focus(), void (msg.textContent = "Pick a game first.");
    const title = texts[0].value.trim();
    if (!title) return texts[0].focus(), void (msg.textContent = "Answer the first question.");
    const message = KINDS[kind].asks.flatMap((q, i) => (texts[i].value.trim() ? [`${q}\n${texts[i].value.trim()}`] : [])).join("\n\n");
    send.disabled = true;
    msg.textContent = "Sending…";
    try {
      if (!POST) throw new Error("no relay in this build");
      // a plain string body: a "simple" request, so no CORS preflight
      const r = await fetch(`${POST}/feedback`, { method: "POST", body: JSON.stringify({ kind, title, text: message, games: about, place }), signal: AbortSignal.timeout(15_000) });
      if (!r.ok) throw new Error(String(r.status));
      const { url } = (await r.json()) as { url: string };
      msg.replaceChildren("Sent, thank you! ", link("See it on GitHub", url.startsWith(`${REPO}/`) ? url : `${REPO}/issues`));
      for (const t of texts) t.value = "";
    } catch {
      // no `labels` here: GitHub answers 404 to people who may not set them
      const q = new URLSearchParams({ title: `[${KINDS[kind].label}] ${about.length > 2 ? `${about.length} games` : about.join(", ")}: `, body: `${message}\n\nGame: ${about.join(", ")}\n(${place})` });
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
    // a fresh form starts on the game you are at (`where` ends in its id); a half-written one is left alone
    const here = games.find((g) => place.endsWith(`, ${g.id}`))?.title;
    if ([...dialog.querySelectorAll("textarea")].every((t) => !t.value)) for (const c of dialog.querySelectorAll<HTMLInputElement>(".pick input")) c.checked = c.value === here;
    dialog.showModal();
  };
  return b;
}
