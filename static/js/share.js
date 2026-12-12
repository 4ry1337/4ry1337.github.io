// Shares the page with the system share sheet. Browsers without one,
// such as most desktop browsers, copy the link instead.
const FEEDBACK_MS = 2000;

// Changes only the label, so the icon in the button stays.
function showFeedback(button, text) {
  const label = button.querySelector("[data-share-label]");
  label.textContent = text;
  setTimeout(() => {
    label.textContent = button.dataset.label;
  }, FEEDBACK_MS);
}

async function share(button) {
  const data = { title: document.title, url: location.href };

  if (navigator.canShare?.(data)) {
    try {
      await navigator.share(data);
    } catch (error) {
      // The user closed the share sheet. That is not a failure.
      if (error.name !== "AbortError") showFeedback(button, "Share failed");
    }
    return;
  }

  try {
    await navigator.clipboard.writeText(data.url);
    showFeedback(button, "Link copied");
  } catch {
    showFeedback(button, "Copy the address bar");
  }
}

for (const button of document.querySelectorAll("[data-share]")) {
  button.dataset.label = button.querySelector("[data-share-label]").textContent;
  button.addEventListener("click", () => share(button));
  button.hidden = false;
}
