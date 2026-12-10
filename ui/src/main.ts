import { getLocale, setLocale, t, translateBackendError } from "./i18n";
import {
  DEFAULT_HUB,
  DEFAULT_PINNED,
  displayName,
  fmtPlan,
  fmtReset,
  formatSubWindowLabel,
  isUsable,
  primaryWindow,
  resolveProviders,
  toRemaining,
} from "./providers";
import {
  getState,
  onSnapshotUpdated,
  openExternalUrl,
  openOnboarding,
  refreshNow,
  resizePopover,
  switchAccount,
  togglePin,
  updateConfig,
} from "./tauri";
import type { AppConfig, CustomWindow, HubSnapshot, LanguagePref, ProviderId } from "./types";

let currentConfig: AppConfig | null = null;
let currentSnapshot: HubSnapshot | null = null;
let settingsOpen = false;

const NEUTRAL_GRAY = "#8E8E93";
const DANGER_RED = "#FF3B30";

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

function fitHeight(): void {
  requestAnimationFrame(() => {
    const shell = document.getElementById("shell");
    if (!shell) return;
    const h = Math.ceil(shell.getBoundingClientRect().height) + 2;
    resizePopover(h).catch(() => {});
  });
}

interface SubWindowEntry extends CustomWindow {
  displayLabel?: string;
}

