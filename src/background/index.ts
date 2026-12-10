import {
  STORAGE_KEYS,
  getSettings,
  getUsage,
  saveUsage,
  getPathUsage,
  savePathUsage,
  getFocusSession,
  saveFocusSession,
  getFocusUsage,
  saveFocusUsage,
  getReminderState,
  saveReminderState,
  getNotes,
  saveNotes
} from "../shared/storage";
import {
  getHost,
  getUsageKey,
  urlMatchesPatterns,
  normalizePatterns,
  isWithinAllowedSchedule,
  parseTabLimitInput,
  periodUsageForTimeRule
} from "../shared/patterns";
import { todayKey, addElapsedByDay, PERIODS } from "../shared/time";
import { createUUID } from "../shared/uuid";
import { DEFAULT_GEMINI_MODEL, generateArticleQuizWithGemini } from "../shared/quiz";
import type { Settings, TabRule, TimeRule, ScheduleRule, ReminderRule } from "../shared/types";

const TICK_ALARM = "focusGuardUsageTick";
const MAX_SESSION_MS = 5 * 60 * 1000;
const FOCUS_HEARTBEAT_CAP_MS = 30 * 1000;
let idleState = "active";
let recentCreatedTabId: number | null = null;

chrome.runtime.onInstalled.addListener(async () => {
  if (chrome.sidePanel?.setPanelBehavior) {
    try {
      await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
    } catch (err) {
      console.warn("Could not set side panel behavior on install:", err);
    }
  }
  chrome.alarms.create(TICK_ALARM, { periodInMinutes: 1 });
  const settings = await getSettings();
  await updateExtensionIcon(settings.iconEmoji);
  await updateFocusModeBadge();
  await syncFocusModeSession();
  await refreshActiveSession();
  await enforceAllTabs();
  setupContextMenus();
});

chrome.runtime.onStartup.addListener(async () => {
  if (chrome.sidePanel?.setPanelBehavior) {
    try {
      await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
    } catch (err) {
      console.warn("Could not set side panel behavior on startup:", err);
    }
  }
  chrome.alarms.create(TICK_ALARM, { periodInMinutes: 1 });
  const settings = await getSettings();
  await updateExtensionIcon(settings.iconEmoji);
  await updateFocusModeBadge();
  await syncFocusModeSession();
  await refreshActiveSession();
  await enforceAllTabs();
});

// Configure side panel to open when clicking the toolbar action icon
if (chrome.sidePanel?.setPanelBehavior) {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch((err) => {
    console.warn("Could not set side panel behavior:", err);
  });
}

chrome.action.onClicked.addListener(async (tab) => {
  if (chrome.sidePanel?.open && tab?.windowId) {
    try {
      await chrome.sidePanel.open({ windowId: tab.windowId });
      return;
    } catch {}
  }
  chrome.runtime.openOptionsPage();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === TICK_ALARM) {
    recordUsageTick().then(() => recordFocusModeTick()).then(enforceAllTabs);
  }
});

chrome.tabs.onActivated.addListener(() => {
  recordUsageTick()
    .then(refreshActiveSession)
    .then(syncFocusModeSession)
    .then(enforceAllTabs);
});

chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
  if (changeInfo.url || changeInfo.status === "complete") {
    recordUsageTick()
      .then(refreshActiveSession)
      .then(syncFocusModeSession)
      .then(enforceAllTabs);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  recordUsageTick(tabId)
    .then(refreshActiveSession)
    .then(syncFocusModeSession)
    .then(enforceAllTabs);
});

chrome.windows.onFocusChanged.addListener(() => {
  recordUsageTick()
    .then(() => recordFocusModeTick())
    .then(refreshActiveSession)
    .then(syncFocusModeSession)
    .then(enforceAllTabs);
});

chrome.tabs.onCreated.addListener((tab) => {
  recentCreatedTabId = tab?.id ?? null;
  enforceAllTabs();
});

chrome.tabs.onAttached.addListener(() => {
  enforceAllTabs();
});

