const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const { openUrl } = window.__TAURI__.opener;
const { t, setLocale, getLocale, translateBackendError } = window.I18N;

const PROVIDERS = [
  { id: "google-antigravity", name: "Antigravity", color: "#4285F4" },
  { id: "xai", name: "Grok", color: "#38BDF8" },
  { id: "anthropic", name: "Claude", color: "#D97757" },
  { id: "openai", name: "Codex", color: "#10A37F" },
  { id: "cursor", name: "Cursor", color: "#A855F7" },
  { id: "local-llm", name: "Local LLM", color: "#F59E0B" },
];

const PLAN_LABELS = {
  max_20x: "Max 20x",
  max_5x: "Max 5x",
  pro: "Pro",
  plus: "Plus",
  team: "Team",
  enterprise: "Enterprise",
  ultra: "Ultra",
  "g1-ultra-tier": "Ultra",
  "g1-ultra-lite-tier": "Ultra Lite",
  "free-tier": "Free",
  free: "Free",
};

let currentConfig = null;
let currentSnapshot = null;
let settingsOpen = false;
let onboardingOpen = false;
let onboardingStep = 1;

function fmtPlan(p) {
  if (!p) return "";
  return PLAN_LABELS[String(p).trim().toLowerCase()] || String(p).trim();
}

function fmtReset(ms) {
  if (!ms) return "";
  const ts = ms > 100_000_000_000 ? ms : ms * 1000;
  const diff = Math.floor((ts - Date.now()) / 1000);
  if (diff <= 0) return t("time.soon");
  const d = Math.floor(diff / 86400);
  const h = Math.floor((diff % 86400) / 3600);
  const m = Math.floor((diff % 3600) / 60);
  if (d > 0) return t("time.dh", { d, h });
  if (h > 0) return t("time.hm", { h, m });
  return t("time.m", { m });
}

function pickCustomPrimaryIdx(customWindows) {
  if (!Array.isArray(customWindows) || !customWindows.length) return -1;
  const weeklyIdx = customWindows.findIndex(
    (w) => w && w.percent != null && String(w.label || "").toLowerCase().includes("weekly")
  );
  if (weeklyIdx >= 0) return weeklyIdx;
  return customWindows.findIndex((w) => w && w.percent != null);
}

function primaryWindow(q) {
  if (!q) return { rem: null, resetAt: null, label: "", usedCwIdx: -1 };
  const toRem = (u) => Math.max(0, Math.min(100, Math.round(100 - Number(u))));
  if (q.fiveHourPercent != null) return { rem: toRem(q.fiveHourPercent), resetAt: q.fiveHourResetAt, label: t("window.5h"), usedCwIdx: -1 };
  if (q.weeklyPercent != null) return { rem: toRem(q.weeklyPercent), resetAt: q.weeklyResetAt, label: t("window.weekly"), usedCwIdx: -1 };
  if (q.monthlyPercent != null) return { rem: toRem(q.monthlyPercent), resetAt: q.monthlyResetAt, label: t("window.monthly"), usedCwIdx: -1 };
  const cwIdx = pickCustomPrimaryIdx(q.customWindows);
  if (cwIdx >= 0) {
    const cw = q.customWindows[cwIdx];
    return {
      rem: toRem(cw.percent),
      resetAt: cw.resetAt,
      label: cw.label || t("window.quota"),
      usedCwIdx: cwIdx,
    };
  }
  return { rem: null, resetAt: null, label: "", usedCwIdx: -1 };
}

function formatSubWindowLabel(cw, allCustomWindows) {
  const raw = (cw.label || "").trim();
  if (!raw) return t("window.quota");
  if (!raw.toLowerCase().includes("weekly") && !raw.toLowerCase().includes("5h")) {
    const hasWeeklyPair = (allCustomWindows || []).some(
      (other) => String(other?.label || "").trim().toLowerCase() === `${raw.toLowerCase()} (weekly)`
    );
    if (hasWeeklyPair) return `${raw} (5h)`;
  }
  return raw;
}

function isUsable(a) {
  if (a.paused || a.needsReauth) return false;
  const h = (a.health || "").toLowerCase();
  if (h.includes("fail") || h.includes("rate") || h.includes("limit")) return false;
  const { rem } = primaryWindow(a.quota);
  return rem === null || rem > 0;
}

function displayName(a, idx, planTxt) {
  const label = (a.label || "").trim();
  const email = (a.email || "").trim();
  if (label && email && label !== email) {
    if (planTxt && label.toLowerCase() === planTxt.toLowerCase()) return email;
    return `${label} (${email})`;
  }
  if (label || email) return label || email;
  return a.idSuffix ? `Account ${idx} (${a.idSuffix})` : `Account ${idx}`;
}

