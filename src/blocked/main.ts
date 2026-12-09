import { applyStoredTheme } from "../shared/storage";
import "../styles/main.css";

const params = new URLSearchParams(location.search);
const rule = params.get("rule") || "this site";
const period = params.get("period") || "period";
const reason = params.get("reason") || "time-limit";

document.addEventListener("DOMContentLoaded", async () => {
  await applyStoredTheme();

  const messages: Record<string, string> = {
    focus: "This site is blocked while focus mode is on.",
    schedule: `${rule} is only allowed during its assigned schedule.`,
    "time-limit": `${rule} has reached its ${period} time limit.`
  };

  const messageEl = document.getElementById("message");
  if (messageEl) {
    messageEl.textContent = messages[reason] || messages["time-limit"];
  }

  const settingsBtn = document.getElementById("settings");
  if (settingsBtn) {
    settingsBtn.addEventListener("click", () => {
      if (typeof chrome !== "undefined" && chrome.runtime?.openOptionsPage) {
        chrome.runtime.openOptionsPage();
      }
    });
  }
});