chrome.idle.setDetectionInterval(60);
chrome.idle.onStateChanged.addListener((state) => {
  idleState = state;
  recordUsageTick()
    .then(() => recordFocusModeTick())
    .then(refreshActiveSession)
    .then(syncFocusModeSession);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "FOCUS_GUARD_FLUSH") {
    recordUsageTick().then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message?.type === "FOCUS_GUARD_UPDATE_ICON") {
    updateExtensionIcon(message.emoji)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }

  if (message?.type === "FOCUS_GUARD_ENFORCE") {
    getSettings()
      .then((settings) => updateExtensionIcon(settings.iconEmoji))
      .then(updateFocusModeBadge)
      .then(syncFocusModeSession)
      .then(enforceAllTabs)
      .then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message?.type === "FOCUS_GUARD_FOCUS_FLUSH") {
    recordFocusModeTick()
      .then(syncFocusModeSession)
      .then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message?.type === "FOCUS_GUARD_TIMER_STATUS") {
    recordUsageTick()
      .then(() =>
        Promise.all([
          getTimerStatus(message.url),
          getReminderStatus(message.url, {
            isVisible: message.isVisible,
            hasMedia: message.hasMedia
          })
        ])
      )
      .then(([status, reminder]) => sendResponse({ ok: true, status, reminder }))
      .catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }

  if (message?.type === "FOCUS_GUARD_DISMISS_REMINDER") {
    dismissReminder(message.ruleId)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }

  if (message?.type === "FOCUS_GUARD_TAKE_BREAK") {
    takeBreakAndCloseTabs(message.ruleId)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }

  if (message?.type === "FOCUS_GUARD_SNOOZE_REMINDER") {
    snoozeReminder(message.ruleId, message.minutes)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }

  if (message?.type === "AURA_GENERATE_ARTICLE_QUIZ") {
    handleGenerateArticleQuiz(message)
      .then((result) => sendResponse(result))
      .catch((error) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : String(error)
        })
      );
    return true;
  }

  if (message?.type === "AURA_TRIGGER_ARTICLE_QUIZ_ACTIVE_TAB") {
    triggerArticleQuizOnActiveTab()
      .then((result) => sendResponse(result))
      .catch((error) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : String(error)
        })
      );
    return true;
  }

  return false;
});

async function getActiveHttpTab(): Promise<chrome.tabs.Tab | null> {
  const windows = await chrome.windows.getAll({
    populate: true,
    windowTypes: ["normal"]
  });
  const focusedWindow = windows.find((window) => window.focused);
  if (!focusedWindow) return null;

  const tab = (focusedWindow.tabs || []).find((candidate) => candidate.active);
  if (!tab || !getHost(tab.url || "")) return null;
  return tab;
}

async function refreshActiveSession(): Promise<void> {
  const tab = idleState === "active" ? await getActiveHttpTab() : null;
  const session = tab
    ? {
        tabId: tab.id,
        host: getHost(tab.url || ""),
        usageKey: getUsageKey(tab.url || ""),
        startedAt: Date.now()
      }
    : { tabId: null, host: "", startedAt: Date.now() };

  await chrome.storage.local.set({ [STORAGE_KEYS.ACTIVE]: session });
}

async function recordUsageTick(removedTabId?: number): Promise<void> {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.ACTIVE);
  const session = stored[STORAGE_KEYS.ACTIVE] as any;

  const usageHost = session?.host;
  const usageKey = session?.usageKey || usageHost;
  if (!usageHost || !usageKey || (removedTabId && session.tabId !== removedTabId)) {
    return;
  }

  const now = Date.now();
  const elapsed = Math.min(Math.max(0, now - session.startedAt), MAX_SESSION_MS);
  if (elapsed < 1000) return;

  const day = todayKey(new Date(now));
  const usage = await getUsage();
  const pathUsage = await getPathUsage();

  usage[day] = usage[day] || {};
  usage[day][usageHost] = (usage[day][usageHost] || 0) + elapsed;

  pathUsage[day] = pathUsage[day] || {};
  pathUsage[day][usageKey] = (pathUsage[day][usageKey] || 0) + elapsed;

  await saveUsage(usage);
  await savePathUsage(pathUsage);
  await chrome.storage.local.set({
    [STORAGE_KEYS.ACTIVE]: { ...session, startedAt: now }
  });
}

let isEnforcing = false;
let needsReenforce = false;

async function enforceAllTabs(): Promise<void> {
  if (isEnforcing) {
    needsReenforce = true;
    return;
  }

  isEnforcing = true;
  try {
    do {
      needsReenforce = false;
      await runEnforceAllTabs();
    } while (needsReenforce);
  } finally {
    isEnforcing = false;
  }
}