function fitHeight() {
  requestAnimationFrame(() => {
    const shell = document.getElementById("shell");
    if (!shell) return;
    const h = Math.ceil(shell.getBoundingClientRect().height) + 2;
    invoke("resize_popover", { height: h }).catch(() => {});
  });
}

function renderOnboardingHudPreview(selectedIds) {
  const box = document.getElementById("ob-hud-preview");
  if (!box) return;
  box.innerHTML = "";
  const chosen = PROVIDERS.filter((p) => selectedIds.includes(p.id));
  const list = chosen.length ? chosen : PROVIDERS.slice(0, 2);
  list.forEach((prov, idx) => {
    const slot = document.createElement("div");
    slot.className = "ob-hud-slot";
    const samplePct = [78, 95, 64, 88, 92, 100][idx % 6];
    const sampleCnt = [2, 2, 1, 1, 1, 1][idx % 6];
    slot.innerHTML = `<span class="ob-hud-num" style="color:${prov.color}">${sampleCnt}</span><span class="ob-hud-bar"><span class="ob-hud-fill" style="width:${samplePct}%;background:${prov.color}"></span></span>`;
    box.appendChild(slot);
  });
}

function renderOnboarding() {
  const obView = document.getElementById("view-onboarding");
  if (!obView) return;
  obView.classList.toggle("hidden", !onboardingOpen);
  if (!onboardingOpen) return;

  document.getElementById("ob-step-label").textContent = t("onboarding.stepLabel", { step: onboardingStep });
  document.querySelectorAll("[data-ob-dot]").forEach((dot) => {
    dot.classList.toggle("active", Number(dot.dataset.obDot) <= onboardingStep);
  });
  [1, 2, 3].forEach((n) => {
    document.getElementById(`ob-step-${n}`).classList.toggle("hidden", onboardingStep !== n);
  });

  if (currentConfig) {
    document.getElementById("ob-language").value = currentConfig.language || "auto";
    if (!document.getElementById("ob-hub").value) {
      document.getElementById("ob-hub").value = currentConfig.hubBase || "http://127.0.0.1:10100";
    }
    if (!document.getElementById("ob-read-key").value && currentConfig.readKey) {
      document.getElementById("ob-read-key").value = currentConfig.readKey;
    }
    if (!document.getElementById("ob-cf-id").value && currentConfig.cfAccessClientId) {
      document.getElementById("ob-cf-id").value = currentConfig.cfAccessClientId;
    }
    if (!document.getElementById("ob-cf-secret").value && currentConfig.cfAccessClientSecret) {
      document.getElementById("ob-cf-secret").value = currentConfig.cfAccessClientSecret;
    }
  }

  if (onboardingStep === 3) {
    const grid = document.getElementById("ob-pin-toggles");
    grid.innerHTML = "";
    const pinned = currentConfig?.pinned || ["google-antigravity", "xai"];
    for (const prov of PROVIDERS) {
      const lbl = document.createElement("label");
      lbl.className = "pin-item";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.value = prov.id;
      cb.checked = pinned.includes(prov.id);
      cb.onchange = () => {
        const sel = [...grid.querySelectorAll("input:checked")].map((el) => el.value);
        renderOnboardingHudPreview(sel);
      };
      const span = document.createElement("span");
      span.style.color = prov.color;
      span.textContent = prov.name;
      lbl.appendChild(cb);
      lbl.appendChild(span);
      grid.appendChild(lbl);
    }
    renderOnboardingHudPreview(pinned);
  }
  fitHeight();
}

