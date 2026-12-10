const app = document.querySelector<HTMLElement>("#app");
if (!app) throw new Error("Missing #app element");

app.textContent = "Human vs Chicken";