function renderMain(): void {
  const root = byId<HTMLElement>("view-main");
  root.classList.toggle("hidden", settingsOpen);
  byId<HTMLElement>("view-settings").classList.toggle("hidden", !settingsOpen);
  byId<HTMLButtonElement>("btn-settings").classList.toggle("active", settingsOpen);

  if (!settingsOpen) {
    root.innerHTML = "";
    if (currentSnapshot?.error) {
      const err = document.createElement("div");
      err.className = "error-banner";
      err.textContent = translateBackendError(currentSnapshot.error);
      root.appendChild(err);
    }

    const pinned = currentConfig?.pinned ?? [];
    const provMap = currentSnapshot?.providers ?? {};
    const activeProviders = resolveProviders(currentSnapshot, pinned);
    const ordered = [
      ...activeProviders.filter((p) => pinned.includes(p.id)),
      ...activeProviders.filter((p) => !pinned.includes(p.id)),
    ];

    ordered.forEach((prov, pIdx) => {
      if (pIdx > 0) {
        const sep = document.createElement("div");
        sep.className = "sep";
        root.appendChild(sep);
      }

      const accs = provMap[prov.id] ?? [];
      const usable = accs.filter(isUsable).length;
      const isPinned = pinned.includes(prov.id);

      const hdr = document.createElement("div");
      hdr.className = "prov-hdr";
      const left = document.createElement("div");
      left.className = "prov-hdr-left";
      // Brand color lives only in the 6px dot; the name stays neutral text.
      const provDot = document.createElement("i");
      provDot.className = "prov-dot";
      provDot.style.background = usable > 0 ? prov.color : NEUTRAL_GRAY;
      const provNameEl = document.createElement("span");
      provNameEl.className = "prov-name";
      provNameEl.textContent = prov.name;
      const provCntEl = document.createElement("span");
      provCntEl.className = "prov-hdr-cnt";
      provCntEl.textContent = t("status.usableCount", { usable, total: accs.length });
      left.append(provDot, provNameEl, provCntEl);

      const star = document.createElement("button");
      star.className = `pin-star ${isPinned ? "pinned" : ""}`;
      star.textContent = isPinned ? "★" : "☆";
      star.title = isPinned ? t("action.pinHide") : t("action.pinShow");
      star.onclick = async () => {
        currentConfig = await togglePin(prov.id);
        renderAll();
      };

      hdr.append(left, star);
      root.appendChild(hdr);

      if (!accs.length) {
        const empty = document.createElement("div");
        empty.className = "hint";
        empty.textContent = t("status.noAccounts");
        root.appendChild(empty);
        return;
      }

      accs.forEach((a, i) => {
        const planTxt = fmtPlan(a.plan);
        const { rem, resetAt, label, usedCwIdx } = primaryWindow(a.quota);
        const paused = Boolean(a.paused);
        const exhausted = rem !== null && rem <= 0;
        const reauth = Boolean(a.needsReauth);
        const dimmed = paused || exhausted;
        const barCol = reauth ? DANGER_RED : dimmed ? NEUTRAL_GRAY : prov.color;
        const idSuffix = a.idSuffix ?? "";
        const canSwitch = accs.length > 1 && !a.active && !reauth && idSuffix.length >= 4;

        const line = document.createElement("div");
        line.className = [
          "acc-line",
          a.active ? "active" : "",
          dimmed ? "dimmed" : "",
          reauth ? "reauth" : "",
          canSwitch ? "clickable" : "",
        ]
          .filter(Boolean)
          .join(" ");
        line.style.setProperty("--prov", barCol);
        if (canSwitch) {
          const doSwitch = async (): Promise<void> => {
            byId<HTMLElement>("footer-status").textContent = t("status.switching");
            try {
              currentSnapshot = await switchAccount(prov.id, idSuffix);
              renderAll();
            } catch (e) {
              byId<HTMLElement>("footer-status").textContent = translateBackendError(e);
            }
          };
          line.title = t("action.switchAccount");
          line.setAttribute("role", "button");
          line.tabIndex = 0;
          line.onclick = () => void doSwitch();
          line.onkeydown = (ev) => {
            if (ev.key !== "Enter" && ev.key !== " ") return;
            ev.preventDefault();
            void doSwitch();
          };
        }

        const leftEl = document.createElement("div");
        leftEl.className = "acc-left";
        const nameEl = document.createElement("span");
        nameEl.className = "acc-name";
        nameEl.textContent = displayName(a, i + 1, planTxt);
        // Status dot: filled brand color when active (●), hollow neutral ring otherwise (○).
        const dotEl = document.createElement("i");
        dotEl.className = "acc-dot";
        leftEl.append(dotEl, nameEl);
        if (planTxt) {
          const badge = document.createElement("span");
          badge.className = "plan-badge";
          badge.textContent = planTxt;
          leftEl.appendChild(badge);
        }

        const rightEl = document.createElement("div");
        rightEl.className = "acc-right";

        const track = document.createElement("div");
        track.className = "mini-track";
        const fill = document.createElement("div");
        fill.className = "mini-fill";
        fill.style.background = barCol;
        fill.style.width = reauth ? "100%" : `${rem !== null ? rem : 0}%`;
        track.appendChild(fill);

        const pctEl = document.createElement("span");
        pctEl.className = "acc-pct";
        if (rem === null && !reauth) pctEl.classList.add("unknown");
        pctEl.textContent = reauth
          ? t("status.reauth")
          : rem !== null
            ? `${rem}%`
            : t("status.unknown");

        const resetEl = document.createElement("span");
        resetEl.className = "acc-reset";
        if (paused) {
          resetEl.textContent = t("status.paused");
        } else if (exhausted) {
          resetEl.textContent = resetAt
            ? t("status.exhaustedWithReset", { reset: fmtReset(resetAt) })
            : t("status.exhausted");
        } else if (resetAt) {
          resetEl.textContent = fmtReset(resetAt);
        } else {
          resetEl.textContent = label;
        }

        // Hover-only arrow on switchable rows; the column is always reserved so rows stay aligned.
        const goEl = document.createElement("span");
        goEl.className = "acc-go";
        goEl.setAttribute("aria-hidden", "true");
        goEl.textContent = canSwitch ? "→" : "";

        rightEl.append(track, pctEl, resetEl, goEl);
        line.append(leftEl, rightEl);
        root.appendChild(line);

        // Compact inline sub-windows (5h windows, Weekly windows, Fable, First-party, API usage)
        const allCw = a.quota?.customWindows ?? [];
        const subWindows: SubWindowEntry[] = [];
        if (a.quota?.fiveHourPercent != null && a.quota?.weeklyPercent != null) {
          subWindows.push({
            label: t("window.weekly"),
            percent: a.quota.weeklyPercent,
            resetAt: a.quota.weeklyResetAt ?? null,
          });
        }
        allCw.forEach((cw, cwIdx) => {
          if (cwIdx === usedCwIdx) return;
          subWindows.push({ ...cw, displayLabel: formatSubWindowLabel(cw, allCw) });
        });

        if (subWindows.length) {
          const strip = document.createElement("div");
          strip.className = "sub-strip";
          for (const cw of subWindows) {
            const cwRem = cw.percent != null ? toRemaining(cw.percent) : null;
            const cwEx = cwRem !== null && cwRem <= 0;
            const cwCol = cwEx || paused ? NEUTRAL_GRAY : prov.color;
            const cwLabel = cw.displayLabel || cw.label || t("window.quota");
            const isShortWindow = cwLabel.includes("(5h)");
            const resetTxt = isShortWindow && cw.resetAt ? ` · ${fmtReset(cw.resetAt)}` : "";

            const pill = document.createElement("span");
            pill.className = cwEx || paused ? "sub-pill dimmed" : "sub-pill";
            if (cw.resetAt) pill.title = `${cwLabel}: ${fmtReset(cw.resetAt)}`;

            const lblSpan = document.createElement("span");
            lblSpan.className = "sub-label";
            lblSpan.textContent = cwLabel;
            const dotBar = document.createElement("span");
            dotBar.className = "sub-dot-bar";
            const dotFill = document.createElement("span");
            dotFill.className = "sub-dot-fill";
            dotFill.style.background = cwCol;
            dotFill.style.width = `${cwRem ?? 0}%`;
            dotBar.appendChild(dotFill);
            const valSpan = document.createElement("span");
            valSpan.className = "sub-val";
            valSpan.textContent = `${cwRem !== null ? `${cwRem}%` : "-"}${resetTxt}`;

            pill.append(lblSpan, dotBar, valSpan);
            strip.appendChild(pill);
          }
          root.appendChild(strip);
        }
      });
    });
  }

  const ts = currentSnapshot?.fetchedAt
    ? new Date(currentSnapshot.fetchedAt).toLocaleTimeString(getLocale())
    : "-";
  byId<HTMLElement>("footer-status").textContent = t("status.updated", {
    ts,
    src: currentSnapshot?.authSource || "-",
  });
  fitHeight();
}

