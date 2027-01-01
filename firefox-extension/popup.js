// artllex - Arkadiusz Pajda
"use strict";

const messages = {
  pl: {
    empty: "Nie przeniesiono jeszcze żadnego pliku.", reveal: "Pokaż ostatni plik w folderze", settings: "Ustawienia", error: "Nie udało się otworzyć folderu.",
    unconfirmed: "Plik zapisany. Firefox nie potwierdził nowej lokalizacji. Użyj przycisku poniżej.",
    unavailable: "Plik zapisany. Nie udało się przekazać nowej lokalizacji do Firefoxa. Użyj przycisku poniżej.",
    legacy: "Plik zapisany. Aby potwierdzać zmianę lokalizacji w Firefoksie, zaktualizuj DownloadLens Support do wersji 1.2.7 lub nowszej."
  },
  en: {
    empty: "No file has been moved yet.", reveal: "Show latest file in folder", settings: "Settings", error: "The folder could not be opened.",
    unconfirmed: "File saved. Firefox did not confirm the new location. Use the button below.",
    unavailable: "File saved. The new location could not be sent to Firefox. Use the button below.",
    legacy: "File saved. Update DownloadLens Support to 1.2.7 or later to confirm path updates in Firefox."
  }
};

const pathElement = document.querySelector("#path");
const revealButton = document.querySelector("#reveal");
const settingsButton = document.querySelector("#settings");
const statusElement = document.querySelector("#status");
const warningElement = document.querySelector("#warning");
let labels = messages.en;

async function refresh() {
  const values = await browser.storage.local.get({ language: "auto", lastDestination: "", lastDestinationStatus: "", lastActivity: null });
  const locale = values.language === "auto" ? browser.i18n.getUILanguage() : values.language;
  document.documentElement.lang = (locale || "en").toLowerCase().startsWith("pl") ? "pl" : "en";
  labels = messages[document.documentElement.lang];
  revealButton.textContent = labels.reveal;
  settingsButton.textContent = labels.settings;
  const fallback = values.lastActivity && values.lastActivity.stage === "moved" ? values.lastActivity.details : "";
  const destination = values.lastDestination || fallback;
  pathElement.textContent = destination || labels.empty;
  revealButton.disabled = !destination;
  const stage = values.lastDestinationStatus;
  const warn = destination && ["unconfirmed", "unavailable", "legacy"].includes(stage);
  warningElement.textContent = warn ? labels[stage] : "";
  warningElement.hidden = !warn;
}

browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.lastDestination || changes.lastDestinationStatus || changes.language)) {
    statusElement.textContent = "";
    refresh();
  }
});
refresh();

revealButton.addEventListener("click", async () => {
  statusElement.textContent = "";
  try {
    const response = await browser.runtime.sendMessage({ type: "reveal-latest" });
    if (!response || !response.ok) throw new Error(response && response.error);
    window.close();
  } catch (error) {
    statusElement.textContent = (error && error.message) || labels.error;
  }
});

settingsButton.addEventListener("click", () => browser.runtime.openOptionsPage());