async function runEnforceAllTabs(): Promise<void> {
  const settings = await getSettings();
  await enforceSingleNewTab(settings);

  const tabs = (await chrome.tabs.query({})).filter((tab) =>
    getHost(tab.url || tab.pendingUrl || "")
  );

  await enforceFocusMode(tabs, settings.focusMode, settings);
  await enforceAllowedSchedules(tabs, settings.allowedSchedules, settings);
  await enforceTabLimits(tabs, settings.tabLimits, settings);
  await enforceTimeLimits(tabs, settings.timeLimits, settings);
  await enforceGlobalTabLimits(settings);
}

async function enforceFocusMode(
  tabs: chrome.tabs.Tab[],
  focusMode: Settings["focusMode"],
  settings: Settings
): Promise<void> {
  if (!focusMode?.enabled || !normalizePatterns(focusMode.patterns).length) {
    return;
  }

  const matchingTabs = tabs.filter((tab) =>
    urlMatchesPatterns(tab.url || tab.pendingUrl || "", focusMode.patterns)
  );

  for (const tab of matchingTabs) {
    await closeRestrictedTab(tab, settings);
  }
}

async function enforceAllowedSchedules(
  tabs: chrome.tabs.Tab[],
  rules: ScheduleRule[],
  settings: Settings
): Promise<void> {
  const now = new Date();

  for (const tab of tabs) {
    const tabUrl = tab.url || tab.pendingUrl || "";
    const matchingRule = (rules || []).find((rule) => {
      return (
        rule.enabled !== false &&
        normalizePatterns(rule.patterns).length > 0 &&
        urlMatchesPatterns(tabUrl, rule.patterns)
      );
    });

    if (!matchingRule || isWithinAllowedSchedule(matchingRule, now)) continue;

    await closeRestrictedTab(tab, settings);
  }
}

async function syncFocusModeSession(): Promise<void> {
  const settings = await getSettings();
  const session = await getFocusSession();
  const canTrack = settings.focusMode?.enabled && (await isBrowserActivelyUsed());

  if (canTrack) {
    if (!session?.lastTickAt) {
      const now = Date.now();
      await saveFocusSession({ startedAt: now, lastTickAt: now });
    }
    return;
  }

  if (session?.lastTickAt) {
    await recordFocusModeTick(true);
  }
}

async function updateFocusModeBadge(): Promise<void> {
  const settings = await getSettings();
  const enabled = Boolean(settings.focusMode?.enabled);

  await chrome.action.setBadgeText({ text: enabled ? "F" : "" });
  if (enabled) {
    await chrome.action.setBadgeBackgroundColor({ color: "#7f1d1d" });
    await chrome.action.setBadgeTextColor({ color: "#fff7f3" });
  }
}

async function recordFocusModeTick(stop = false): Promise<void> {
  const session = await getFocusSession();
  const lastTickAt = session?.lastTickAt || session?.startedAt;
  if (!lastTickAt) return;

  const now = Date.now();
  if (now <= lastTickAt) return;

  const elapsed = now - lastTickAt;
  if (elapsed <= FOCUS_HEARTBEAT_CAP_MS) {
    const usage = addElapsedByDay(await getFocusUsage(), lastTickAt, now);
    await saveFocusUsage(usage);
  }

  const settings = await getSettings();
  const canContinue = settings.focusMode?.enabled && (await isBrowserActivelyUsed());
  if (stop || !canContinue) {
    await chrome.storage.local.remove(STORAGE_KEYS.FOCUS_SESSION);
  } else {
    await saveFocusSession({
      startedAt: session.startedAt || now,
      lastTickAt: now
    });
  }
}

async function isBrowserActivelyUsed(): Promise<boolean> {
  if (idleState !== "active") return false;

  const windows = await chrome.windows.getAll({ windowTypes: ["normal"] });
  return windows.some((window) => window.focused);
}

async function enforceTabLimits(
  tabs: chrome.tabs.Tab[],
  rules: TabRule[],
  settings: Settings
): Promise<void> {
  for (const rule of rules || []) {
    if (rule.enabled === false || !Number(rule.limit)) continue;

    const matchingTabs = tabs.filter((tab) =>
      urlMatchesPatterns(tab.url || tab.pendingUrl || "", rule.patterns)
    );
    const groups = rule.mode === "each" ? groupTabsByHost(matchingTabs) : [matchingTabs];

    for (const group of groups) {
      const overflow = group.length - Number(rule.limit);
      if (overflow <= 0) continue;

      const tabsToClose = group
        .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))
        .slice(0, overflow);

      for (const tab of tabsToClose) {
        await closeRestrictedTab(tab, settings);
      }

      const scopeLabel = rule.mode === "each" ? "per matching website" : "for the whole group";
      notify(
        "Tab limit reached",
        `${rule.name || "A site"} is limited to ${rule.limit} open tab(s) ${scopeLabel}.`
      );
    }
  }
}