function renderSettings(): void {
  if (!currentConfig) return;
  byId<HTMLInputElement>("inp-hub").value = currentConfig.hubBase || "";
  byId<HTMLSelectElement>("inp-interval").value = String(currentConfig.refreshIntervalSec || 60);
  byId<HTMLSelectElement>("inp-language").value = currentConfig.language || "auto";
  byId<HTMLInputElement>("inp-read-key").value = currentConfig.readKey || "";
  byId<HTMLInputElement>("inp-cf-id").value = currentConfig.cfAccessClientId || "";
  byId<HTMLInputElement>("inp-cf-secret").value = currentConfig.cfAccessClientSecret || "";
  byId<HTMLElement>("auth-source-badge").textContent =
    currentSnapshot?.authSource || t("settings.authAuto");

  const grid = byId<HTMLElement>("pin-toggles");
  grid.innerHTML = "";
  for (const prov of resolveProviders(currentSnapshot, currentConfig.pinned)) {
    const lbl = document.createElement("label");
    lbl.className = "pin-item";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.value = prov.id;
    cb.checked = (currentConfig.pinned ?? []).includes(prov.id);
    const dot = document.createElement("i");
    dot.className = "prov-dot";
    dot.style.background = prov.color;
    const span = document.createElement("span");
    span.textContent = prov.name;
    lbl.append(cb, dot, span);
    grid.appendChild(lbl);
  }
}