function renderMain() {
  const root = document.getElementById("view-main");
  root.classList.toggle("hidden", settingsOpen || onboardingOpen);
  document.getElementById("view-settings").classList.toggle("hidden", !settingsOpen || onboardingOpen);
  document.getElementById("btn-settings").classList.toggle("active", settingsOpen && !onboardingOpen);
  renderOnboarding();

  if (!settingsOpen && !onboardingOpen) {
    root.innerHTML = "";
    if (currentSnapshot?.error) {
      const err = document.createElement("div");
      err.className = "error-banner";
      err.textContent = translateBackendError(currentSnapshot.error);
      root.appendChild(err);
    }

    const pinned = currentConfig?.pinned || [];
    const provMap = currentSnapshot?.providers || {};
    const ordered = [
      ...PROVIDERS.filter((p) => pinned.includes(p.id)),
      ...PROVIDERS.filter((p) => !pinned.includes(p.id)),
    ];

    ordered.forEach((prov, pIdx) => {
      if (pIdx > 0) {
        const sep = document.createElement("div");
        sep.className = "sep";
        root.appendChild(sep);
      }

      const accs = provMap[prov.id] || [];
      const usable = accs.filter(isUsable).length;
      const isPinned = pinned.includes(prov.id);

      const hdr = document.createElement("div");
      hdr.className = "prov-hdr";
      const left = document.createElement("div");
      left.className = "prov-hdr-left";
      left.style.color = usable > 0 ? prov.color : "#8E8E93";
      left.innerHTML = `<span>${prov.name}</span><span class="prov-hdr-cnt">${t("status.usableCount", { usable, total: accs.length })}</span>`;

      const star = document.createElement("button");
      star.className = `pin-star ${isPinned ? "pinned" : ""}`;
      star.textContent = isPinned ? "★" : "☆";
      star.title = isPinned ? t("action.pinHide") : t("action.pinShow");
      star.onclick = async () => {
        currentConfig = await invoke("toggle_pin", { provider: prov.id });
        renderAll();
      };

      hdr.appendChild(left);
      hdr.appendChild(star);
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
        const paused = !!a.paused;
        const exhausted = rem !== null && rem <= 0;
        const reauth = !!a.needsReauth;
        const dimmed = paused || exhausted;
        const barCol = reauth ? "#FF3B30" : dimmed ? "#8E8E93" : prov.color;
        const canSwitch = !a.active && !reauth && (a.idSuffix || "").length >= 4 && prov.id !== "local-llm";

        const line = document.createElement("div");
        line.className = `acc-line ${dimmed ? "dimmed" : ""} ${canSwitch ? "clickable" : ""}`;
        if (canSwitch) {
          line.title = t("action.switchAccount");
          line.onclick = async () => {
            document.getElementById("footer-status").textContent = t("status.switching");
            try {
              currentSnapshot = await invoke("switch_account", { provider: prov.id, idSuffix: a.idSuffix });
              renderAll();
            } catch (e) {
              document.getElementById("footer-status").textContent = translateBackendError(e);
            }
          };
        }

        const leftEl = document.createElement("div");
        leftEl.className = "acc-left";
        const nameEl = document.createElement("span");
        nameEl.className = "acc-name";
        nameEl.style.color = barCol;
        nameEl.textContent = `${a.active ? "●" : "○"} ${displayName(a, i + 1, planTxt)}`;
        leftEl.appendChild(nameEl);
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
        pctEl.style.color = rem === null && !reauth ? "#8E8E93" : barCol;
        pctEl.textContent = reauth ? t("status.reauth") : rem !== null ? `${rem}%` : t("status.unknown");

        const resetEl = document.createElement("span");
        resetEl.className = "acc-reset";
        if (paused) {
          resetEl.textContent = t("status.paused");
        } else if (exhausted) {
          resetEl.textContent = resetAt ? t("status.exhaustedWithReset", { reset: fmtReset(resetAt) }) : t("status.exhausted");
        } else if (resetAt) {
          resetEl.textContent = `${fmtReset(resetAt)}`;
        } else {
          resetEl.textContent = label || "";
        }

        rightEl.appendChild(track);
        rightEl.appendChild(pctEl);
        rightEl.appendChild(resetEl);

        line.appendChild(leftEl);
        line.appendChild(rightEl);
        root.appendChild(line);

        // Compact inline sub-windows (5h windows, Weekly windows, Fable, First-party, API usage)
        const allCw = a.quota?.customWindows || [];
        const subWindows = [];
        if (a.quota?.fiveHourPercent != null && a.quota?.weeklyPercent != null) {
          subWindows.push({ label: t("window.weekly"), percent: a.quota.weeklyPercent, resetAt: a.quota.weeklyResetAt });
        }
        allCw.forEach((cw, cwIdx) => {
          if (cwIdx === usedCwIdx) return;
          subWindows.push({ ...cw, displayLabel: formatSubWindowLabel(cw, allCw) });
        });

        if (subWindows.length) {
          const strip = document.createElement("div");
          strip.className = "sub-strip";
          for (const cw of subWindows) {
            const cwRem = cw.percent != null ? Math.max(0, Math.min(100, Math.round(100 - Number(cw.percent)))) : null;
            const cwEx = cwRem !== null && cwRem <= 0;
            const cwCol = cwEx || paused ? "#8E8E93" : prov.color;
            const cwLabel = cw.displayLabel || cw.label || t("window.quota");
            const isShortWindow = cwLabel.includes("(5h)");
            const resetTxt = isShortWindow && cw.resetAt ? ` · ${fmtReset(cw.resetAt)}` : "";
            const pill = document.createElement("span");
            pill.className = "sub-pill";
            pill.style.color = cwCol;
            if (cw.resetAt) pill.title = `${cwLabel}: ${fmtReset(cw.resetAt)}`;
            pill.innerHTML = `<span>${cwLabel}</span><span class="sub-dot-bar"><span class="sub-dot-fill" style="background:${cwCol};width:${cwRem != null ? cwRem : 0}%"></span></span><span>${cwRem != null ? `${cwRem}%` : "-"}${resetTxt}</span>`;
            strip.appendChild(pill);
          }
          root.appendChild(strip);
        }
      });
    });
  }

  const ts = currentSnapshot?.fetchedAt ? new Date(currentSnapshot.fetchedAt).toLocaleTimeString(getLocale()) : "-";
  document.getElementById("footer-status").textContent = t("status.updated", {
    ts,
    src: currentSnapshot?.authSource || "-",
  });
  fitHeight();
}