function groupTabsByHost(tabs: chrome.tabs.Tab[]): chrome.tabs.Tab[][] {
  const groups = new Map<string, chrome.tabs.Tab[]>();

  tabs.forEach((tab) => {
    const host = getHost(tab.url || tab.pendingUrl || "");
    groups.set(host, [...(groups.get(host) || []), tab]);
  });

  return [...groups.values()];
}

function isProtectedTab(tab: chrome.tabs.Tab): boolean {
  const url = tab?.url || tab?.pendingUrl || "";
  return url.startsWith(chrome.runtime.getURL(""));
}

function getExtensionNewTabUrlBase(): string {
  try {
    const manifest = chrome.runtime.getManifest();
    const overridePath = manifest?.chrome_url_overrides?.newtab;
    if (overridePath) {
      return chrome.runtime.getURL(overridePath).toLowerCase();
    }
  } catch {}
  return "";
}

function isNewTabUrl(rawUrl: string): boolean {
  const normalized = (rawUrl || "").trim().toLowerCase();
  if (!normalized) return false;

  const base = normalized.split(/[?#]/)[0].replace(/\/+$/, "");
  if (
    base === "chrome://newtab" ||
    base === "edge://newtab" ||
    base === "brave://newtab" ||
    base === "about:newtab"
  ) {
    return true;
  }

  const extNewTab = getExtensionNewTabUrlBase().replace(/\/+$/, "");
  return Boolean(extNewTab && base === extNewTab);
}

async function enforceSingleNewTab(settings: Settings): Promise<void> {
  if (!settings?.singleNewTabOnly) {
    return;
  }

  const windows = await chrome.windows.getAll({
    populate: true,
    windowTypes: ["normal"]
  });

  const candidates: Array<{ tab: chrome.tabs.Tab; windowTabCount: number }> = [];
  for (const win of windows) {
    const winTabs = win.tabs || [];
    for (const tab of winTabs) {
      if (tab.id != null && isNewTabUrl(tab.url || tab.pendingUrl || "")) {
        candidates.push({ tab, windowTabCount: winTabs.length });
      }
    }
  }

  if (candidates.length <= 1) {
    return;
  }

  const createdId = recentCreatedTabId;

  // Pick 1 new tab to keep:
  // 1. If a newly created tab is the sole tab in a brand-new window, keep it so Cmd+N doesn't close the window.
  // 2. Otherwise prefer pinned, then existing tabs (not the just-created duplicate), then lowest tab ID (oldest).
  const sorted = [...candidates].sort((a, b) => {
    const aSoleNewWin = a.windowTabCount === 1 && a.tab.id === createdId;
    const bSoleNewWin = b.windowTabCount === 1 && b.tab.id === createdId;
    if (aSoleNewWin !== bSoleNewWin) return aSoleNewWin ? -1 : 1;

    if (Boolean(a.tab.pinned) !== Boolean(b.tab.pinned)) {
      return a.tab.pinned ? -1 : 1;
    }

    const aIsJustCreated = a.tab.id === createdId;
    const bIsJustCreated = b.tab.id === createdId;
    if (aIsJustCreated !== bIsJustCreated) {
      return aIsJustCreated ? 1 : -1;
    }

    return (a.tab.id || 0) - (b.tab.id || 0);
  });

  const keep = sorted[0].tab;
  const toClose = sorted.slice(1).map((item) => item.tab);

  let closedActiveTab: chrome.tabs.Tab | null = null;
  for (const tab of toClose) {
    if (tab.active) {
      closedActiveTab = tab;
    }
    if (tab.id != null) {
      await safeRemoveTab(tab.id);
    }
  }

  if (closedActiveTab && keep.id != null) {
    try {
      await chrome.tabs.update(keep.id, { active: true });
      if (keep.windowId != null && keep.windowId !== closedActiveTab.windowId) {
        await chrome.windows.update(keep.windowId, { focused: true });
      }
    } catch {}
  }

  recentCreatedTabId = null;
}

function sortTabsToClose(tabs: chrome.tabs.Tab[]): chrome.tabs.Tab[] {
  return [...tabs].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) {
      return a.pinned ? 1 : -1;
    }
    return (b.lastAccessed || 0) - (a.lastAccessed || 0) || (b.id || 0) - (a.id || 0);
  });
}

