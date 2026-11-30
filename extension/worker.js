// Set on each service-worker start, including after extension updates.
chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" }).catch(console.error);

function configureAction() {
  if (chrome.sidePanel?.setPanelBehavior) {
    return chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  }
}

chrome.runtime.onInstalled.addListener(() => configureAction()?.catch(console.error));
chrome.runtime.onStartup.addListener(() => configureAction()?.catch(console.error));
chrome.action.onClicked.addListener(() => {
  if (!chrome.sidePanel?.setPanelBehavior) chrome.tabs.create({ url: chrome.runtime.getURL("index.html") });
});