function renderSettings() {
  if (!currentConfig) return;
  document.getElementById("inp-hub").value = currentConfig.hubBase || "";
  document.getElementById("inp-interval").value = String(currentConfig.refreshIntervalSec || 60);
  document.getElementById("inp-language").value = currentConfig.language || "auto";
  document.getElementById("inp-read-key").value = currentConfig.readKey || "";
  document.getElementById("inp-cf-id").value = currentConfig.cfAccessClientId || "";
  document.getElementById("inp-cf-secret").value = currentConfig.cfAccessClientSecret || "";
  document.getElementById("auth-source-badge").textContent = currentSnapshot?.authSource || t("settings.authAuto");

  const grid = document.getElementById("pin-toggles");
  grid.innerHTML = "";
  for (const prov of PROVIDERS) {
    const lbl = document.createElement("label");
    lbl.className = "pin-item";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.value = prov.id;
    cb.checked = (currentConfig.pinned || []).includes(prov.id);
    const span = document.createElement("span");
    span.style.color = prov.color;
    span.textContent = prov.name;
    lbl.appendChild(cb);
    lbl.appendChild(span);
    grid.appendChild(lbl);
  }
}

function renderAll() {
  renderSettings();
  renderMain();
}

document.getElementById("btn-settings").onclick = () => {
  onboardingOpen = false;
  settingsOpen = !settingsOpen;
  renderMain();
};

document.getElementById("btn-run-wizard").onclick = () => {
  settingsOpen = false;
  onboardingOpen = true;
  onboardingStep = 1;
  document.getElementById("ob-conn-msg").textContent = "";
  renderMain();
};

document.getElementById("ob-language").onchange = async (e) => {
  if (currentConfig) currentConfig.language = e.target.value;
  await setLocale(e.target.value);
  renderAll();
};

document.querySelectorAll("[data-ob-hub]").forEach((btn) => {
  btn.onclick = () => {
    document.getElementById("ob-hub").value = btn.dataset.obHub;
  };
});

document.getElementById("ob-next-1").onclick = () => {
  onboardingStep = 2;
  renderMain();
};

document.getElementById("ob-back-2").onclick = () => {
  onboardingStep = 1;
  renderMain();
};

document.getElementById("ob-skip-2").onclick = () => {
  onboardingStep = 3;
  renderMain();
};

document.getElementById("ob-test-2").onclick = async () => {
  const nextCfg = {
    hubBase: document.getElementById("ob-hub").value.trim() || "http://127.0.0.1:10100",
    pinned: currentConfig?.pinned || ["google-antigravity", "xai"],
    refreshIntervalSec: currentConfig?.refreshIntervalSec || 60,
    language: document.getElementById("ob-language").value || "auto",
    onboardingCompleted: false,
    readKey: document.getElementById("ob-read-key").value.trim(),
    cfAccessClientId: document.getElementById("ob-cf-id").value.trim(),
    cfAccessClientSecret: document.getElementById("ob-cf-secret").value.trim(),
  };
  const msg = document.getElementById("ob-conn-msg");
  msg.textContent = t("settings.testing");
  try {
    currentSnapshot = await invoke("update_config", { config: nextCfg });
    currentConfig = nextCfg;
    if (currentSnapshot.error) {
      msg.textContent = t("settings.errorPrefix", { err: translateBackendError(currentSnapshot.error) });
    } else {
      const totalAccs = Object.values(currentSnapshot.providers || {}).reduce((sum, arr) => sum + (arr?.length || 0), 0);
      msg.textContent = t("onboarding.connectedCount", { count: totalAccs });
      onboardingStep = 3;
      renderAll();
    }
  } catch (e) {
    msg.textContent = translateBackendError(e);
  }
};

