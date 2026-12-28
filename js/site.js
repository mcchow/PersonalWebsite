// Small things every page shares: the year, the project filter and the copy button.

"use strict";
(() => {
for (const year of document.querySelectorAll("[data-year]")) year.textContent = new Date().getFullYear();

const filters = document.querySelectorAll("[data-filter]");
for (const button of filters) {
  button.addEventListener("click", () => {
    for (const b of filters) b.setAttribute("aria-pressed", b === button);
    for (const card of document.querySelectorAll("[data-category]")) {
      card.hidden = button.dataset.filter !== "all" && card.dataset.category !== button.dataset.filter;
    }
  });
}

const copy = document.querySelector("[data-copy]");
copy?.addEventListener("click", async () => {
  const label = copy.textContent;
  try {
    await navigator.clipboard.writeText(copy.dataset.copy);
    copy.textContent = "Copied";
  } catch {
    copy.textContent = copy.dataset.copy; // no clipboard here: show it, so it can be selected
    return;
  }
  setTimeout(() => (copy.textContent = label), 1500);
});
})();
