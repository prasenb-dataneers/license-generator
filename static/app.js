(() => {
  const SHA256_RE = /^[0-9a-f]{64}$/;

  const el = {
    keyDot: document.getElementById("keyDot"),
    keyModeText: document.getElementById("keyModeText"),
    publicKeyHex: document.getElementById("publicKeyHex"),
    testKeyBanner: document.getElementById("testKeyBanner"),
    ledgerStatCard: document.getElementById("ledgerStatCard"),
    ledgerCount: document.getElementById("ledgerCount"),
    lastIssuedCard: document.getElementById("lastIssuedCard"),
    lastIssuedName: document.getElementById("lastIssuedName"),
    reopenDrawerBtn: document.getElementById("reopenDrawerBtn"),
    openDrawerBtn: document.getElementById("openDrawerBtn"),
    closeDrawerBtn: document.getElementById("closeDrawerBtn"),
    drawerBackdrop: document.getElementById("drawerBackdrop"),
    drawerTitle: document.getElementById("drawerTitle"),
    form: document.getElementById("licenseForm"),
    holder: document.getElementById("holder"),
    fingerprint: document.getElementById("fingerprint"),
    fpFile: document.getElementById("fpFile"),
    fpHint: document.getElementById("fpHint"),
    daysPanel: document.getElementById("daysPanel"),
    expiresPanel: document.getElementById("expiresPanel"),
    days: document.getElementById("days"),
    expires: document.getElementById("expires"),
    formError: document.getElementById("formError"),
    submitBtn: document.getElementById("submitBtn"),
    resultSection: document.getElementById("resultSection"),
    resultFilename: document.getElementById("resultFilename"),
    resHolder: document.getElementById("resHolder"),
    resExpires: document.getElementById("resExpires"),
    resFingerprint: document.getElementById("resFingerprint"),
    jsonPreview: document.getElementById("jsonPreview"),
    downloadBtn: document.getElementById("downloadBtn"),
    copyBtn: document.getElementById("copyBtn"),
    historySection: document.getElementById("historySection"),
    statelessNotice: document.getElementById("statelessNotice"),
    searchInput: document.getElementById("searchInput"),
    historyBody: document.getElementById("historyBody"),
    historyEmpty: document.getElementById("historyEmpty"),
  };

  let expiryMode = "days";
  let historyEnabled = false;
  let lastResult = null;
  let searchTimer = null;

  function normalizeFp(raw) {
    return (raw || "").trim().toLowerCase();
  }

  function updateFingerprintHint() {
    const val = normalizeFp(el.fingerprint.value);
    el.fpHint.classList.remove("valid", "invalid");
    if (!val) {
      el.fpHint.textContent = "Paste the 64-character SHA-256 hex string or upload hardware.key.";
      return;
    }
    if (SHA256_RE.test(val)) {
      el.fpHint.textContent = "Valid SHA-256 fingerprint (64 hex chars).";
      el.fpHint.classList.add("valid");
    } else {
      el.fpHint.textContent = `Invalid format (${val.length}/64 hex chars).`;
      el.fpHint.classList.add("invalid");
    }
  }

  async function loadFingerprintFile(file) {
    if (!file) return;
    showError("");
    if (file.size > 4096) {
      showError(`"${file.name}" is too large (${file.size} bytes) to be a hardware.key file.`);
      return;
    }
    const text = await file.text();
    const fp = normalizeFp(text);
    el.fingerprint.value = fp;
    updateFingerprintHint();
    if (!SHA256_RE.test(fp)) {
      showError(`"${file.name}" does not contain a valid 64-character SHA-256 hex fingerprint.`);
    }
  }

  function showError(msg) {
    if (!msg) {
      el.formError.classList.add("hidden");
      el.formError.textContent = "";
      return;
    }
    el.formError.textContent = msg;
    el.formError.classList.remove("hidden");
  }

  function openDrawer(mode = "issue") {
    el.drawerTitle.textContent = mode === "inspect" ? "Inspect .lic artifact" : "Issue new .lic";
    el.drawerBackdrop.classList.remove("hidden");
    if (mode === "issue") {
      el.holder.focus();
    }
  }

  function closeDrawer() {
    el.drawerBackdrop.classList.add("hidden");
  }

  function triggerDownload(filename, licenseObj) {
    const blob = new Blob([JSON.stringify(licenseObj, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function copyJson(licenseObj, buttonEl) {
    const text = JSON.stringify(licenseObj, null, 2);
    let ok = false;
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch (_) {
        ok = false;
      }
    }
    if (!ok) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-9999px";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      try {
        ok = document.execCommand("copy");
      } catch (_) {
        ok = false;
      }
      ta.remove();
    }
    const prev = buttonEl.textContent;
    buttonEl.textContent = ok ? "Copied" : "Copy failed";
    setTimeout(() => {
      buttonEl.textContent = prev;
    }, 1500);
  }

  function renderResult(data) {
    lastResult = data;
    el.resultFilename.textContent = data.filename;
    el.resHolder.textContent = data.license.holder;
    el.resExpires.textContent = data.license.expires;
    el.resFingerprint.textContent = data.license.fingerprint;
    el.jsonPreview.textContent = JSON.stringify(data.license, null, 2);
    el.resultSection.classList.remove("hidden");

    el.lastIssuedName.textContent = data.filename;
    el.lastIssuedCard.classList.remove("hidden");
  }

  function renderHistory(items) {
    el.historyBody.innerHTML = "";
    el.ledgerCount.textContent = String(items.length);

    if (!items.length) {
      el.historyEmpty.classList.remove("hidden");
      return;
    }
    el.historyEmpty.classList.add("hidden");

    for (const item of items) {
      const tr = document.createElement("tr");

      const tdHolder = document.createElement("td");
      tdHolder.textContent = item.holder;
      tdHolder.style.fontWeight = "500";

      const tdFp = document.createElement("td");
      tdFp.className = "mono";
      tdFp.title = item.fingerprint;
      tdFp.textContent = `${item.fingerprint.slice(0, 12)}...${item.fingerprint.slice(-6)}`;

      const tdExp = document.createElement("td");
      tdExp.className = "mono";
      tdExp.textContent = item.expires.slice(0, 10);

      const tdCreated = document.createElement("td");
      tdCreated.className = "mono";
      tdCreated.style.color = "var(--muted)";
      tdCreated.textContent = item.created_at.replace("T", " ").replace("+00:00", "");

      const tdActions = document.createElement("td");
      tdActions.className = "col-actions";

      const actionsWrap = document.createElement("div");
      actionsWrap.className = "row-actions";

      const inspectBtn = document.createElement("button");
      inspectBtn.type = "button";
      inspectBtn.className = "btn btn-ghost btn-sm";
      inspectBtn.textContent = "Inspect";
      inspectBtn.addEventListener("click", () => {
        renderResult({ filename: item.filename, license: item.license });
        openDrawer("inspect");
      });

      const dlBtn = document.createElement("a");
      dlBtn.href = `/api/licenses/${item.id}/download`;
      dlBtn.className = "btn btn-ghost btn-sm";
      dlBtn.textContent = ".lic";

      const cpBtn = document.createElement("button");
      cpBtn.type = "button";
      cpBtn.className = "btn btn-ghost btn-sm";
      cpBtn.textContent = "Copy";
      cpBtn.addEventListener("click", () => copyJson(item.license, cpBtn));

      actionsWrap.append(inspectBtn, dlBtn, cpBtn);
      tdActions.append(actionsWrap);
      tr.append(tdHolder, tdFp, tdExp, tdCreated, tdActions);
      el.historyBody.appendChild(tr);
    }
  }

  async function loadHistory(query = "") {
    if (!historyEnabled) return;
    const params = query ? `?q=${encodeURIComponent(query)}` : "";
    const res = await fetch(`/api/licenses${params}`);
    if (!res.ok) return;
    const data = await res.json();
    if (data.enabled) {
      renderHistory(data.items);
    }
  }

  async function init() {
    const res = await fetch("/api/status");
    const status = await res.json();

    el.publicKeyHex.textContent = `${status.public_key_hex.slice(0, 24)}...`;
    el.publicKeyHex.title = status.public_key_hex;

    if (status.is_test_key) {
      el.keyDot.classList.add("warn");
      el.keyModeText.textContent = "RFC 8032 test key";
      el.testKeyBanner.classList.remove("hidden");
    } else {
      el.keyDot.classList.remove("warn");
      el.keyModeText.textContent = "Production key";
    }

    historyEnabled = Boolean(status.history_enabled);
    if (historyEnabled) {
      el.historySection.classList.remove("hidden");
      el.statelessNotice.classList.add("hidden");
      await loadHistory();
    } else {
      el.historySection.classList.add("hidden");
      el.ledgerStatCard.classList.add("hidden");
      el.searchInput.classList.add("hidden");
      el.statelessNotice.classList.remove("hidden");
    }
  }

  el.openDrawerBtn.addEventListener("click", () => openDrawer("issue"));
  el.reopenDrawerBtn.addEventListener("click", () => openDrawer("inspect"));
  el.closeDrawerBtn.addEventListener("click", closeDrawer);
  el.drawerBackdrop.addEventListener("click", (e) => {
    if (e.target === el.drawerBackdrop) closeDrawer();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !el.drawerBackdrop.classList.contains("hidden")) {
      closeDrawer();
    }
  });

  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      expiryMode = btn.dataset.mode;
      document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
      btn.classList.add("active");
      el.daysPanel.classList.toggle("hidden", expiryMode !== "days");
      el.expiresPanel.classList.toggle("hidden", expiryMode !== "expires");
    });
  });

  document.querySelectorAll(".preset").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".preset").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      el.days.value = btn.dataset.days;
    });
  });

  el.days.addEventListener("input", () => {
    document.querySelectorAll(".preset").forEach((p) => {
      p.classList.toggle("active", p.dataset.days === el.days.value);
    });
  });

  el.fingerprint.addEventListener("input", updateFingerprintHint);

  el.fpFile.addEventListener("change", () => {
    const file = el.fpFile.files?.[0];
    loadFingerprintFile(file);
    el.fpFile.value = "";
  });

  el.fingerprint.addEventListener("dragover", (e) => {
    e.preventDefault();
    el.fingerprint.classList.add("drag-over");
  });

  el.fingerprint.addEventListener("dragleave", () => {
    el.fingerprint.classList.remove("drag-over");
  });

  el.fingerprint.addEventListener("drop", (e) => {
    e.preventDefault();
    el.fingerprint.classList.remove("drag-over");
    const file = e.dataTransfer?.files?.[0];
    loadFingerprintFile(file);
  });

  el.form.addEventListener("submit", async (e) => {
    e.preventDefault();
    showError("");

    const holder = el.holder.value.trim();
    const fingerprint = normalizeFp(el.fingerprint.value);
    if (!holder) {
      showError("Holder / customer name is required.");
      return;
    }
    if (!SHA256_RE.test(fingerprint)) {
      showError("Hardware fingerprint must be a 64-character SHA-256 hex string.");
      return;
    }

    const payload = { holder, fingerprint };
    if (expiryMode === "days") {
      const daysVal = Number.parseInt(el.days.value, 10);
      if (Number.isNaN(daysVal)) {
        showError("Enter a valid number of days.");
        return;
      }
      payload.days = daysVal;
    } else {
      if (!el.expires.value) {
        showError("Select an explicit expiry date and time.");
        return;
      }
      payload.expires = `${el.expires.value}:00+00:00`;
    }

    el.submitBtn.disabled = true;
    try {
      const res = await fetch("/api/licenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        showError(data.detail || "Failed to generate license.");
        return;
      }
      renderResult(data);
      await loadHistory(el.searchInput.value);
    } catch (err) {
      showError(`Network error: ${err.message}`);
    } finally {
      el.submitBtn.disabled = false;
    }
  });

  el.downloadBtn.addEventListener("click", () => {
    if (lastResult) {
      triggerDownload(lastResult.filename, lastResult.license);
    }
  });

  el.copyBtn.addEventListener("click", () => {
    if (lastResult) {
      copyJson(lastResult.license, el.copyBtn);
    }
  });

  el.searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadHistory(el.searchInput.value), 200);
  });

  init();
})();
