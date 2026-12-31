// The landing page's one script: copies the prompt it shows (src/web/landing-page.tsx). A browser that won't
// copy gets the prompt selected instead.
/* global document, getSelection, navigator */
const prompt = document.querySelector("#agent-prompt");
const button = document.querySelector("#copy-prompt");
const status = document.querySelector("#copy-status");

button.hidden = false;
button.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(prompt.textContent);
    status.textContent = "Copied. Paste it to your agent.";
  } catch {
    getSelection().selectAllChildren(prompt);
    status.textContent = "Your browser wouldn't copy it. The prompt is selected, so you can copy it by hand.";
  }
});