async function enforceGlobalTabLimits(settings: Settings): Promise<void> {
  const maxPerWindow = parseTabLimitInput(settings?.maxTabsPerWindow);
  const maxTotal = parseTabLimitInput(settings?.maxTabsTotal);

  if (!maxPerWindow && !maxTotal) {
    return;
  }

  const windows = await chrome.windows.getAll({
    populate: true,
    windowTypes: ["normal"]
  });

  const closedTabIds = new Set<number>();

  if (maxPerWindow) {
    for (const win of windows) {
      const eligibleTabs = (win.tabs || []).filter(
        (tab) => !isProtectedTab(tab) && tab.id && !closedTabIds.has(tab.id)
      );
      const overflow = eligibleTabs.length - maxPerWindow;
      if (overflow <= 0) continue;

      const tabsToClose = sortTabsToClose(eligibleTabs).slice(0, overflow);
      for (const tab of tabsToClose) {
        if (tab.id) {
          closedTabIds.add(tab.id);
          await safeRemoveTab(tab.id);
        }
      }

      notify("Window tab limit reached", `Each window is limited to ${maxPerWindow} open tab(s).`);
    }
  }

  if (maxTotal) {
    const allEligibleTabs = windows
      .flatMap((win) => win.tabs || [])
      .filter((tab) => !isProtectedTab(tab) && tab.id && !closedTabIds.has(tab.id));

    const overflow = allEligibleTabs.length - maxTotal;
    if (overflow > 0) {
      const tabsToClose = sortTabsToClose(allEligibleTabs).slice(0, overflow);
      for (const tab of tabsToClose) {
        if (tab.id) {
          closedTabIds.add(tab.id);
          await safeRemoveTab(tab.id);
        }
      }

      notify("Total tab limit reached", `Total open tabs across all windows is limited to ${maxTotal}.`);
    }
  }
}

async function enforceTimeLimits(
  tabs: chrome.tabs.Tab[],
  rules: TimeRule[],
  settings: Settings
): Promise<void> {
  const usage = await getUsage();
  const pathUsage = await getPathUsage();

  for (const tab of tabs) {
    const targetUrl = tab.url || tab.pendingUrl || "";
    const matchingRules = (rules || []).filter((rule) => {
      return (
        rule.enabled !== false &&
        Number(rule.minutes) &&
        urlMatchesPatterns(targetUrl, rule.patterns)
      );
    });

    for (const rule of matchingRules) {
      const targetHost = rule.mode === "each" ? getHost(targetUrl) : "";
      const used = periodUsageForTimeRule(
        usage,
        pathUsage,
        rule.patterns,
        rule.period || PERIODS.DAILY,
        new Date(),
        targetHost
      );
      if (used < Number(rule.minutes) * 60 * 1000) continue;

      await closeRestrictedTab(tab, settings);
      break;
    }
  }
}

async function getTimerStatus(url: string) {
  if (!(await urlMatchesAnyTimeLimit(url))) return null;

  const settings = await getSettings();
  const usage = await getUsage();
  const pathUsage = await getPathUsage();
  const host = getHost(url || "");
  const matchingRules = (settings.timeLimits || []).filter((rule) => {
    return (
      rule.enabled !== false &&
      Number(rule.minutes) &&
      urlMatchesPatterns(url || "", rule.patterns)
    );
  });

  if (!matchingRules.length) return null;

  const statuses = matchingRules.map((rule) => {
    const limitMs = Number(rule.minutes) * 60 * 1000;
    const targetHost = rule.mode === "each" ? host : "";
    const usedMs = periodUsageForTimeRule(
      usage,
      pathUsage,
      rule.patterns,
      rule.period || PERIODS.DAILY,
      new Date(),
      targetHost
    );

    return {
      name: rule.name || host,
      period: rule.period || PERIODS.DAILY,
      scope: rule.mode || "group",
      limitMs,
      usedMs,
      remainingMs: Math.max(0, limitMs - usedMs)
    };
  });

  return statuses.sort((a, b) => a.remainingMs - b.remainingMs)[0];
}

async function urlMatchesAnyTimeLimit(url: string): Promise<boolean> {
  const settings = await getSettings();
  return (settings.timeLimits || []).some((rule) => {
    return (
      rule.enabled !== false &&
      Number(rule.minutes) &&
      urlMatchesPatterns(url || "", rule.patterns)
    );
  });
}