function renderAll(): void {
  renderSettings();
  renderMain();
}

byId<HTMLButtonElement>("btn-settings").onclick = () => {
  settingsOpen = !settingsOpen;
  renderMain();
};

byId<HTMLButtonElement>("btn-run-wizard").onclick = () => {
  openOnboarding().catch(() => {});
};

byId<HTMLButtonElement>("btn-refresh").onclick = async () => {
  byId<HTMLElement>("footer-status").textContent = t("status.refreshing");
  currentSnapshot = await refreshNow();
  renderAll();
};

byId<HTMLSelectElement>("inp-language").onchange = async (e) => {
  const target = e.currentTarget as HTMLSelectElement;
  await setLocale(target.value as LanguagePref);
  renderMain();
};

document.querySelectorAll<HTMLButtonElement>("[data-hub]").forEach((btn) => {
  btn.onclick = () => {
    byId<HTMLInputElement>("inp-hub").value = btn.dataset.hub ?? DEFAULT_HUB;
  };
});

byId<HTMLButtonElement>("btn-save-settings").onclick = async () => {
  const checked = Array.from(
    document.querySelectorAll<HTMLInputElement>("#pin-toggles input:checked")
  ).map((el) => el.value as ProviderId);

  const nextCfg: AppConfig = {
    hubBase: byId<HTMLInputElement>("inp-hub").value.trim() || DEFAULT_HUB,
    pinned: checked.length ? checked : [...DEFAULT_PINNED],
    refreshIntervalSec: Number(byId<HTMLSelectElement>("inp-interval").value) || 60,
    language: (byId<HTMLSelectElement>("inp-language").value as LanguagePref) || "auto",
    onboardingCompleted: true,
    readKey: byId<HTMLInputElement>("inp-read-key").value.trim(),
    cfAccessClientId: byId<HTMLInputElement>("inp-cf-id").value.trim(),
    cfAccessClientSecret: byId<HTMLInputElement>("inp-cf-secret").value.trim(),
  };

  await setLocale(nextCfg.language);
  const msg = byId<HTMLElement>("settings-msg");
  msg.textContent = t("settings.testing");
  try {
    currentSnapshot = await updateConfig(nextCfg);
    currentConfig = nextCfg;
    msg.textContent = currentSnapshot.error
      ? t("settings.errorPrefix", { err: translateBackendError(currentSnapshot.error) })
      : t("settings.savedOk");
    renderAll();
  } catch (e) {
    msg.textContent = translateBackendError(e);
  }
};

function hubBaseUrl(): string {
  return (currentConfig?.hubBase || DEFAULT_HUB).replace(/\/$/, "");
}

document.querySelectorAll<HTMLButtonElement>("[data-open]").forEach((btn) => {
  btn.onclick = () => {
    const hash = btn.dataset.open ?? "";
    openExternalUrl(`${hubBaseUrl()}/#${hash}`).catch(() => {});
  };
});

byId<HTMLButtonElement>("btn-open-usage").onclick = () => {
  openExternalUrl(`${hubBaseUrl()}/#usage`).catch(() => {});
};

byId<HTMLButtonElement>("btn-open-adv").onclick = () => {
  openExternalUrl(`${hubBaseUrl()}/#advanced`).catch(() => {});
};

async function init(): Promise<void> {
  const st = await getState();
  currentConfig = st.config;
  currentSnapshot = st.snapshot;
  await setLocale(currentConfig?.language || "auto");
  renderAll();
  if (!currentSnapshot) {
    currentSnapshot = await refreshNow();
    renderAll();
  }
  await onSnapshotUpdated((snap) => {
    currentSnapshot = snap;
    renderAll();
  });
}

void init();
