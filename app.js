/* Multi-Source Human MSC Secretome Cloud Dashboard v2.2 Engine */
(() => {
  const COMP_LABELS = {
    Classical_Soluble_Secreted: { zh: "純可溶性分泌", cls: "badge-soluble", color: "#059669" },
    Secreted_and_EV_Shared: { zh: "分泌與 EV 共有", cls: "badge-shared", color: "#2563eb" },
    Membrane_Shed_or_Receptor: { zh: "膜脫落 / 受體", cls: "badge-mem", color: "#7c3aed" },
    Signal_Positive_Secreted_or_ER: { zh: "含訊號胜肽 (Signal+)", cls: "badge-sig", color: "#0284c7" },
    EV_Enriched_Cargo: { zh: "EV 高可信載體", cls: "badge-ev", color: "#d97706" },
    EV_Reported_NonClassical: { zh: "EV 曾報導非典型", cls: "badge-ev", color: "#f59e0b" },
    Intracellular_or_Unclassified: { zh: "胞內 / 未分類背景", cls: "badge-intra", color: "#94a3b8" },
  };

  const SCOPE_TO_OVERLAP = {
    secreted: "Classical_Secreted_or_ECM",
    dda_secreted: "DDA_Only_Classical_Secreted_or_ECM",
    bonafide: "Bona_Fide_Secretome_Secreted_plus_EV",
    all: "All_Detected_Proteins",
  };

  const SCOPE_NAMES = {
    secreted: "經典分泌 / ECM 蛋白",
    dda_secreted: "僅 DDA 佇列經典分泌 / ECM",
    bonafide: "廣義真實 Secretome（分泌 + 高可信 EV）",
    all: "全部檢出蛋白聯集",
  };

  const SIM_DESCS = {
    Spearman_Rank_Correlation: "研究內 Percentile Rank 豐度之 Spearman 相關係數 ρ（於兩來源共同量測到的經典分泌蛋白上計算，完全排除 DIA/DDA 深度偏差；下方括號為共同量測蛋白數）。",
    Top150_HighAbundance_Jaccard: "各組織來源僅取研究內平均 Rank 前 150 名最高豐度經典分泌蛋白（|A|=|B|=150）計算 Jaccard，消除偵測深度分母失真。",
    Overlap_Coefficient: "Szymkiewicz–Simpson 重疊係數（|A∩B| / min(|A|,|B|)），衡量較小檢出集合（如 iPSC-MSC）被另一來源涵蓋的比例。",
    DDA_Only_Classical_Secreted_Jaccard: "僅納入 14 個 DDA 原始佇列（排除 3 個超高深度 Orbitrap Astral DIA 佇列）計算同平台內經典分泌 Jaccard。",
    Raw_Jaccard: "未校正前之全量經典分泌 Jaccard（對照用：可見 DIA 深度使 AD/PL 與 iPSC 數值人為偏低）。",
  };

  const SHORT_SRC_CODES = ["AD", "BM", "UC", "PL", "De", "iP"];

  let DATA = null;
  let state = {
    scope: "secreted",
    sort: "tier",
    simMetric: "Spearman_Rank_Correlation",
    selectedMask: 63,
    selectedPreset: "pan6",
    pairFilter: null,
    explorerQuery: "",
    explorerComp: "ALL",
    explorerPage: 1,
    tauTier: "HIGH",
    tauSource: "ALL",
    tauConf: "ALL",
    tauHideSerum: true,
    tauQuery: "",
    tauPage: 1,
    activeSource: "PAN_CORE",
    activePathwayLib: "MSigDB_Hallmark_2020",
    sourceTableMode: "enriched",
    sourceTableQuery: "",
    sourceTablePage: 1,
    neuroAxis: "ALL",
    neuroAutoMoa: "ALL",
    neuroTier: "ALL",
    neuroSrc: "ALL",
    neuroQuery: "",
    neuroPage: 1,
  };

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const bitCount = (n) => {
    let c = 0;
    while (n) { c += n & 1; n >>= 1; }
    return c;
  };
  const maskToSources = (mask) => DATA.sources.filter((_, i) => (mask & (1 << i)) !== 0);
  const tierColor = (nBits) => (nBits === 6 ? "#059669" : nBits === 5 ? "#2563eb" : nBits >= 2 ? "#6366f1" : "#ea580c");

  function renderSpark6(ranks) {
    return `<div class="spark6">${ranks
      .map((r, i) => {
        const pct = Math.round((r || 0) * 100);
        const col = DATA.source_profiles[DATA.sources[i]].color;
        return `<div class="spark6-col" title="${DATA.sources[i]}: Rank ${pct}%">
          <div class="spark6-bar-bg"><div class="spark6-bar-fg" style="height:${pct}%;background:${col}"></div></div>
          <span class="spark6-lbl">${SHORT_SRC_CODES[i]}</span>
        </div>`;
      })
      .join("")}</div>`;
  }

  function getScopedGenes(scope = state.scope) {
    const out = [];
    for (const g of DATA.genes) {
      if (scope === "secreted") {
        if (g.sc === 1 && g.m > 0) out.push({ ...g, activeMask: g.m });
      } else if (scope === "dda_secreted") {
        if (g.sc === 1 && g.md > 0) out.push({ ...g, activeMask: g.md });
      } else if (scope === "bonafide") {
        if (g.bf === 1 && g.m > 0) out.push({ ...g, activeMask: g.m });
      } else {
        if (g.m > 0) out.push({ ...g, activeMask: g.m });
      }
    }
    return out;
  }

  function downloadCSV(filename, headers, rows) {
    const lines = [headers.join(",")];
    for (const r of rows) {
      lines.push(r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","));
    }
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function renderPagination(elId, page, total, onChange) {
    const el = document.getElementById(elId);
    if (!el || total <= 1) { if (el) el.innerHTML = ""; return; }
    const btns = [`<button class="page-btn" ${page <= 1 ? "disabled" : ""} data-p="${page - 1}">上一頁</button>`];
    const start = Math.max(1, page - 2);
    const end = Math.min(total, start + 4);
    for (let p = start; p <= end; p++) {
      btns.push(`<button class="page-btn ${p === page ? "active" : ""}" data-p="${p}">${p}</button>`);
    }
    btns.push(`<button class="page-btn" ${page >= total ? "disabled" : ""} data-p="${page + 1}">下一頁</button>`);
    el.innerHTML = btns.join("");
    el.querySelectorAll("button").forEach((b) => {
      b.addEventListener("click", () => {
        const p = Number(b.dataset.p);
        if (p >= 1 && p <= total) onChange(p);
      });
    });
  }

  // -------------------------------------------------------------------------
  // 1. KPI Summary Bar
  // -------------------------------------------------------------------------
  function renderKPIs() {
    const s = DATA.summary;
    const ddaSecCount = getScopedGenes("dda_secreted").length;
    document.getElementById("cnt-secreted").textContent = s.total_classical_secreted_or_ecm.toLocaleString();
    document.getElementById("cnt-dda").textContent = ddaSecCount.toLocaleString();
    document.getElementById("cnt-bonafide").textContent = s.total_bona_fide_secretome.toLocaleString();
    document.getElementById("cnt-all").textContent = s.total_unique_genes.toLocaleString();
    document.getElementById("meta-updated").textContent = `更新日期：${DATA.generated_at}`;

    const ph4Neuro = DATA.neuro_ol_targets.filter((t) => t.tier === "Tier1_Approved_Drug").length;
    const lowTau = DATA.tau_profiles.filter((t) => t.tau < 0.25).length;

    const kpis = [
      { label: "公開資料來源 / 佇列", value: `7 / ${s.total_cohorts}`, sub: "含完整培養條件 Metadata" },
      { label: "經典分泌 / ECM 核心集", value: s.total_classical_secreted_or_ecm.toLocaleString(), sub: `總聯集 ${s.total_unique_genes.toLocaleString()} 基因` },
      { label: "6/6 通用核心 & 低 τ 穩定", value: `${s.pan_6of6_classical_secreted} / ${lowTau}`, sub: "210 全來源共有 · 90 低 τ (τ<0.25)" },
      { label: "同研究純組織變異 (R²)", value: "39–82%", sub: "跨研究平台批次佔 52.3%" },
      { label: "四軸神經可成藥標的", value: DATA.neuro_ol_targets.length.toLocaleString(), sub: `其中 ${ph4Neuro} 個具 Phase 4 核准藥物` },
      { label: "濕實驗錨點驗證 Panel", value: `${DATA.anchor_panel.length} 因子`, sub: "3 CQA + 4 來源鑑別 + 5 四軸效力" },
    ];
    document.getElementById("kpi-grid").innerHTML = kpis
      .map(
        (k) => `<div class="kpi-card">
          <div class="kpi-label">${esc(k.label)}</div>
          <div class="kpi-value">${esc(k.value)}</div>
          <div class="kpi-sub">${esc(k.sub)}</div>
        </div>`
      )
      .join("");
  }

  // -------------------------------------------------------------------------
  // 2. Interactive SVG UpSet Intersection Plot
  // -------------------------------------------------------------------------
  function renderUpSet() {
    const genes = getScopedGenes();
    const maskBuckets = new Map();
    const srcTotals = new Array(DATA.sources.length).fill(0);
    for (const g of genes) {
      const m = g.activeMask;
      maskBuckets.set(m, (maskBuckets.get(m) || 0) + 1);
      for (let i = 0; i < DATA.sources.length; i++) if (m & (1 << i)) srcTotals[i]++;
    }

    let combos = Array.from(maskBuckets.entries()).map(([mask, count]) => ({
      mask, count, bits: bitCount(mask), sources: maskToSources(mask),
    }));
    if (state.sort === "tier") {
      combos.sort((a, b) => {
        const prio = (x) => (x === 6 ? 0 : x === 5 ? 1 : x === 1 ? 3 : 2);
        return prio(a.bits) - prio(b.bits) || b.bits - a.bits || b.count - a.count;
      });
    } else {
      combos.sort((a, b) => b.count - a.count || b.bits - a.bits);
    }

    const topCombos = [];
    const seen = new Set();
    for (const c of combos) {
      if (topCombos.length < 22) { topCombos.push(c); seen.add(c.mask); }
    }
    for (const c of combos) {
      if ((c.bits === 6 || c.bits === 1) && !seen.has(c.mask)) { topCombos.push(c); seen.add(c.mask); }
    }

    const leftBarW = 125, labelW = 118, matrixStartX = leftBarW + labelW + 18, colW = 34;
    const topPad = 28, barAreaH = 195, gapBetween = 18, rowH = 30;
    const matrixH = DATA.sources.length * rowH;
    const svgW = Math.max(960, matrixStartX + topCombos.length * colW + 24);
    const svgH = topPad + barAreaH + gapBetween + matrixH + 26;
    const maxCombo = Math.max(...topCombos.map((c) => c.count), 1);
    const maxSrc = Math.max(...srcTotals, 1);

    const parts = [`<svg viewBox="0 0 ${svgW} ${svgH}" xmlns="http://www.w3.org/2000/svg">`];
    for (let t = 0; t <= 4; t++) {
      const val = Math.round((maxCombo * t) / 4);
      const y = topPad + barAreaH - (barAreaH * t) / 4;
      parts.push(`<line x1="${matrixStartX - 6}" y1="${y}" x2="${svgW - 14}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="${t === 0 ? "" : "3,3"}" />`);
      parts.push(`<text x="${matrixStartX - 12}" y="${y + 4}" text-anchor="end" font-size="10.5" fill="#64748b" font-family="Inter,sans-serif">${val}</text>`);
    }
    parts.push(`<text x="${matrixStartX - 12}" y="14" text-anchor="end" font-size="11" font-weight="600" fill="#475569">交集蛋白數</text>`);

    const matrixTopY = topPad + barAreaH + gapBetween;
    parts.push(`<text x="${leftBarW}" y="${matrixTopY - 6}" text-anchor="end" font-size="11" font-weight="600" fill="#475569">各組織檢出總數</text>`);

    DATA.sources.forEach((src, i) => {
      const cy = matrixTopY + i * rowH + rowH / 2;
      const color = DATA.source_profiles[src].color;
      if (i % 2 === 0) parts.push(`<rect x="${matrixStartX - 4}" y="${matrixTopY + i * rowH}" width="${topCombos.length * colW + 8}" height="${rowH}" rx="4" fill="#f8fafc" />`);
      const bw = Math.max(4, (srcTotals[i] / maxSrc) * (leftBarW - 44));
      parts.push(`<rect x="${leftBarW - bw}" y="${cy - 8}" width="${bw}" height="16" rx="4" fill="${color}" opacity="0.86" />`);
      parts.push(`<text x="${leftBarW - bw - 6}" y="${cy + 4}" text-anchor="end" font-size="11" font-weight="600" fill="#334155" font-family="Inter,sans-serif">${srcTotals[i].toLocaleString()}</text>`);
      parts.push(`<circle cx="${leftBarW + 14}" cy="${cy}" r="4.5" fill="${color}" />`);
      parts.push(`<text x="${leftBarW + 25}" y="${cy + 4}" font-size="12" font-weight="600" fill="#0f172a">${esc(DATA.source_profiles[src].short_zh)}</text>`);
    });

    topCombos.forEach((c, idx) => {
      const x = matrixStartX + idx * colW;
      const cx = x + colW / 2;
      const bh = Math.max(3, (c.count / maxCombo) * barAreaH);
      const by = topPad + barAreaH - bh;
      const fill = tierColor(c.bits);
      const isSelected = state.selectedPreset === "mask" && state.selectedMask === c.mask;

      parts.push(`<g class="upset-col-hit ${isSelected ? "selected" : ""}" data-mask="${c.mask}" data-count="${c.count}" data-bits="${c.bits}">`);
      parts.push(`<rect class="col-bg" x="${x + 1}" y="${topPad - 4}" width="${colW - 2}" height="${barAreaH + gapBetween + matrixH + 8}" rx="6" fill="transparent" />`);
      parts.push(`<rect x="${cx - 10}" y="${by}" width="20" height="${bh}" rx="4" fill="${fill}" opacity="${isSelected ? "1" : "0.88"}" />`);
      parts.push(`<text x="${cx}" y="${by - 5}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${fill}" font-family="Inter,sans-serif">${c.count}</text>`);

      const activeIndices = [];
      for (let r = 0; r < DATA.sources.length; r++) if (c.mask & (1 << r)) activeIndices.push(r);
      if (activeIndices.length > 1) {
        const y1 = matrixTopY + activeIndices[0] * rowH + rowH / 2;
        const y2 = matrixTopY + activeIndices[activeIndices.length - 1] * rowH + rowH / 2;
        parts.push(`<line x1="${cx}" y1="${y1}" x2="${cx}" y2="${y2}" stroke="${fill}" stroke-width="2.6" />`);
      }
      for (let r = 0; r < DATA.sources.length; r++) {
        const cy = matrixTopY + r * rowH + rowH / 2;
        const on = (c.mask & (1 << r)) !== 0;
        parts.push(`<circle cx="${cx}" cy="${cy}" r="${on ? 6 : 4.2}" fill="${on ? fill : "#e2e8f0"}" />`);
      }
      parts.push(`</g>`);
    });

    parts.push(`</svg>`);
    const container = document.getElementById("upset-chart");
    container.innerHTML = parts.join("");

    const tooltip = document.getElementById("upset-tooltip");
    container.querySelectorAll(".upset-col-hit").forEach((el) => {
      el.addEventListener("mouseenter", () => {
        const mask = Number(el.dataset.mask), count = Number(el.dataset.count), bits = Number(el.dataset.bits);
        const names = maskToSources(mask).map((s) => DATA.source_profiles[s].short_zh).join(" ∩ ");
        const tag = bits === 6 ? "全來源通用核心 (6/6)" : bits === 1 ? "單一組織獨有" : `跨 ${bits} 個組織共有`;
        tooltip.innerHTML = `<strong>${esc(tag)}</strong><br/>${esc(names)}<br/>檢出標的數：<strong>${count.toLocaleString()}</strong>（點擊下方檢視明細）`;
        tooltip.classList.remove("hidden");
      });
      el.addEventListener("mousemove", (e) => {
        tooltip.style.left = `${Math.min(window.innerWidth - 330, e.clientX + 14)}px`;
        tooltip.style.top = `${Math.max(12, e.clientY - 12)}px`;
      });
      el.addEventListener("mouseleave", () => tooltip.classList.add("hidden"));
      el.addEventListener("click", () => {
        state.selectedPreset = "mask";
        state.selectedMask = Number(el.dataset.mask);
        state.pairFilter = null;
        state.explorerPage = 1;
        syncPresetButtons();
        renderUpSet();
        renderExplorer();
      });
    });
  }

  function syncPresetButtons() {
    document.querySelectorAll("#upset-presets .chip-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.preset === state.selectedPreset);
    });
  }

  // -------------------------------------------------------------------------
  // 3. Intersection Target Explorer Table
  // -------------------------------------------------------------------------
  function getFilteredExplorerGenes() {
    const genes = getScopedGenes();
    let list = genes.filter((g) => {
      if (state.selectedPreset === "pan6") return bitCount(g.activeMask) === 6;
      if (state.selectedPreset === "core5") return bitCount(g.activeMask) === 5;
      if (state.selectedPreset === "unique_all") return bitCount(g.activeMask) === 1;
      if (state.selectedPreset === "pair" && state.pairFilter) {
        const [i, j] = state.pairFilter;
        return (g.activeMask & (1 << i)) !== 0 && (g.activeMask & (1 << j)) !== 0;
      }
      return g.activeMask === state.selectedMask;
    });
    if (state.explorerComp !== "ALL") list = list.filter((g) => g.cp === state.explorerComp);
    const q = state.explorerQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((g) => {
        const cohortsStr = g.c.map((i) => DATA.cohort_ids[i]).join(" ").toLowerCase();
        const exoStr = g.xo === 1 ? "exosome (exosome)" : "";
        return g.g.toLowerCase().includes(q) || g.n.toLowerCase().includes(q) || g.u.toLowerCase().includes(q) || cohortsStr.includes(q) || exoStr.includes(q);
      });
    }
    list.sort((a, b) => b.np - a.np || (b.em + b.vm) - (a.em + a.vm) || a.g.localeCompare(b.g));
    return list;
  }

  function renderExplorer() {
    const list = getFilteredExplorerGenes();
    const pageSize = 20;
    const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
    if (state.explorerPage > totalPages) state.explorerPage = 1;
    const slice = list.slice((state.explorerPage - 1) * pageSize, state.explorerPage * pageSize);

    let title = "";
    if (state.selectedPreset === "pan6") title = `6/6 全組織通用核心（${SCOPE_NAMES[state.scope]}）`;
    else if (state.selectedPreset === "core5") title = `5/6 高度保守核心（${SCOPE_NAMES[state.scope]}）`;
    else if (state.selectedPreset === "unique_all") title = `所有單一組織來源獨有標的（${SCOPE_NAMES[state.scope]}）`;
    else if (state.selectedPreset === "pair" && state.pairFilter) {
      const [i, j] = state.pairFilter;
      title = `${DATA.source_profiles[DATA.sources[i]].short_zh} ∩ ${DATA.source_profiles[DATA.sources[j]].short_zh} 共同標的（${SCOPE_NAMES[state.scope]}）`;
    } else {
      const names = maskToSources(state.selectedMask).map((s) => DATA.source_profiles[s].short_zh).join(" ∩ ");
      title = `選定交集組合：${names}（${SCOPE_NAMES[state.scope]}）`;
    }
    document.getElementById("explorer-title").textContent = title;
    document.getElementById("explorer-subtitle").textContent = `篩選後共 ${list.length.toLocaleString()} 個標的（僅於 Exosome 偵測之非典型分泌蛋白標註 (exosome)）`;

    const tbody = document.getElementById("explorer-tbody");
    tbody.innerHTML = !slice.length
      ? `<tr><td colspan="8" style="text-align:center;color:#64748b;padding:24px;">目前篩選條件無符合標的</td></tr>`
      : slice
          .map((g) => {
            const ci = COMP_LABELS[g.cp] || { zh: g.cp, cls: "badge-intra" };
            const srcs = maskToSources(g.activeMask)
              .map((s) => `<span class="badge" style="background:${DATA.source_profiles[s].color}18;color:${DATA.source_profiles[s].color}">${s}</span>`)
              .join("");
            const cBadges = g.c.map((idx) => `<span class="badge badge-cohort">${esc(DATA.cohort_ids[idx])}</span>`).join("");
            const upLink = g.u ? `<a class="mono" href="https://www.uniprot.org/uniprotkb/${esc(g.u)}" target="_blank" rel="noopener">${esc(g.u)}</a>` : "-";
            const exoTagHtml = g.xo === 1 ? `<span class="exo-suffix">(exosome)</span>` : "";
            const protLabel = g.n ? `${esc(g.n)}${g.xo === 1 ? ' <span class="exo-suffix">(exosome)</span>' : ""}` : "-";
            return `<tr>
              <td><span class="gene-sym">${esc(g.g)}</span>${exoTagHtml}${g.ecm ? ' <span class="badge badge-soluble">ECM</span>' : ""}</td>
              <td>${upLink}</td>
              <td>${protLabel}</td>
              <td>${srcs}</td>
              <td class="mono">${g.np} / 17</td>
              <td><span class="badge ${ci.cls}">${esc(ci.zh)}</span></td>
              <td class="mono">Exo:${g.em} / VP:${g.vm}</td>
              <td>${cBadges}</td>
            </tr>`;
          })
          .join("");

    document.getElementById("explorer-count-note").textContent = `顯示第 ${(state.explorerPage - 1) * pageSize + (slice.length ? 1 : 0)}–${(state.explorerPage - 1) * pageSize + slice.length} 筆，共 ${list.length.toLocaleString()} 筆`;
    renderPagination("explorer-pagination", state.explorerPage, totalPages, (p) => { state.explorerPage = p; renderExplorer(); });
  }

  // -------------------------------------------------------------------------
  // 4. Platform-Corrected 6x6 Similarity Heatmap & Compartment Breakdown
  // -------------------------------------------------------------------------
  function renderHeatmap() {
    document.getElementById("sim-metric-desc").textContent = SIM_DESCS[state.simMetric] || "";
    const isRaw = state.simMetric === "Raw_Jaccard";
    const rows = isRaw ? DATA.overlap[SCOPE_TO_OVERLAP[state.scope]] || [] : DATA.similarity_v2[state.simMetric] || [];

    const header = `<tr><th></th>${DATA.sources.map((s) => `<th>${s.replace("-MSC", "")}</th>`).join("")}</tr>`;
    const body = rows
      .map((r, i) => {
        const cells = DATA.sources
          .map((s2, j) => {
            const p = r.pairs[s2];
            const val = isRaw ? p.jaccard : p.score;
            const subN = isRaw ? p.overlap : p.n_shared;
            const alpha = i === j ? 0.12 : Math.max(0.1, Math.min(0.92, val));
            const baseRgb = state.simMetric === "Spearman_Rank_Correlation" ? "5, 150, 105" : "15, 76, 129";
            const bg = i === j ? "#f1f5f9" : `rgba(${baseRgb}, ${alpha.toFixed(2)})`;
            const fg = i !== j && alpha > 0.52 ? "#ffffff" : "#0f172a";
            return `<td><div class="hm-cell" data-i="${i}" data-j="${j}" style="background:${bg};color:${fg}" title="${r.source} vs ${s2}: ${val.toFixed(3)} (共同 n=${subN})">
              <div class="hm-jacc">${val.toFixed(2)}</div>
              <div class="hm-ov">n=${subN}</div>
            </div></td>`;
          })
          .join("");
        return `<tr><th class="row-th">${esc(r.source)}</th>${cells}</tr>`;
      })
      .join("");

    const container = document.getElementById("jaccard-heatmap");
    container.innerHTML = `<table class="heatmap-table"><thead>${header}</thead><tbody>${body}</tbody></table>`;
    container.querySelectorAll(".hm-cell").forEach((cell) => {
      cell.addEventListener("click", () => {
        state.selectedPreset = "pair";
        state.pairFilter = [Number(cell.dataset.i), Number(cell.dataset.j)];
        state.explorerPage = 1;
        syncPresetButtons();
        renderExplorer();
        document.getElementById("explorer-title").scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });
  }

  function renderCompartmentBreakdown() {
    const counts = DATA.compartment_counts[state.scope] || {};
    const total = Object.values(counts).reduce((a, b) => a + b, 0) || 1;
    const order = Object.keys(COMP_LABELS).filter((k) => (counts[k] || 0) > 0).sort((a, b) => (counts[b] || 0) - (counts[a] || 0));
    document.getElementById("compartment-chart").innerHTML = order
      .map((k) => {
        const n = counts[k] || 0;
        const pct = ((n / total) * 100).toFixed(1);
        const meta = COMP_LABELS[k];
        return `<div class="comp-row">
          <div class="comp-row-top">
            <span><strong>${esc(meta.zh)}</strong> <span class="mono" style="color:#64748b;font-size:11px">(${k})</span></span>
            <span class="mono"><strong>${n.toLocaleString()}</strong> (${pct}%)</span>
          </div>
          <div class="comp-bar-track"><div class="comp-bar-fill" style="width:${pct}%;background:${meta.color}"></div></div>
        </div>`;
      })
      .join("");
  }

  // -------------------------------------------------------------------------
  // 5. NEW V2: Variance Partitioning & Quantitative Yanai Tau Explorer
  // -------------------------------------------------------------------------
  function renderVariancePartitioning() {
    const rows = DATA.variance_partitioning || [];
    document.getElementById("variance-partition-chart").innerHTML = rows
      .map((vp) => {
        const b = vp.breakdown;
        const segs = [];
        if (b.Tissue_Origin_Unique_pct > 0) segs.push({ lbl: `組織 ${b.Tissue_Origin_Unique_pct}%`, pct: b.Tissue_Origin_Unique_pct, col: "#059669" });
        if ((b.Priming_Unique_pct || 0) > 0) segs.push({ lbl: `刺激 ${b.Priming_Unique_pct}%`, pct: b.Priming_Unique_pct, col: "#e11d48" });
        if ((b.Study_Platform_Unique_pct || 0) > 0) segs.push({ lbl: `平台/研究 ${b.Study_Platform_Unique_pct}%`, pct: b.Study_Platform_Unique_pct, col: "#64748b" });
        if ((b.Shared_Confounded_pct || 0) > 0) segs.push({ lbl: `混雜 ${b.Shared_Confounded_pct}%`, pct: b.Shared_Confounded_pct, col: "#f59e0b" });
        if ((b.Residual_Donor_pct || 0) > 0) segs.push({ lbl: `殘差 ${b.Residual_Donor_pct}%`, pct: b.Residual_Donor_pct, col: "#94a3b8" });

        const pParts = [];
        if (b.p_tissue !== undefined) pParts.push(`p(組織)=${b.p_tissue}`);
        if (b.p_priming !== undefined) pParts.push(`p(刺激)=${b.p_priming}`);
        if (b.p_study !== undefined) pParts.push(`p(研究)=${b.p_study}`);

        return `<div class="vp-row">
          <div class="vp-head">
            <span class="vp-title">${esc(vp.title_zh)}</span>
            <span class="vp-meta">n=${vp.n_samples} 樣本 · ${vp.n_features} 經典分泌基因 · ${pParts.join(" · ")}</span>
          </div>
          <div class="vp-stack">
            ${segs
              .map(
                (s) => `<div class="vp-seg" style="width:${s.pct}%;background:${s.col}" title="${esc(s.lbl)}">${s.pct >= 7 ? esc(s.lbl) : ""}</div>`
              )
              .join("")}
          </div>
          <div class="vp-note">${esc(vp.note)}</div>
        </div>`;
      })
      .join("");
  }

  function getFilteredTauRows() {
    let rows = DATA.tau_profiles || [];
    if (state.tauHideSerum && state.tauConf !== "RED_SERUM") rows = rows.filter((r) => !r.serum_flag);
    if (state.tauTier === "HIGH") rows = rows.filter((r) => r.tau >= 0.65);
    else if (state.tauTier === "LOW") rows = rows.filter((r) => r.tau < 0.25);
    if (state.tauSource !== "ALL") rows = rows.filter((r) => r.dom === state.tauSource);
    if (state.tauConf !== "ALL") rows = rows.filter((r) => r.conf === state.tauConf);
    const q = state.tauQuery.trim().toLowerCase();
    if (q) rows = rows.filter((r) => r.g.toLowerCase().includes(q) || r.n.toLowerCase().includes(q) || r.dom.toLowerCase().includes(q) || (r.conf_reason || "").toLowerCase().includes(q));

    if (state.tauTier === "HIGH") rows = [...rows].sort((a, b) => b.tau - a.tau || (b.dom_r || 0) - (a.dom_r || 0));
    else rows = [...rows].sort((a, b) => a.tau - b.tau || b.mean_r - a.mean_r);
    return rows;
  }

  function renderTauTable() {
    const rows = getFilteredTauRows();
    const nGreen = rows.filter((r) => r.conf === "GREEN_HIGH").length;
    const nYellow = rows.filter((r) => r.conf === "YELLOW_VERIFY").length;
    const pageSize = 15;
    const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
    if (state.tauPage > totalPages) state.tauPage = 1;
    const slice = rows.slice((state.tauPage - 1) * pageSize, state.tauPage * pageSize);

    document.getElementById("tau-subtitle").textContent = `符合條件共 ${rows.length.toLocaleString()} 個定量經典分泌蛋白（🟢 高可信 ${nGreen} · 🟡 待複驗 ${nYellow}；τ < 0.25 為泛來源穩定，τ ≥ 0.65 為組織特異）`;
    const tbody = document.getElementById("tau-tbody");
    tbody.innerHTML = !slice.length
      ? `<tr><td colspan="9" style="text-align:center;color:#64748b;padding:22px;">無符合條件之蛋白</td></tr>`
      : slice
          .map((r) => {
            const col = (DATA.source_profiles[r.dom] || {}).color || "#334155";
            const tCls = r.tau < 0.25 ? "badge-soluble" : r.tau >= 0.65 ? "badge-warn" : "badge-shared";
            const confMeta =
              r.conf === "GREEN_HIGH"
                ? { cls: "badge-conf-green", dot: "#16a34a", lbl: "高可信" }
                : r.conf === "RED_SERUM"
                ? { cls: "badge-conf-red", dot: "#dc2626", lbl: "血清疑慮" }
                : { cls: "badge-conf-yellow", dot: "#d97706", lbl: "待複驗" };
            return `<tr>
              <td><a class="gene-sym" href="https://www.uniprot.org/uniprotkb/${esc(r.u)}" target="_blank" rel="noopener">${esc(r.g)}</a></td>
              <td>${esc(r.n || "-")}</td>
              <td><span class="badge ${tCls} mono">${r.tau.toFixed(3)}</span></td>
              <td class="mono">${r.tau_dda !== null ? r.tau_dda.toFixed(3) : "-"}</td>
              <td><span class="badge" style="background:${col}18;color:${col}">${esc(r.dom)}</span></td>
              <td style="min-width:145px">
                <span class="badge ${confMeta.cls}"><i class="conf-dot" style="background:${confMeta.dot}"></i>${confMeta.lbl}</span>
                <div class="conf-sub">${esc(r.conf_reason || "")}</div>
              </td>
              <td>${renderSpark6(r.ranks)}</td>
              <td class="mono">${r.np} / 17<div class="conf-sub">${r.n_st || 0} 篇研究</div></td>
              <td class="mono" style="color:#be123c;font-weight:600">${r.lic !== null ? `+${r.lic.toFixed(1)}` : "-"}</td>
            </tr>`;
          })
          .join("");

    document.getElementById("tau-count-note").textContent = `第 ${state.tauPage} / ${totalPages} 頁（共 ${rows.length} 筆）`;
    renderPagination("tau-pagination", state.tauPage, totalPages, (p) => { state.tauPage = p; renderTauTable(); });
  }

  // -------------------------------------------------------------------------
  // 6. Tissue-Source Deep Dive Tabs & Modules
  // -------------------------------------------------------------------------
  function renderSourceTabs() {
    const tabs = [
      { id: "PAN_CORE", title: "Pan-MSC 通用核心", sub: "6/6 全組織共同標的", color: "#059669", m1: `<strong>${DATA.pan_core_210.length}</strong> 經典分泌`, m2: `<strong>16</strong> 17/17 佇列全檢出` },
      ...DATA.sources.map((src) => {
        const prof = DATA.source_profiles[src];
        const byS = DATA.summary.by_source_counts[src];
        const enrN = (DATA.signatures[src] || []).filter((x) => x.type.includes("Enriched")).length;
        const cohN = DATA.cohorts.filter((c) => c.tissue_source === src).length;
        return { id: src, title: prof.short_zh, sub: `${cohN} 個納入佇列`, color: prof.color, m1: `<strong>${byS.classical_secreted_ecm}</strong> 經典分泌`, m2: `<strong>${enrN}</strong> 定量富集` };
      }),
    ];
    const wrap = document.getElementById("source-tabs");
    wrap.innerHTML = tabs
      .map(
        (t) => `<button class="source-tab-card ${state.activeSource === t.id ? "active" : ""}" style="--tab-color:${t.color}" data-src="${t.id}">
          <div class="tab-head"><span class="tab-dot" style="background:${t.color}"></span>${esc(t.title)}</div>
          <div class="tab-sub">${esc(t.sub)}</div>
          <div class="tab-metrics"><span>${t.m1}</span> · <span>${t.m2}</span></div>
        </button>`
      )
      .join("");
    wrap.querySelectorAll(".source-tab-card").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeSource = btn.dataset.src;
        state.sourceTableMode = "enriched";
        state.sourceTableQuery = "";
        state.sourceTablePage = 1;
        renderSourceTabs();
        renderSourceDetail();
      });
    });
  }

  function renderPathwayBars(groupKey, color) {
    const rows = (DATA.pathways[groupKey] || {})[state.activePathwayLib] || [];
    if (!rows.length) return `<div style="color:#64748b;font-size:13px;padding:16px 0;">此通路庫目前無 FDR ≤ 0.05 顯著結果，請切換其他資料庫。</div>`;
    const top = rows.slice(0, 10);
    const scores = top.map((r) => Math.min(80, -Math.log10(Math.max(r.adj_p, 1e-80))));
    const maxS = Math.max(...scores, 1);
    return top
      .map((r, idx) => {
        const pct = Math.max(6, (scores[idx] / maxS) * 100);
        const pTxt = r.adj_p < 1e-3 ? r.adj_p.toExponential(1) : r.adj_p.toFixed(4);
        const genePreview = r.genes.slice(0, 10).join(", ") + (r.genes.length > 10 ? ` …(+${r.genes.length - 10})` : "");
        return `<div class="pathway-row">
          <div class="pathway-top"><span>${esc(r.term)}</span><span class="pathway-meta mono">n=${r.count} · adj.p=${pTxt}</span></div>
          <div class="comp-bar-track" style="height:8px"><div class="comp-bar-fill" style="width:${pct.toFixed(1)}%;background:${color}"></div></div>
          <div class="pathway-genes">${esc(genePreview)}</div>
        </div>`;
      })
      .join("");
  }

  function renderSourceDetail() {
    const panel = document.getElementById("source-detail-panel");
    const isPan = state.activeSource === "PAN_CORE";
    const color = isPan ? "#059669" : DATA.source_profiles[state.activeSource].color;
    const pathwayGroupKey = isPan ? "Pan_MSC_Universal_6of6" : `${state.activeSource}_Enriched`;

    let bannerHtml = "";
    let provCohorts = [];
    if (isPan) {
      bannerHtml = `<div class="source-banner" style="border-left-color:${color}">
        <h3>Pan-MSC 全組織通用核心（6/6 組織來源共同檢出）</h3>
        <div class="source-axis" style="color:${color}">跨來源保守旁分泌骨幹 · ECM 重塑、血管新生、凝血／補體與 PI3K-Akt 修復軸</div>
        <p class="source-summary">在所有 6 種人類 MSC 組織來源皆穩定檢出之 <strong>210 個經典分泌／ECM 蛋白</strong>（佔 iPSC-MSC 全經典分泌譜 89.4%）；其中 <strong>16 個於 17/17 原始實驗佇列 100% 檢出</strong>，是跨來源 CMC 品質管制（CQA）與泛來源基準的核心集合。</p>
      </div>`;
    } else {
      const prof = DATA.source_profiles[state.activeSource];
      provCohorts = DATA.cohorts.filter((c) => c.tissue_source === state.activeSource);
      bannerHtml = `<div class="source-banner" style="border-left-color:${color}">
        <h3>${esc(prof.name_zh)}（${esc(state.activeSource)}）</h3>
        <div class="source-axis" style="color:${color}">核心差異軸線：${esc(prof.axis_title)}</div>
        <p class="source-summary">${esc(prof.summary)}</p>
        <ul class="strength-list">${prof.strengths.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>
        <div class="caveat-box"><strong>資料判讀註記：</strong>${esc(prof.caveat)}</div>
      </div>`;
    }

    const provCardsHtml = isPan
      ? `<div class="prov-card" style="margin-bottom:16px;background:#f8fafc"><strong>資料來源覆蓋：全部 ${DATA.cohorts.length} 個標準化佇列</strong> — 完整 DOI、PRIDE 與培養條件請見最下方 <a href="#provenance">「公開資料來源完整清冊」</a>。</div>`
      : `<div style="margin-bottom:8px;font-size:13.2px;font-weight:700;color:#334155;">本來源已納入之公開資料來源（共 ${provCohorts.length} 個佇列，含培養條件）</div>
        <div class="provenance-cards">${provCohorts
          .map((c) => {
            const pBadge = c.is_review_pool ? "badge-pool" : c.platform.includes("DIA") ? "badge-dia" : "badge-dda";
            const studyLbl = c.study.includes(String(c.year)) ? c.study : `${c.study} (${c.year})`;
            return `<div class="prov-card">
              <div class="prov-top"><span class="prov-study">${esc(studyLbl)}</span><span class="badge ${pBadge}">${esc(c.platform)}</span></div>
              <div class="prov-meta">佇列：<code class="mono">${esc(c.cohort_id)}</code> · 樣本：<strong>${esc(c.n_donors_or_reps)}</strong> · 基因：<strong>${c.n_genes_standardized.toLocaleString()}</strong></div>
              <div class="prov-meta">培養：<strong>${esc(c.passage || "NR")}</strong> · SFM <strong>${esc(c.sf_hours || "NR")}</strong> · ${esc(c.oxygen || "21% O2")}</div>
              <div class="prov-meta">出處：<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.doi_or_pxd)} ↗</a></div>
              <div class="prov-qc">QC：${esc(c.qc_rule)}</div>
            </div>`;
          })
          .join("")}</div>`;

    let leftChartTitle = "", leftChartHtml = "";
    if (isPan) {
      leftChartTitle = "跨研究最穩定 Pan-MSC 核心分泌蛋白 Top 16（17/17 原始佇列全檢出）";
      leftChartHtml = DATA.pan_core_210.slice(0, 16)
        .map((p) => `<div class="hbar-row" title="${esc(p.name)}">
          <div class="hbar-label">${esc(p.gene)}</div>
          <div class="hbar-track"><div class="hbar-fill" style="width:${(p.n_primary / 17) * 100}%;background:${color}"></div></div>
          <div class="hbar-val">${p.n_primary}/17</div>
        </div>`)
        .join("");
    } else {
      const top15 = (DATA.signatures[state.activeSource] || []).filter((x) => x.log2fc !== null).slice(0, 15);
      const maxFC = Math.max(...top15.map((x) => x.log2fc), 1);
      leftChartTitle = `${state.activeSource} 頭對頭定量高富集經典分泌蛋白 Top 15（log₂FC vs. 其他來源）`;
      leftChartHtml = top15
        .map((p) => `<div class="hbar-row" title="${esc(p.name)}">
          <div class="hbar-label">${esc(p.gene)}</div>
          <div class="hbar-track"><div class="hbar-fill" style="width:${Math.max(8, (p.log2fc / maxFC) * 100).toFixed(1)}%;background:${color}"></div></div>
          <div class="hbar-val">+${p.log2fc.toFixed(2)}</div>
        </div>`)
        .join("");
    }

    let dentalExtraHtml = "";
    if (state.activeSource === "Dental-MSC") {
      const dUp = DATA.dpsc_vs_shed.dpsc_up.slice(0, 10), sUp = DATA.dpsc_vs_shed.shed_up.slice(0, 10);
      const maxD = Math.max(...dUp.map((x) => Math.abs(x.log2fc)), 1), maxS = Math.max(...sUp.map((x) => Math.abs(x.log2fc)), 1);
      dentalExtraHtml = `<div class="diverge-grid">
        <div class="subpanel"><div class="subpanel-head"><h4>恆牙 DPSC 顯著高於 乳牙 SHED（PXD083904, log₂FC）</h4></div>
          ${dUp.map((p) => `<div class="hbar-row" title="${esc(p.name)}"><div class="hbar-label">${esc(p.gene)}</div><div class="hbar-track"><div class="hbar-fill" style="width:${((p.log2fc / maxD) * 100).toFixed(1)}%;background:#0891b2"></div></div><div class="hbar-val">+${p.log2fc.toFixed(2)}</div></div>`).join("")}
        </div>
        <div class="subpanel"><div class="subpanel-head"><h4>乳牙 SHED 顯著高於 恆牙 DPSC（PXD083904, log₂FC）</h4></div>
          ${sUp.map((p) => `<div class="hbar-row" title="${esc(p.name)}"><div class="hbar-label">${esc(p.gene)}</div><div class="hbar-track"><div class="hbar-fill" style="width:${((Math.abs(p.log2fc) / maxS) * 100).toFixed(1)}%;background:#0284c7"></div></div><div class="hbar-val">+${Math.abs(p.log2fc).toFixed(2)}</div></div>`).join("")}
        </div>
      </div>`;
    }

    const libs = [
      { id: "MSigDB_Hallmark_2020", label: "Hallmark" },
      { id: "KEGG_2021_Human", label: "KEGG" },
      { id: "GO_Biological_Process_2023", label: "GO:BP" },
      { id: "Reactome_gProfiler", label: "Reactome" },
    ];

    panel.innerHTML = `${bannerHtml}${provCardsHtml}
      <div class="detail-charts-grid">
        <div class="subpanel"><div class="subpanel-head"><h4>${esc(leftChartTitle)}</h4></div>${leftChartHtml}</div>
        <div class="subpanel">
          <div class="subpanel-head">
            <h4>顯著富集生物學通路（FDR ≤ 0.05）</h4>
            <div class="segmented" id="pathway-lib-switcher">${libs.map((l) => `<button class="seg-btn ${state.activePathwayLib === l.id ? "active" : ""}" data-lib="${l.id}">${l.label}</button>`).join("")}</div>
          </div>
          <div id="pathway-bars-wrap">${renderPathwayBars(pathwayGroupKey, color)}</div>
        </div>
      </div>
      ${dentalExtraHtml}
      <div class="explorer-panel">
        <div class="explorer-header">
          <div><h3 id="source-table-title"></h3><p class="explorer-sub" id="source-table-sub"></p></div>
          <div class="explorer-tools">
            ${isPan ? "" : `<div class="segmented" id="source-mode-switcher">
              <button class="seg-btn ${state.sourceTableMode === "enriched" ? "active" : ""}" data-mode="enriched">定量高富集 (log₂FC≥1.5)</button>
              <button class="seg-btn ${state.sourceTableMode === "unique" ? "active" : ""}" data-mode="unique">僅此來源獨有</button>
              <button class="seg-btn ${state.sourceTableMode === "all_secreted" ? "active" : ""}" data-mode="all_secreted">全部經典分泌</button>
            </div>`}
            <input type="text" id="source-table-search" class="input-search" value="${esc(state.sourceTableQuery)}" placeholder="搜尋此來源基因或蛋白..." />
            <button id="source-table-export" class="btn-outline">匯出 CSV</button>
          </div>
        </div>
        <div class="table-wrap"><table class="data-table"><thead><tr>
          <th>基因符號</th><th>UniProt</th><th>蛋白質名稱</th><th>${isPan ? "原始佇列支持" : "最大頭對頭 log₂FC"}</th><th>跨來源數</th><th>可溶性 / EV 分類</th><th>檢出資料來源佇列（溯源）</th>
        </tr></thead><tbody id="source-table-tbody"></tbody></table></div>
        <div class="table-footer"><span id="source-table-count"></span><div class="pagination" id="source-table-pagination"></div></div>
      </div>`;

    panel.querySelectorAll("#pathway-lib-switcher .seg-btn").forEach((b) => {
      b.addEventListener("click", () => {
        state.activePathwayLib = b.dataset.lib;
        panel.querySelectorAll("#pathway-lib-switcher .seg-btn").forEach((x) => x.classList.toggle("active", x === b));
        document.getElementById("pathway-bars-wrap").innerHTML = renderPathwayBars(pathwayGroupKey, color);
      });
    });
    panel.querySelectorAll("#source-mode-switcher .seg-btn").forEach((b) => {
      b.addEventListener("click", () => {
        state.sourceTableMode = b.dataset.mode;
        state.sourceTablePage = 1;
        panel.querySelectorAll("#source-mode-switcher .seg-btn").forEach((x) => x.classList.toggle("active", x === b));
        renderSourceTable();
      });
    });
    const sEl = document.getElementById("source-table-search");
    if (sEl) sEl.addEventListener("input", (e) => { state.sourceTableQuery = e.target.value; state.sourceTablePage = 1; renderSourceTable(); });
    const eBtn = document.getElementById("source-table-export");
    if (eBtn) eBtn.addEventListener("click", () => {
      const rows = getSourceTableRows();
      downloadCSV(`MSC_${state.activeSource}_${state.sourceTableMode}.csv`,
        ["Gene_Symbol", "UniProt", "Protein_Name", "Metric", "Sources_Detected", "Compartment", "Detected_Cohorts"],
        rows.map((r) => [r.gene, r.uniprot, r.name, r.metric, r.n_sources, r.compartment, r.cohorts.join(";")]));
    });
    renderSourceTable();
  }

  function getSourceTableRows() {
    let rows = [];
    if (state.activeSource === "PAN_CORE") {
      rows = DATA.pan_core_210.map((p) => ({ gene: p.gene, uniprot: p.uniprot, name: p.name, metric: `${p.n_primary} / 17`, n_sources: 6, compartment: p.compartment, ecm: p.ecm, cohorts: p.cohorts }));
    } else if (state.sourceTableMode === "all_secreted") {
      const sIdx = DATA.sources.indexOf(state.activeSource);
      rows = DATA.genes.filter((g) => g.sc === 1 && (g.m & (1 << sIdx)) !== 0).map((g) => ({ gene: g.g, uniprot: g.u, name: g.n, metric: `${g.np} / 17 佇列`, n_sources: g.ns, compartment: g.cp, ecm: g.ecm === 1, cohorts: g.c.map((i) => DATA.cohort_ids[i]) }));
    } else {
      const sigs = DATA.signatures[state.activeSource] || [];
      const filtered = state.sourceTableMode === "enriched" ? sigs.filter((x) => x.type.includes("Enriched")) : sigs.filter((x) => x.type.includes("Unique"));
      rows = filtered.map((p) => ({ gene: p.gene, uniprot: p.uniprot, name: p.name, metric: p.log2fc !== null ? `+${p.log2fc.toFixed(2)}` : "僅此來源檢出", n_sources: p.n_sources, compartment: p.compartment, ecm: p.ecm, cohorts: p.cohorts }));
    }
    const q = state.sourceTableQuery.trim().toLowerCase();
    if (q) rows = rows.filter((r) => r.gene.toLowerCase().includes(q) || r.name.toLowerCase().includes(q) || r.uniprot.toLowerCase().includes(q) || r.cohorts.join(" ").toLowerCase().includes(q));
    return rows;
  }

  function renderSourceTable() {
    const rows = getSourceTableRows();
    const pageSize = 15, totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
    if (state.sourceTablePage > totalPages) state.sourceTablePage = 1;
    const slice = rows.slice((state.sourceTablePage - 1) * pageSize, state.sourceTablePage * pageSize);
    const modeLabels = { enriched: "頭對頭定量高富集經典分泌蛋白", unique: "僅此組織來源獨有之經典分泌蛋白", all_secreted: "此組織全部檢出經典分泌 / ECM 蛋白" };
    document.getElementById("source-table-title").textContent = state.activeSource === "PAN_CORE" ? "Pan-MSC 6/6 全組織通用經典分泌蛋白清單" : `${state.activeSource} — ${modeLabels[state.sourceTableMode]}`;
    document.getElementById("source-table-sub").textContent = `共 ${rows.length.toLocaleString()} 個蛋白標的`;

    const tbody = document.getElementById("source-table-tbody");
    tbody.innerHTML = !slice.length
      ? `<tr><td colspan="7" style="text-align:center;color:#64748b;padding:22px;">無符合條件之蛋白標的</td></tr>`
      : slice.map((r) => {
          const ci = COMP_LABELS[r.compartment] || { zh: r.compartment, cls: "badge-intra" };
          const upLink = r.uniprot ? `<a class="mono" href="https://www.uniprot.org/uniprotkb/${esc(r.uniprot)}" target="_blank" rel="noopener">${esc(r.uniprot)}</a>` : "-";
          return `<tr>
            <td><span class="gene-sym">${esc(r.gene)}</span>${r.ecm ? ' <span class="badge badge-soluble">ECM</span>' : ""}</td>
            <td>${upLink}</td>
            <td>${esc(r.name || "-")}</td>
            <td class="mono" style="font-weight:700;color:#0f4c81">${esc(r.metric)}</td>
            <td class="mono">${r.n_sources} / 6</td>
            <td><span class="badge ${ci.cls}">${esc(ci.zh)}</span></td>
            <td>${r.cohorts.map((cid) => `<span class="badge badge-cohort">${esc(cid)}</span>`).join("")}</td>
          </tr>`;
        }).join("");
    document.getElementById("source-table-count").textContent = `第 ${state.sourceTablePage} / ${totalPages} 頁（共 ${rows.length} 筆）`;
    renderPagination("source-table-pagination", state.sourceTablePage, totalPages, (p) => { state.sourceTablePage = p; renderSourceTable(); });
  }

  // -------------------------------------------------------------------------
  // 7. STEP 2 (v2.1): 4-Axis Neuroinflammation / OL / Autophagy / Neuroprotection
  // -------------------------------------------------------------------------
  const AUTO_MOA_ZH = {
    Activate_to_Promote_Autophagy: "活化啟動促自噬",
    Inhibit_Brake_to_Promote_Autophagy: "抑制煞車促自噬",
    Lysosomal_Autophagy_Flux: "溶酶體通量增強",
    Core_Autophagy_Machinery: "核心自噬元件",
  };

  function renderNeuroSummary() {
    const all = DATA.neuro_ol_targets || [];
    const multi3 = all.filter((x) => x.n_axes >= 3).length;
    const ol = all.filter((x) => x.ol).length;
    const ni = all.filter((x) => x.ni).length;
    const auto = all.filter((x) => x.auto).length;
    const np = all.filter((x) => x.np).length;
    const ph4 = all.filter((x) => x.tier === "Tier1_Approved_Drug").length;

    document.getElementById("neuro-summary-strip").innerHTML = [
      { v: `${all.length} 標的 (${ph4} Ph4)`, l: "STRING (≥0.7) × Open Targets 四軸篩選總覽" },
      { v: `${multi3} 個全方位多軸`, l: "同時涵蓋 ≥3 條軸線之高協同核心標的" },
      { v: `自噬 ${auto} · 保護 ${np}`, l: "促進自噬反應 (Autophagy) 與神經保護標的數" },
      { v: `OL ${ol} · 發炎 ${ni}`, l: "OL 成熟/髓鞘修復與神經發炎/小膠質標的數" },
    ].map((c) => `<div class="ns-card"><div class="ns-val">${esc(c.v)}</div><div class="ns-lbl">${esc(c.l)}</div></div>`).join("");
  }

  function getFilteredNeuroTargets() {
    let rows = DATA.neuro_ol_targets || [];
    if (state.neuroAxis === "MULTI3") rows = rows.filter((r) => r.n_axes >= 3);
    else if (state.neuroAxis === "OL") rows = rows.filter((r) => r.ol);
    else if (state.neuroAxis === "Neuro") rows = rows.filter((r) => r.ni);
    else if (state.neuroAxis === "Auto") rows = rows.filter((r) => r.auto);
    else if (state.neuroAxis === "NP") rows = rows.filter((r) => r.np);

    if (state.neuroAutoMoa !== "ALL") rows = rows.filter((r) => r.auto_moa === state.neuroAutoMoa);
    if (state.neuroTier !== "ALL") rows = rows.filter((r) => r.tier === state.neuroTier);
    if (state.neuroSrc === "LICENSING") rows = rows.filter((r) => Boolean(r.lic_ligs));
    else if (state.neuroSrc !== "ALL") {
      const idxMap = { AD: 0, BM: 1, UC: 2, PL: 3, Dental: 4, iPSC: 5 };
      const si = idxMap[state.neuroSrc];
      if (si !== undefined) rows = rows.filter((r) => (r.src_ranks[si] || 0) >= 0.65);
    }

    const q = state.neuroQuery.trim().toLowerCase();
    if (q) {
      rows = rows.filter((r) =>
        r.sym.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.ligands.toLowerCase().includes(q) ||
        r.drugs.toLowerCase().includes(q) ||
        r.cns_dis.toLowerCase().includes(q)
      );
    }
    return rows;
  }

  function renderNeuroTable() {
    const rows = getFilteredNeuroTargets();
    const pageSize = 15, totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
    if (state.neuroPage > totalPages) state.neuroPage = 1;
    const slice = rows.slice((state.neuroPage - 1) * pageSize, state.neuroPage * pageSize);

    const tbody = document.getElementById("neuro-tbody");
    tbody.innerHTML = !slice.length
      ? `<tr><td colspan="8" style="text-align:center;color:#64748b;padding:22px;">無符合條件之可成藥標的</td></tr>`
      : slice
          .map((r) => {
            const axisBadges = [];
            if (r.ol) axisBadges.push(`<span class="badge badge-ol">OL 成熟</span>`);
            if (r.ni) axisBadges.push(`<span class="badge badge-ni">神經發炎</span>`);
            if (r.auto) axisBadges.push(`<span class="badge badge-auto">促進自噬</span>`);
            if (r.np) axisBadges.push(`<span class="badge badge-np">神經保護</span>`);
            const autoMoaHtml = r.auto_moa && AUTO_MOA_ZH[r.auto_moa]
              ? `<div style="margin-top:3px"><span class="badge badge-auto-moa">${AUTO_MOA_ZH[r.auto_moa]}</span></div>` : "";
            const trCls = r.tier === "Tier1_Approved_Drug" ? "badge-tier1" : r.tier === "Tier2_Clinical_Ph1to3" ? "badge-tier2" : "badge-tier3";
            const trLbl = r.tier === "Tier1_Approved_Drug" ? "Tier 1 · Ph4 核准" : r.tier === "Tier2_Clinical_Ph1to3" ? "Tier 2 · 臨床期" : "Tier 3 · 臨床前可成藥";
            const otUrl = `https://platform.opentargets.org/target/${encodeURIComponent(r.ensg)}`;
            const drugShort = r.drugs ? r.drugs.split("; ").slice(0, 3).join("; ") : "尚無臨床藥物紀錄";
            const licHtml = r.lic_ligs ? `<div style="margin-top:3px"><span class="badge badge-ni">預激活：${esc(r.lic_ligs)}</span></div>` : "";
            const cnsHtml = r.cns_dis ? `<div style="font-size:11px;color:#475569;margin-top:2px">${esc(r.cns_dis.split("; ").slice(0, 2).join("; "))}</div>` : "";
            const safeHtml = r.safety_n > 0 ? `<span class="badge badge-warn" title="${esc(r.safety)}">安全事件 ${r.safety_n}</span>` : `<span class="badge badge-soluble">無已知警示</span>`;
            const roleLbl = r.role === "Direct_MSC_Exosome_Cargo" ? "MSC Exosome 載體" : r.role === "Direct_MSC_Secreted_or_Shed" ? "直接分泌/脫落" : "宿主受體/效應";
            const exoSym = r.role === "Direct_MSC_Exosome_Cargo" ? `<span class="exo-suffix">(exosome)</span>` : "";

            return `<tr>
              <td>
                <a class="gene-sym" href="${otUrl}" target="_blank" rel="noopener">${esc(r.sym)} ↗</a>${exoSym}
                <div style="font-size:11px;color:#475569;max-width:160px">${esc(r.name)}</div>
                <span class="badge badge-cohort">${roleLbl}</span>
              </td>
              <td style="max-width:165px">${axisBadges.join("")}${autoMoaHtml}</td>
              <td class="mono" style="font-weight:700;color:#0f4c81;font-size:13px">${r.score.toFixed(1)}<div style="font-size:10.5px;color:#64748b">${r.n_axes}/4 軸</div></td>
              <td><span class="badge ${trCls}">${trLbl}</span><div style="font-size:11px;color:#64748b;margin-top:3px">${esc(r.mod)}</div></td>
              <td style="max-width:195px">
                <div class="mono" style="font-weight:600">${r.phase > 0 ? `Max Ph${r.phase} (${r.n_drugs} 藥)` : "Preclinical"}</div>
                <div style="font-size:11px;color:#475569;margin-top:2px">${esc(drugShort)}</div>
              </td>
              <td style="max-width:175px">
                <span class="mono" style="font-weight:700">OT CNS: ${r.cns_score.toFixed(2)}</span> ${safeHtml}
                ${cnsHtml}
              </td>
              <td style="max-width:190px">
                <div class="mono" style="font-size:11px">${esc(r.ligands)}</div>
                ${licHtml}
              </td>
              <td>${renderSpark6(r.src_ranks)}</td>
            </tr>`;
          })
          .join("");

    document.getElementById("neuro-count-note").textContent = `第 ${state.neuroPage} / ${totalPages} 頁（共 ${rows.length} 個標的）`;
    renderPagination("neuro-pagination", state.neuroPage, totalPages, (p) => { state.neuroPage = p; renderNeuroTable(); });
  }

  // -------------------------------------------------------------------------
  // 8. NEW: 10-Factor Minimal Anchor Validation Panel
  // -------------------------------------------------------------------------
  function renderAnchorPanel() {
    const tierColors = {
      "1_PanMSC_CQA_Anchor": "#059669",
      "2_Tissue_Origin_Anchor": "#2563eb",
      "3_Licensing_MoA_Potency": "#e11d48",
    };
    document.getElementById("anchor-panel-grid").innerHTML = (DATA.anchor_panel || [])
      .map((a) => {
        const col = tierColors[a.tier] || "#0f4c81";
        const ranks = [
          parseFloat(a.AD_rank) || 0, parseFloat(a.BM_rank) || 0, parseFloat(a.UC_rank) || 0,
          parseFloat(a.PL_rank) || 0, parseFloat(a.Dental_rank) || 0, parseFloat(a.iPSC_rank) || 0,
        ];
        return `<div class="anchor-card" style="border-top-color:${col}">
          <div class="anchor-top">
            <span><a class="gene-sym" style="font-size:15px" href="https://www.uniprot.org/uniprotkb/${esc(a.uniprot_id)}" target="_blank" rel="noopener">${esc(a.gene)}</a></span>
            <span class="badge" style="background:${col}18;color:${col}">${esc(a.tier_zh)}</span>
          </div>
          <div style="font-size:11.8px;color:#475569">${esc(a.protein_name)}</div>
          <div class="anchor-rationale">${esc(a.rationale)}</div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <div>
              <span class="badge badge-cohort">建議方法：${esc(a.assay)}</span>
              ${a.tau_all ? `<span class="badge badge-shared">τ=${Number(a.tau_all).toFixed(2)}</span>` : ""}
              ${a.lfc_licensed ? `<span class="badge badge-ni">預激活 +${Number(a.lfc_licensed).toFixed(1)}</span>` : ""}
            </div>
            ${renderSpark6(ranks)}
          </div>
        </div>`;
      })
      .join("");
  }

  // -------------------------------------------------------------------------
  // 9. Inflammatory Licensing & Enriched Provenance Registry
  // -------------------------------------------------------------------------
  function renderLicensing() {
    const list = DATA.licensed_proteins || [];
    const maxFC = Math.max(...list.map((x) => x.log2fc), 1);
    document.getElementById("licensing-chart").innerHTML = list
      .map((p) => {
        const ci = COMP_LABELS[p.compartment] || { zh: p.compartment, cls: "badge-intra" };
        const pct = Math.max(8, (p.log2fc / maxFC) * 100);
        const exoHtml = p.is_exosome_only ? `<span class="exo-suffix">(exosome)</span>` : "";
        const nameHtml = p.name ? `${esc(p.name)}${p.is_exosome_only ? ' <span class="exo-suffix">(exosome)</span>' : ""}` : "-";
        return `<div class="lic-card">
          <div class="lic-top">
            <span><span class="gene-sym">${esc(p.gene)}</span>${exoHtml}</span>
            <span class="lic-fc">+${p.log2fc.toFixed(1)} log₂FC</span>
          </div>
          <div class="lic-name">${nameHtml}</div>
          <div class="comp-bar-track" style="height:6px;margin-bottom:7px"><div class="comp-bar-fill" style="width:${pct.toFixed(1)}%;background:#e11d48"></div></div>
          <span class="badge ${ci.cls}">${esc(ci.zh)}</span>
          <span class="badge badge-cohort">跨 ${p.n_sources}/6 來源</span>
        </div>`;
      })
      .join("");
  }

  function renderRegistry() {
    document.getElementById("registry-tbody").innerHTML = DATA.cohorts
      .map((c) => {
        const pBadge = c.is_review_pool ? "badge-pool" : c.platform.includes("DIA") ? "badge-dia" : "badge-dda";
        const sColor = (DATA.source_profiles[c.tissue_source] || {}).color || "#334155";
        const studyLbl = c.study.includes(String(c.year)) ? c.study : `${c.study} (${c.year})`;
        return `<tr>
          <td class="mono" style="font-weight:600">${esc(c.cohort_id)}</td>
          <td><strong>${esc(studyLbl)}</strong></td>
          <td><a class="mono" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.doi_or_pxd)} ↗</a></td>
          <td><span class="badge" style="background:${sColor}18;color:${sColor}">${esc(c.tissue_source)}</span></td>
          <td><span class="badge ${pBadge}">${esc(c.platform)}</span></td>
          <td>${esc(c.n_donors_or_reps)}</td>
          <td class="mono">${esc(c.passage || "NR")}</td>
          <td class="mono">${esc(c.sf_hours || "NR")}</td>
          <td style="font-size:11.6px;color:#475569;max-width:220px">${esc(c.basal_medium || "")}<br/>${esc(c.concentration_method || "")} · ${esc(c.oxygen || "")} (${esc(c.culture_format || "2D")})</td>
          <td style="font-size:11.6px;color:#475569">${esc(c.priming_detail || c.condition)}</td>
          <td class="mono" style="font-weight:700">${c.n_genes_standardized.toLocaleString()}</td>
        </tr>`;
      })
      .join("");
  }

  // -------------------------------------------------------------------------
  // Event Binding & Boot
  // -------------------------------------------------------------------------
  function bindGlobalEvents() {
    document.querySelectorAll("#scope-switcher .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.scope = btn.dataset.scope;
        state.explorerPage = 1;
        document.querySelectorAll("#scope-switcher .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
        renderUpSet();
        renderExplorer();
        if (state.simMetric === "Raw_Jaccard") renderHeatmap();
        renderCompartmentBreakdown();
      });
    });

    document.querySelectorAll("#sort-switcher .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.sort = btn.dataset.sort;
        document.querySelectorAll("#sort-switcher .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
        renderUpSet();
      });
    });

    document.querySelectorAll("#sim-metric-switcher .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.simMetric = btn.dataset.sim;
        document.querySelectorAll("#sim-metric-switcher .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
        renderHeatmap();
      });
    });

    document.querySelectorAll("#upset-presets .chip-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedPreset = btn.dataset.preset;
        state.pairFilter = null;
        state.explorerPage = 1;
        syncPresetButtons();
        renderUpSet();
        renderExplorer();
      });
    });

    document.getElementById("explorer-search").addEventListener("input", (e) => { state.explorerQuery = e.target.value; state.explorerPage = 1; renderExplorer(); });
    document.getElementById("explorer-compartment").addEventListener("change", (e) => { state.explorerComp = e.target.value; state.explorerPage = 1; renderExplorer(); });
    document.getElementById("explorer-export").addEventListener("click", () => {
      const list = getFilteredExplorerGenes();
      downloadCSV(`MSC_Secretome_Intersection_${state.scope}_${state.selectedPreset}.csv`,
        ["Gene_Symbol", "UniProt", "Protein_Name", "Exosome_Only_Cargo", "Sources", "Primary_Cohorts", "Compartment", "ExoCarta_Total", "ExoCarta_MSC", "Vesiclepedia_MSC", "Detected_Cohorts"],
        list.map((g) => [g.xo === 1 ? `${g.g} (exosome)` : g.g, g.u, g.xo === 1 && g.n ? `${g.n} (exosome)` : g.n, g.xo === 1 ? "TRUE" : "FALSE", maskToSources(g.activeMask).join(";"), g.np, g.cp, g.ex ?? 0, g.em, g.vm, g.c.map((i) => DATA.cohort_ids[i]).join(";")]));
    });

    // Tau controls
    document.querySelectorAll("#tau-tier-switcher .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.tauTier = btn.dataset.tier;
        state.tauPage = 1;
        document.querySelectorAll("#tau-tier-switcher .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
        renderTauTable();
      });
    });
    document.getElementById("tau-source-filter").addEventListener("change", (e) => { state.tauSource = e.target.value; state.tauPage = 1; renderTauTable(); });
    document.getElementById("tau-conf-filter").addEventListener("change", (e) => { state.tauConf = e.target.value; state.tauPage = 1; renderTauTable(); });
    document.getElementById("tau-hide-serum").addEventListener("change", (e) => { state.tauHideSerum = e.target.checked; state.tauPage = 1; renderTauTable(); });
    document.getElementById("tau-search").addEventListener("input", (e) => { state.tauQuery = e.target.value; state.tauPage = 1; renderTauTable(); });
    document.getElementById("tau-export").addEventListener("click", () => {
      const rows = getFilteredTauRows();
      downloadCSV("MSC_Secretome_Yanai_Tau_Quantitative_v2.2.csv",
        ["Gene", "UniProt", "Protein_Name", "Tau_All", "Tau_DDA", "Dominant_Source", "Confidence_Tier", "Confidence_Reason", "Independent_Studies", "Single_Study_Caveat", "AD_Rank", "BM_Rank", "UC_Rank", "PL_Rank", "Dental_Rank", "iPSC_Rank", "Primary_Cohorts", "Licensed_log2FC"],
        rows.map((r) => [r.g, r.u, r.n, r.tau, r.tau_dda ?? "", r.dom, r.conf_zh, r.conf_reason, r.n_st ?? 0, r.single_study, ...r.ranks, r.np, r.lic ?? ""]));
    });

    // Neuro/OL target controls
    document.querySelectorAll("#neuro-axis-switcher .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.neuroAxis = btn.dataset.axis;
        state.neuroPage = 1;
        document.querySelectorAll("#neuro-axis-switcher .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
        renderNeuroTable();
      });
    });
    document.getElementById("neuro-auto-moa").addEventListener("change", (e) => { state.neuroAutoMoa = e.target.value; state.neuroPage = 1; renderNeuroTable(); });
    document.getElementById("neuro-tier-filter").addEventListener("change", (e) => { state.neuroTier = e.target.value; state.neuroPage = 1; renderNeuroTable(); });
    document.getElementById("neuro-src-filter").addEventListener("change", (e) => { state.neuroSrc = e.target.value; state.neuroPage = 1; renderNeuroTable(); });
    document.getElementById("neuro-search").addEventListener("input", (e) => { state.neuroQuery = e.target.value; state.neuroPage = 1; renderNeuroTable(); });
    document.getElementById("neuro-export").addEventListener("click", () => {
      const rows = getFilteredNeuroTargets();
      downloadCSV("MSC_4Axis_Neuro_OL_Autophagy_Neuroprotection_Targets.csv",
        ["Target", "Ensembl_ID", "Name", "Role", "N_Axes", "Axes", "Autophagy_MoA", "Priority_Score", "Tractability_Tier", "Modalities", "Max_Phase", "Top_Drugs", "CNS_OT_Score", "Top_CNS_Diseases", "Safety_Events", "Upstream_MSC_Ligands", "Licensing_Induced_Ligands"],
        rows.map((r) => [r.sym, r.ensg, r.name, r.role, r.n_axes, r.axes.join(";"), r.auto_moa, r.score, r.tier, r.mod, r.phase, r.drugs, r.cns_score, r.cns_dis, r.safety_n, r.ligands, r.lic_ligs]));
    });

    document.getElementById("anchor-export").addEventListener("click", () => {
      downloadCSV("MSC_Minimal_12Factor_Anchor_Panel.csv",
        ["Gene", "UniProt", "Protein_Name", "Tier", "Assay", "Tau", "Dominant_Source", "Licensed_log2FC", "Rationale"],
        DATA.anchor_panel.map((a) => [a.gene, a.uniprot_id, a.protein_name, a.tier_zh, a.assay, a.tau_all, a.dominant_source, a.lfc_licensed, a.rationale]));
    });

    document.getElementById("export-registry-csv").addEventListener("click", () => {
      downloadCSV("MSC_Secretome_Dataset_Registry_v2.csv",
        ["Cohort_ID", "Study", "Year", "DOI_or_PXD", "URL", "Tissue_Source", "Platform", "Sample_Size", "Passage", "SF_Hours", "Basal_Medium", "Oxygen", "Format", "Concentration", "Priming", "QC_Rule", "Standardized_Genes"],
        DATA.cohorts.map((c) => [c.cohort_id, c.study, c.year, c.doi_or_pxd, c.url, c.tissue_source, c.platform, c.n_donors_or_reps, c.passage, c.sf_hours, c.basal_medium, c.oxygen, c.culture_format, c.concentration_method, c.priming_detail, c.qc_rule, c.n_genes_standardized]));
    });
  }

  async function boot() {
    try {
      const resp = await fetch("./data/atlas_data.json?v=2.2", { cache: "no-cache" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      DATA = await resp.json();
      renderKPIs();
      renderUpSet();
      renderExplorer();
      renderHeatmap();
      renderCompartmentBreakdown();
      renderVariancePartitioning();
      renderTauTable();
      renderSourceTabs();
      renderSourceDetail();
      renderNeuroSummary();
      renderNeuroTable();
      renderAnchorPanel();
      renderLicensing();
      renderRegistry();
      bindGlobalEvents();
    } catch (err) {
      document.body.innerHTML = `<div style="padding:40px;font-family:sans-serif;color:#b91c1c">載入資料失敗：${esc(err.message)}</div>`;
    }
  }

  boot();
})();