async function safeRemoveTab(tabId: number): Promise<void> {
  try {
    await chrome.tabs.remove(tabId);
  } catch {}
}

async function closeRestrictedTab(tab: chrome.tabs.Tab | number, settings?: Settings): Promise<void> {
  const tabId = typeof tab === "object" ? tab.id : tab;
  let windowId = typeof tab === "object" ? tab.windowId : null;

  if (!tabId) return;

  try {
    if (!windowId) {
      const tabInfo = await chrome.tabs.get(tabId);
      windowId = tabInfo?.windowId;
    } else {
      await chrome.tabs.get(tabId);
    }
  } catch {
    return;
  }

  let isOnlyTabInWindow = false;
  if (windowId) {
    try {
      const windowTabs = await chrome.tabs.query({ windowId });
      isOnlyTabInWindow = windowTabs.length === 1 && windowTabs[0].id === tabId;
    } catch {
      isOnlyTabInWindow = false;
    }
  }

  if (isOnlyTabInWindow && windowId) {
    const activeSettings = settings || (await getSettings());
    const maxTotal = parseTabLimitInput(activeSettings?.maxTabsTotal);
    const maxPerWindow = parseTabLimitInput(activeSettings?.maxTabsPerWindow);

    let canKeepEmptyTab = true;

    if (maxPerWindow && maxPerWindow < 1) {
      canKeepEmptyTab = false;
    }

    if (canKeepEmptyTab && maxTotal) {
      try {
        const windows = await chrome.windows.getAll({
          populate: true,
          windowTypes: ["normal"]
        });
        const allEligibleTabs = windows
          .flatMap((win) => win.tabs || [])
          .filter((t) => !isProtectedTab(t));
        if (allEligibleTabs.length > maxTotal) {
          canKeepEmptyTab = false;
        }
      } catch {
        canKeepEmptyTab = false;
      }
    }

    if (canKeepEmptyTab) {
      try {
        const createProps: chrome.tabs.CreateProperties = { windowId, active: true };
        if (typeof tab === "object" && typeof tab.index === "number") {
          createProps.index = tab.index;
        }
        await chrome.tabs.create(createProps);
        await safeRemoveTab(tabId);
        return;
      } catch {
        try {
          await chrome.tabs.update(tabId, { url: "about:blank" });
          return;
        } catch {}
      }
    }
  }

  await safeRemoveTab(tabId);
}

async function getReminderStatus(
  url: string,
  { isVisible = true, hasMedia = false }: { isVisible?: boolean; hasMedia?: boolean } = {}
) {
  if (!url || !getHost(url)) return null;

  const settings = await getSettings();
  const matchingRules = (settings.reminders || []).filter((rule) => {
    return (
      rule.enabled !== false &&
      Number(rule.intervalMinutes) > 0 &&
      normalizePatterns(rule.patterns).length > 0 &&
      urlMatchesPatterns(url, rule.patterns)
    );
  });

  if (!matchingRules.length) return null;

  const reminderState = await getReminderState();
  const now = Date.now();
  let activeRule: ReminderRule | null = null;
  let activeState: any = null;

  for (const rule of matchingRules) {
    const state = reminderState[rule.id];
    if ((state as any)?.triggered) {
      activeRule = rule;
      activeState = state;
      break;
    }
  }

  if (!activeRule) {
    activeRule = matchingRules[0];
    activeState = reminderState[activeRule.id] || {
      elapsedMs: 0,
      lastTickAt: now,
      triggered: false
    };
  }

  const limitMs = Number(activeRule.intervalMinutes) * 60 * 1000;
  const timeSinceLast = now - (activeState.lastTickAt || now);

  if (timeSinceLast > 10 * 60 * 1000) {
    activeState.elapsedMs = 0;
    activeState.triggered = false;
    delete activeState.snoozedUntil;
  } else if (idleState === "active" && (isVisible || hasMedia)) {
    if (!activeState.triggered) {
      if (!activeState.snoozedUntil || now >= activeState.snoozedUntil) {
        delete activeState.snoozedUntil;
        const increment = Math.min(Math.max(0, timeSinceLast), 2000);
        activeState.elapsedMs = (activeState.elapsedMs || 0) + increment;
      }
    }
  }

  activeState.lastTickAt = now;

  if (activeState.snoozedUntil && now >= activeState.snoozedUntil) {
    delete activeState.snoozedUntil;
    activeState.triggered = true;
  } else if (!activeState.snoozedUntil && activeState.elapsedMs >= limitMs) {
    activeState.triggered = true;
  }

  reminderState[activeRule.id] = activeState;
  await saveReminderState(reminderState);

  const host = getHost(url);
  return {
    ruleId: activeRule.id,
    name: activeRule.name || host,
    minutes: Number(activeRule.intervalMinutes),
    message: "",
    host,
    elapsedMs: activeState.elapsedMs,
    limitMs,
    shouldTrigger: Boolean(activeState.triggered)
  };
}

