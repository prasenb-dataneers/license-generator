(() => {
  const SHA256_RE = /^[0-9a-f]{64}$/;

  const el = {
    publicKeyHex: document.getElementById("publicKeyHex"),
    testKeyBanner: document.getElementById("testKeyBanner"),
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
    resultCard: document.getElementById("resultCard"),
    resultFilename: document.getElementById("resultFilename"),
    resHolder: document.getElementById("resHolder"),
    resExpires: document.getElementById("resExpires"),
    resFingerprint: document.getElementById("resFingerprint"),
    jsonPreview: document.getElementById("jsonPreview"),
    downloadBtn: document.getElementById("downloadBtn"),
    copyBtn: document.getElementById("copyBtn"),
    historySection: document.getElementById("historySection"),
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
    await navigator.clipboard.writeText(text);
    const prev = buttonEl.textContent;
    buttonEl.textContent = "Copied!";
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
    el.resultCard.classList.remove("hidden");
  }

  function renderHistory(items) {
    el.historyBody.innerHTML = "";
    if (!items.length) {
      el.historyEmpty.classList.remove("hidden");
      return;
    }
    el.historyEmpty.classList.add("hidden");

    for (const item of items) {
      const tr = document.createElement("tr");

      const tdHolder = document.createElement("td");
      tdHolder.textContent = item.holder;

      const tdFp = document.createElement("td");
      tdFp.className = "mono";
      tdFp.title = item.fingerprint;
      tdFp.textContent = `${item.fingerprint.slice(0, 12)}...${item.fingerprint.slice(-6)}`;

      const tdExp = document.createElement("td");
      tdExp.className = "mono";
      tdExp.textContent = item.expires.slice(0, 10);

      const tdCreated = document.createElement("td");
      tdCreated.className = "mono";
      tdCreated.textContent = item.created_at.replace("T", " ").replace("+00:00", "");

      const tdActions = document.createElement("td");
      tdActions.className = "actions";

      const dlBtn = document.createElement("a");
      dlBtn.href = `/api/licenses/${item.id}/download`;
      dlBtn.className = "btn btn-primary btn-sm";
      dlBtn.textContent = "Download";
      dlBtn.style.textDecoration = "none";

      const cpBtn = document.createElement("button");
      cpBtn.type = "button";
      cpBtn.className = "btn btn-secondary btn-sm";
      cpBtn.textContent = "Copy";
      cpBtn.addEventListener("click", () => copyJson(item.license, cpBtn));

      tdActions.append(dlBtn, cpBtn);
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
    el.publicKeyHex.textContent = `${status.public_key_hex.slice(0, 16)}...`;
    el.publicKeyHex.title = status.public_key_hex;
    if (status.is_test_key) {
      el.testKeyBanner.classList.remove("hidden");
    }
    historyEnabled = Boolean(status.history_enabled);
    if (historyEnabled) {
      el.historySection.classList.remove("hidden");
      await loadHistory();
    }
  }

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