document.getElementById("ob-back-3").onclick = () => {
  onboardingStep = 2;
  renderMain();
};

document.getElementById("ob-finish-3").onclick = async () => {
  const checked = [...document.querySelectorAll("#ob-pin-toggles input:checked")].map((el) => el.value);
  const nextCfg = {
    hubBase: document.getElementById("ob-hub").value.trim() || currentConfig?.hubBase || "http://127.0.0.1:10100",
    pinned: checked.length ? checked : ["google-antigravity", "xai"],
    refreshIntervalSec: currentConfig?.refreshIntervalSec || 60,
    language: document.getElementById("ob-language").value || currentConfig?.language || "auto",
    onboardingCompleted: true,
    readKey: document.getElementById("ob-read-key").value.trim() || currentConfig?.readKey || "",
    cfAccessClientId: document.getElementById("ob-cf-id").value.trim() || currentConfig?.cfAccessClientId || "",
    cfAccessClientSecret: document.getElementById("ob-cf-secret").value.trim() || currentConfig?.cfAccessClientSecret || "",
  };
  await setLocale(nextCfg.language);
  try {
    currentSnapshot = await invoke("update_config", { config: nextCfg });
    currentConfig = nextCfg;
  } catch (_) {}
  onboardingOpen = false;
  settingsOpen = false;
  renderAll();
};

document.getElementById("btn-refresh").onclick = async () => {
  document.getElementById("footer-status").textContent = t("status.refreshing");
  currentSnapshot = await invoke("refresh_now");
  renderAll();
};

document.getElementById("inp-language").onchange = async (e) => {
  await setLocale(e.target.value);
  renderMain();
};

document.querySelectorAll("[data-hub]").forEach((btn) => {
  btn.onclick = () => {
    document.getElementById("inp-hub").value = btn.dataset.hub;
  };
});

document.getElementById("btn-save-settings").onclick = async () => {
  const checked = [...document.querySelectorAll("#pin-toggles input:checked")].map((el) => el.value);
  const nextCfg = {
    hubBase: document.getElementById("inp-hub").value.trim() || "http://127.0.0.1:10100",
    pinned: checked.length ? checked : ["google-antigravity", "xai"],
    refreshIntervalSec: Number(document.getElementById("inp-interval").value) || 60,
    language: document.getElementById("inp-language").value || "auto",
    onboardingCompleted: true,
    readKey: document.getElementById("inp-read-key").value.trim(),
    cfAccessClientId: document.getElementById("inp-cf-id").value.trim(),
    cfAccessClientSecret: document.getElementById("inp-cf-secret").value.trim(),
  };
  await setLocale(nextCfg.language);
  const msg = document.getElementById("settings-msg");
  msg.textContent = t("settings.testing");
  try {
    currentSnapshot = await invoke("update_config", { config: nextCfg });
    currentConfig = nextCfg;
    msg.textContent = currentSnapshot.error
      ? t("settings.errorPrefix", { err: translateBackendError(currentSnapshot.error) })
      : t("settings.savedOk");
    renderAll();
  } catch (e) {
    msg.textContent = translateBackendError(e);
  }
};

document.querySelectorAll("[data-open]").forEach((btn) => {
  btn.onclick = () => {
    const base = (currentConfig?.hubBase || "http://127.0.0.1:10100").replace(/\/$/, "");
    openUrl(`${base}/#${btn.dataset.open}`);
  };
});

document.getElementById("btn-open-usage").onclick = () => {
  const base = (currentConfig?.hubBase || "http://127.0.0.1:10100").replace(/\/$/, "");
  openUrl(`${base}/#usage`);
};

document.getElementById("btn-open-adv").onclick = () => {
  const base = (currentConfig?.hubBase || "http://127.0.0.1:10100").replace(/\/$/, "");
  openUrl(`${base}/#advanced`);
};

async function init() {
  const st = await invoke("get_state");
  currentConfig = st.config;
  currentSnapshot = st.snapshot;
  await setLocale(currentConfig?.language || "auto");
  if (!currentSnapshot) {
    currentSnapshot = await invoke("refresh_now");
  }
  if (!currentConfig?.onboardingCompleted && (!currentSnapshot || currentSnapshot.error === "err:no_auth_key")) {
    onboardingOpen = true;
    onboardingStep = 1;
  }
  renderAll();
  await listen("snapshot-updated", (e) => {
    currentSnapshot = e.payload;
    renderAll();
  });
}

init();