async function dismissReminder(ruleId: string): Promise<void> {
  if (!ruleId) return;
  const reminderState = await getReminderState();
  if (reminderState[ruleId]) {
    const state = reminderState[ruleId] as any;
    state.elapsedMs = 0;
    state.triggered = false;
    state.lastTickAt = Date.now();
    delete state.snoozedUntil;
    await saveReminderState(reminderState);
  }
}

async function takeBreakAndCloseTabs(ruleId: string): Promise<void> {
  await dismissReminder(ruleId);

  const settings = await getSettings();
  const rule = (settings.reminders || []).find((candidate) => candidate.id === ruleId);
  if (!rule || !normalizePatterns(rule.patterns).length) return;

  const allTabs = await chrome.tabs.query({});
  const tabsToClose = allTabs.filter(
    (tab) => !isProtectedTab(tab) && urlMatchesPatterns(tab.url || tab.pendingUrl || "", rule.patterns)
  );

  for (const tab of tabsToClose) {
    await closeRestrictedTab(tab, settings);
  }
}

async function snoozeReminder(ruleId: string, minutes = 5): Promise<void> {
  if (!ruleId) return;
  const reminderState = await getReminderState();
  if (reminderState[ruleId]) {
    const state = reminderState[ruleId] as any;
    state.triggered = false;
    state.snoozedUntil = Date.now() + (Number(minutes) || 5) * 60 * 1000;
    state.lastTickAt = Date.now();
    await saveReminderState(reminderState);
  }
}

function notify(title: string, message: string): void {
  console.info(`[Aura] ${title}: ${message}`);
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes[STORAGE_KEYS.SETTINGS]) {
    const newSettings = changes[STORAGE_KEYS.SETTINGS].newValue as Settings | undefined;
    const oldSettings = changes[STORAGE_KEYS.SETTINGS].oldValue as Settings | undefined;
    if (newSettings && newSettings.iconEmoji !== oldSettings?.iconEmoji) {
      updateExtensionIcon(newSettings.iconEmoji);
    }
  }
});

async function loadDefaultIconImageData(): Promise<Record<number, ImageData>> {
  const sizes = [16, 32, 48, 128];
  const imageData: Record<number, ImageData> = {};
  for (const size of sizes) {
    try {
      const url = chrome.runtime.getURL(`icons/${size}.png`);
      const response = await fetch(url);
      const blob = await response.blob();
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(size, size);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, size, size);
        imageData[size] = ctx.getImageData(0, 0, size, size);
      }
    } catch (err) {
      console.warn(`Could not load default icon for size ${size}:`, err);
    }
  }
  return imageData;
}

function createEmojiImageDataSet(emoji: string): Record<number, ImageData> {
  const SIZES = [16, 24, 32, 48, 64, 128];
  const fontFam = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';

  const srcSize = 128;
  const srcCanvas = new OffscreenCanvas(srcSize, srcSize);
  const srcCtx = srcCanvas.getContext("2d");
  if (!srcCtx) return {};

  srcCtx.font = `100px ${fontFam}`;
  srcCtx.textAlign = "center";
  srcCtx.textBaseline = "middle";
  srcCtx.fillText(emoji, srcSize / 2, srcSize / 2);

  const imgData = srcCtx.getImageData(0, 0, srcSize, srcSize);
  const data = imgData.data;
  let minX = srcSize;
  let minY = srcSize;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < srcSize; y++) {
    const rowOffset = y * srcSize * 4;
    for (let x = 0; x < srcSize; x++) {
      if (data[rowOffset + x * 4 + 3] > 15) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const result: Record<number, ImageData> = {};

  if (maxX < minX || maxY < minY) {
    for (const size of SIZES) {
      const canvas = new OffscreenCanvas(size, size);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.font = `${Math.round(size * 1.2)}px ${fontFam}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(emoji, size / 2, size / 2);
        result[size] = ctx.getImageData(0, 0, size, size);
      }
    }
    return result;
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;

  for (const size of SIZES) {
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext("2d");
    if (!ctx) continue;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    const targetDim = size * 0.98;
    const scale = Math.min(targetDim / cropW, targetDim / cropH);
    const destW = cropW * scale;
    const destH = cropH * scale;
    const destX = (size - destW) / 2;
    const destY = (size - destH) / 2;

    ctx.drawImage(srcCanvas, minX, minY, cropW, cropH, destX, destY, destW, destH);
    result[size] = ctx.getImageData(0, 0, size, size);
  }

  return result;
}

async function updateExtensionIcon(emoji?: string): Promise<void> {
  const trimmed = typeof emoji === "string" ? emoji.trim() : "";
  if (!trimmed) {
    try {
      const defaultImageData = await loadDefaultIconImageData();
      if (Object.keys(defaultImageData).length > 0) {
        await chrome.action.setIcon({ imageData: defaultImageData });
      } else {
        await chrome.action.setIcon({
          path: {
            16: "icons/16.png",
            32: "icons/32.png",
            48: "icons/48.png",
            128: "icons/128.png"
          }
        });
      }
    } catch (err) {
      console.warn("Failed to reset extension icon to default:", err);
    }
    return;
  }

  try {
    const imageData = createEmojiImageDataSet(trimmed);
    await chrome.action.setIcon({ imageData });
  } catch (err) {
    console.warn("Failed to set extension icon to emoji:", err);
  }
}

getSettings().then((settings) => {
  if (settings.iconEmoji) {
    updateExtensionIcon(settings.iconEmoji);
  }
});

async function handleGenerateArticleQuiz(message: {
  title?: string;
  url?: string;
  content?: string;
}) {
  const settings = await getSettings();
  const theme = settings.theme || "system";
  try {
    const quiz = await generateArticleQuizWithGemini({
      apiKey: settings.newTabQuiz?.geminiApiKey || "",
      model: settings.newTabQuiz?.model || DEFAULT_GEMINI_MODEL,
      title: String(message.title || ""),
      url: String(message.url || ""),
      content: String(message.content || "")
    });
    return { ok: true, quiz, theme };
  } catch (error) {
    return {
      ok: false,
      theme,
      error: error instanceof Error ? error.message : String(error)
    };
  }
}

async function triggerArticleQuizOnTab(tabId: number): Promise<{ ok: boolean; error?: string }> {
  try {
    await chrome.tabs.sendMessage(tabId, { type: "AURA_START_ARTICLE_QUIZ" });
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: "Refresh this page once so Aura can connect, then try again."
    };
  }
}

async function triggerArticleQuizOnActiveTab(): Promise<{ ok: boolean; error?: string }> {
  const settings = await getSettings();
  if (!settings.newTabQuiz?.geminiApiKey?.trim()) {
    return {
      ok: false,
      error: "Add your Gemini API key in Settings first."
    };
  }

  let [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url || !/^https?:\/\//i.test(tab.url)) {
    const [fallbackTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (fallbackTab && fallbackTab.url && /^https?:\/\//i.test(fallbackTab.url)) {
      tab = fallbackTab;
    }
  }

  if (!tab?.id || !tab.url || !/^https?:\/\//i.test(tab.url)) {
    return {
      ok: false,
      error: "Open a web article tab first, then trigger the quiz."
    };
  }

  return triggerArticleQuizOnTab(tab.id);
}

function setupContextMenus(): void {
  if (!chrome.contextMenus) return;
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create(
      {
        id: "aura-add-to-notes",
        title: "Add to Aura Notes",
        contexts: ["selection"]
      },
      () => {
        void chrome.runtime.lastError;
      }
    );
    chrome.contextMenus.create(
      {
        id: "aura-article-quiz",
        title: "Quiz me on this article",
        contexts: ["page"]
      },
      () => {
        void chrome.runtime.lastError;
      }
    );
  });
}

setupContextMenus();

if (chrome.contextMenus?.onClicked) {
  chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId === "aura-add-to-notes" && info.selectionText) {
      const text = info.selectionText.trim();
      if (!text) return;
      const currentNotes = await getNotes();
      currentNotes.unshift({
        id: createUUID(),
        body: text,
        pinned: false,
        updatedAt: Date.now()
      });
      await saveNotes(currentNotes);
      return;
    }

    if (info.menuItemId === "aura-article-quiz" && tab?.id && tab.url && /^https?:\/\//i.test(tab.url)) {
      await triggerArticleQuizOnTab(tab.id);
    }
  });
}
