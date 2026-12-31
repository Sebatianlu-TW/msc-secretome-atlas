/* Multi-Source Human MSC Secretome Cloud Dashboard Engine */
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

  let DATA = null;
  let state = {
    scope: "secreted",
    sort: "tier",
    selectedMask: 63,       // 0b111111 = all 6 sources
    selectedPreset: "pan6", // 'mask' | 'pan6' | 'core5' | 'unique_all' | 'pair'
    pairFilter: null,       // [i, j] when clicking Jaccard heatmap cell
    explorerQuery: "",
    explorerComp: "ALL",
    explorerPage: 1,
    activeSource: "PAN_CORE",
    activePathwayLib: "MSigDB_Hallmark_2020",
    sourceTableMode: "enriched", // 'enriched' | 'unique' | 'all_secreted'
    sourceTableQuery: "",
    sourceTablePage: 1,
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

  const tierColor = (nBits) => {
    if (nBits === 6) return "#059669";
    if (nBits === 5) return "#2563eb";
    if (nBits >= 2) return "#6366f1";
    return "#ea580c";
  };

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

    const kpis = [
      { label: "公開資料來源 / 標準化佇列", value: `7 / ${s.total_cohorts}`, sub: `${s.total_primary_cohorts} 原始佇列 + 2 回顧彙整池` },
      { label: "涵蓋人類 MSC 組織來源", value: "6 大來源", sub: "AD · BM · UC/WJ · PL · Dental · iPSC" },
      { label: "聯集標準化基因總數", value: s.total_unique_genes.toLocaleString(), sub: `其中真實 Secretome ${s.total_bona_fide_secretome.toLocaleString()} 個` },
      { label: "經典分泌 / ECM 核心集", value: s.total_classical_secreted_or_ecm.toLocaleString(), sub: "UniProt Secreted / ECM 驗證" },
      { label: "6/6 全組織通用核心", value: s.pan_6of6_classical_secreted.toLocaleString(), sub: "經典分泌（佔 iPSC-MSC 89.4%）" },
      { label: "發炎預激活誘導因子", value: s.licensed_induced_count.toLocaleString(), sub: "IFN-γ/TNF-α 刺激顯著上升 (log₂FC≥2)" },
    ];
    document.getElementById("kpi-grid").innerHTML = kpis
      .map(
        (k) => `
      <div class="kpi-card">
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
      for (let i = 0; i < DATA.sources.length; i++) {
        if (m & (1 << i)) srcTotals[i]++;
      }
    }

    let combos = Array.from(maskBuckets.entries()).map(([mask, count]) => ({
      mask,
      count,
      bits: bitCount(mask),
      sources: maskToSources(mask),
    }));

    if (state.sort === "tier") {
      combos.sort((a, b) => {
        // Group: 6 -> 5 -> 1 (single-source unique highlighted cleanly!) -> 4 -> 3 -> 2
        const prio = (x) => (x === 6 ? 0 : x === 5 ? 1 : x === 1 ? 3 : 2);
        return prio(a.bits) - prio(b.bits) || b.bits - a.bits || b.count - a.count;
      });
    } else {
      combos.sort((a, b) => b.count - a.count || b.bits - a.bits);
    }

    // Keep top 22 most informative combinations (always keep 6/6 and all single-source uniques)
    const topCombos = [];
    const seen = new Set();
    for (const c of combos) {
      if (topCombos.length < 22) {
        topCombos.push(c);
        seen.add(c.mask);
      }
    }
    for (const c of combos) {
      if ((c.bits === 6 || c.bits === 1) && !seen.has(c.mask)) {
        topCombos.push(c);
        seen.add(c.mask);
      }
    }

    const leftBarW = 125;
    const labelW = 118;
    const matrixStartX = leftBarW + labelW + 18;
    const colW = 34;
    const topPad = 28;
    const barAreaH = 195;
    const gapBetween = 18;
    const rowH = 30;
    const matrixH = DATA.sources.length * rowH;
    const svgW = Math.max(960, matrixStartX + topCombos.length * colW + 24);
    const svgH = topPad + barAreaH + gapBetween + matrixH + 26;

    const maxCombo = Math.max(...topCombos.map((c) => c.count), 1);
    const maxSrc = Math.max(...srcTotals, 1);

    const parts = [];
    parts.push(`<svg viewBox="0 0 ${svgW} ${svgH}" xmlns="http://www.w3.org/2000/svg">`);

    // Grid lines for top bar chart
    for (let t = 0; t <= 4; t++) {
      const val = Math.round((maxCombo * t) / 4);
      const y = topPad + barAreaH - (barAreaH * t) / 4;
      parts.push(`<line x1="${matrixStartX - 6}" y1="${y}" x2="${svgW - 14}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="${t === 0 ? "" : "3,3"}" />`);
      parts.push(`<text x="${matrixStartX - 12}" y="${y + 4}" text-anchor="end" font-size="10.5" fill="#64748b" font-family="Inter,sans-serif">${val}</text>`);
    }
    parts.push(`<text x="${matrixStartX - 12}" y="14" text-anchor="end" font-size="11" font-weight="600" fill="#475569">交集蛋白數</text>`);

    // Left horizontal bars (set sizes per tissue source) + zebra rows
    const matrixTopY = topPad + barAreaH + gapBetween;
    parts.push(`<text x="${leftBarW}" y="${matrixTopY - 6}" text-anchor="end" font-size="11" font-weight="600" fill="#475569">各組織檢出總數</text>`);

    DATA.sources.forEach((src, i) => {
      const cy = matrixTopY + i * rowH + rowH / 2;
      const color = DATA.source_profiles[src].color;
      if (i % 2 === 0) {
        parts.push(`<rect x="${matrixStartX - 4}" y="${matrixTopY + i * rowH}" width="${topCombos.length * colW + 8}" height="${rowH}" rx="4" fill="#f8fafc" />`);
      }
      const bw = Math.max(4, (srcTotals[i] / maxSrc) * (leftBarW - 44));
      parts.push(`<rect x="${leftBarW - bw}" y="${cy - 8}" width="${bw}" height="16" rx="4" fill="${color}" opacity="0.86" />`);
      parts.push(`<text x="${leftBarW - bw - 6}" y="${cy + 4}" text-anchor="end" font-size="11" font-weight="600" fill="#334155" font-family="Inter,sans-serif">${srcTotals[i].toLocaleString()}</text>`);
      parts.push(`<circle cx="${leftBarW + 14}" cy="${cy}" r="4.5" fill="${color}" />`);
      parts.push(`<text x="${leftBarW + 25}" y="${cy + 4}" font-size="12" font-weight="600" fill="#0f172a">${esc(DATA.source_profiles[src].short_zh)}</text>`);
    });

    // Columns (top intersection bar + bottom dot matrix)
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
      for (let r = 0; r < DATA.sources.length; r++) {
        if (c.mask & (1 << r)) activeIndices.push(r);
      }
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
      el.addEventListener("mouseenter", (e) => {
        const mask = Number(el.dataset.mask);
        const count = Number(el.dataset.count);
        const bits = Number(el.dataset.bits);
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

    if (state.explorerComp !== "ALL") {
      list = list.filter((g) => g.cp === state.explorerComp);
    }
    const q = state.explorerQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((g) => {
        const cohortsStr = g.c.map((i) => DATA.cohort_ids[i]).join(" ").toLowerCase();
        const exoStr = g.xo === 1 ? "exosome (exosome)" : "";
        return (
          g.g.toLowerCase().includes(q) ||
          g.n.toLowerCase().includes(q) ||
          g.u.toLowerCase().includes(q) ||
          cohortsStr.includes(q) ||
          exoStr.includes(q)
        );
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
    if (state.selectedPreset === "pan6") {
      title = `6/6 全組織通用核心（${SCOPE_NAMES[state.scope]}）`;
    } else if (state.selectedPreset === "core5") {
      title = `5/6 高度保守核心（${SCOPE_NAMES[state.scope]}）`;
    } else if (state.selectedPreset === "unique_all") {
      title = `所有單一組織來源獨有標的（${SCOPE_NAMES[state.scope]}）`;
    } else if (state.selectedPreset === "pair" && state.pairFilter) {
      const [i, j] = state.pairFilter;
      title = `${DATA.source_profiles[DATA.sources[i]].short_zh} ∩ ${DATA.source_profiles[DATA.sources[j]].short_zh} 共同標的（${SCOPE_NAMES[state.scope]}）`;
    } else {
      const names = maskToSources(state.selectedMask).map((s) => DATA.source_profiles[s].short_zh).join(" ∩ ");
      title = `選定交集組合：${names}（${SCOPE_NAMES[state.scope]}）`;
    }
    document.getElementById("explorer-title").textContent = title;
    document.getElementById("explorer-subtitle").textContent = `篩選後共 ${list.length.toLocaleString()} 個標的（每列均標示檢出之原始研究/PRIDE 佇列）`;

    const tbody = document.getElementById("explorer-tbody");
    if (!slice.length) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:#64748b;padding:24px;">目前篩選條件無符合標的</td></tr>`;
    } else {
      tbody.innerHTML = slice
        .map((g) => {
          const ci = COMP_LABELS[g.cp] || { zh: g.cp, cls: "badge-intra" };
          const srcs = maskToSources(g.activeMask)
            .map((s) => `<span class="badge" style="background:${DATA.source_profiles[s].color}18;color:${DATA.source_profiles[s].color}">${s}</span>`)
            .join("");
          const cBadges = g.c
            .map((idx) => `<span class="badge badge-cohort">${esc(DATA.cohort_ids[idx])}</span>`)
            .join("");
          const upLink = g.u ? `<a class="mono" href="https://www.uniprot.org/uniprotkb/${esc(g.u)}" target="_blank" rel="noopener">${esc(g.u)}</a>` : "-";
          const exoTagHtml = g.xo === 1 ? `<span class="exo-suffix">(exosome)</span>` : "";
          const protLabel = g.n ? `${esc(g.n)}${g.xo === 1 ? ' <span class="exo-suffix">(exosome)</span>' : ""}` : "-";
          return `
            <tr>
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
    }

    document.getElementById("explorer-count-note").textContent = `顯示第 ${(state.explorerPage - 1) * pageSize + (slice.length ? 1 : 0)}–${(state.explorerPage - 1) * pageSize + slice.length} 筆，共 ${list.length.toLocaleString()} 筆`;
    renderPagination("explorer-pagination", state.explorerPage, totalPages, (p) => {
      state.explorerPage = p;
      renderExplorer();
    });
  }

  function renderPagination(elId, page, total, onChange) {
    const el = document.getElementById(elId);
    if (total <= 1) { el.innerHTML = ""; return; }
    const btns = [];
    btns.push(`<button class="page-btn" ${page <= 1 ? "disabled" : ""} data-p="${page - 1}">上一頁</button>`);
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
  // 4. 6x6 Jaccard Similarity Heatmap & Compartment Breakdown
  // -------------------------------------------------------------------------
  function renderHeatmap() {
    const key = SCOPE_TO_OVERLAP[state.scope];
    const rows = DATA.overlap[key] || [];
    const header = `<tr><th></th>${DATA.sources.map((s) => `<th>${s.replace("-MSC", "")}</th>`).join("")}</tr>`;
    const body = rows
      .map((r, i) => {
        const cells = DATA.sources
          .map((s2, j) => {
            const p = r.pairs[s2];
            const jv = p.jaccard;
            const alpha = i === j ? 0.14 : Math.max(0.1, Math.min(0.92, jv));
            const bg = i === j ? "#f1f5f9" : `rgba(15, 76, 129, ${alpha.toFixed(2)})`;
            const fg = i !== j && alpha > 0.52 ? "#ffffff" : "#0f172a";
            return `<td><div class="hm-cell" data-i="${i}" data-j="${j}" style="background:${bg};color:${fg}" title="${r.source} ∩ ${s2}: ${p.overlap} 基因 (Jaccard=${jv})">
              <div class="hm-jacc">${jv.toFixed(2)}</div>
              <div class="hm-ov">${p.overlap}</div>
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
        const i = Number(cell.dataset.i);
        const j = Number(cell.dataset.j);
        state.selectedPreset = "pair";
        state.pairFilter = [i, j];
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
    const order = Object.keys(COMP_LABELS).filter((k) => (counts[k] || 0) > 0);
    order.sort((a, b) => (counts[b] || 0) - (counts[a] || 0));

    document.getElementById("compartment-chart").innerHTML = order
      .map((k) => {
        const n = counts[k] || 0;
        const pct = ((n / total) * 100).toFixed(1);
        const meta = COMP_LABELS[k];
        return `
          <div class="comp-row">
            <div class="comp-row-top">
              <span><strong>${esc(meta.zh)}</strong> <span class="mono" style="color:#64748b;font-size:11px">(${k})</span></span>
              <span class="mono"><strong>${n.toLocaleString()}</strong> (${pct}%)</span>
            </div>
            <div class="comp-bar-track">
              <div class="comp-bar-fill" style="width:${pct}%;background:${meta.color}"></div>
            </div>
          </div>`;
      })
      .join("");
  }

  // -------------------------------------------------------------------------
  // 5. Tissue-Source Deep Dive Tabs & Modules
  // -------------------------------------------------------------------------
  function renderSourceTabs() {
    const tabs = [
      {
        id: "PAN_CORE",
        title: "Pan-MSC 通用核心",
        sub: "6/6 全組織共同標的",
        color: "#059669",
        m1: `<strong>${DATA.pan_core_210.length}</strong> 經典分泌`,
        m2: `<strong>16</strong> 17/17 佇列全檢出`,
      },
      ...DATA.sources.map((src) => {
        const prof = DATA.source_profiles[src];
        const byS = DATA.summary.by_source_counts[src];
        const sigs = DATA.signatures[src] || [];
        const enrN = sigs.filter((x) => x.type.includes("Enriched")).length;
        const cohN = DATA.cohorts.filter((c) => c.tissue_source === src).length;
        return {
          id: src,
          title: prof.short_zh,
          sub: `${cohN} 個納入佇列`,
          color: prof.color,
          m1: `<strong>${byS.classical_secreted_ecm}</strong> 經典分泌`,
          m2: `<strong>${enrN}</strong> 定量富集`,
        };
      }),
    ];

    const wrap = document.getElementById("source-tabs");
    wrap.innerHTML = tabs
      .map(
        (t) => `
      <button class="source-tab-card ${state.activeSource === t.id ? "active" : ""}" style="--tab-color:${t.color}" data-src="${t.id}">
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
    const groupObj = DATA.pathways[groupKey] || {};
    const rows = groupObj[state.activePathwayLib] || [];
    if (!rows.length) {
      return `<div style="color:#64748b;font-size:13px;padding:16px 0;">此通路庫目前無 FDR ≤ 0.05 顯著結果，請切換其他資料庫。</div>`;
    }
    const top = rows.slice(0, 10);
    const scores = top.map((r) => Math.min(80, -Math.log10(Math.max(r.adj_p, 1e-80))));
    const maxS = Math.max(...scores, 1);
    return top
      .map((r, idx) => {
        const negLog = scores[idx];
        const pct = Math.max(6, (negLog / maxS) * 100);
        const pTxt = r.adj_p < 1e-3 ? r.adj_p.toExponential(1) : r.adj_p.toFixed(4);
        const genePreview = r.genes.slice(0, 10).join(", ") + (r.genes.length > 10 ? ` …(+${r.genes.length - 10})` : "");
        return `
          <div class="pathway-row">
            <div class="pathway-top">
              <span>${esc(r.term)}</span>
              <span class="pathway-meta mono">n=${r.count} · adj.p=${pTxt}</span>
            </div>
            <div class="comp-bar-track" style="height:8px">
              <div class="comp-bar-fill" style="width:${pct.toFixed(1)}%;background:${color}"></div>
            </div>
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

    // Banner HTML
    let bannerHtml = "";
    let provCohorts = [];
    if (isPan) {
      provCohorts = DATA.cohorts;
      bannerHtml = `
        <div class="source-banner" style="border-left-color:${color}">
          <h3>Pan-MSC 全組織通用核心（6/6 組織來源共同檢出）</h3>
          <div class="source-axis" style="color:${color}">跨來源保守旁分泌骨幹 · ECM 重塑、血管新生、凝血／補體與 PI3K-Akt 修復軸</div>
          <p class="source-summary">
            在所有 6 種人類 MSC 組織來源（AD、BM、UC/WJ、PL、Dental、iPSC）皆穩定檢出之 <strong>210 個經典分泌／ECM 蛋白</strong>（佔 iPSC-MSC 全經典分泌譜 89.4%）。
            其中 <strong>16 個蛋白於 17/17 原始實驗佇列 100% 檢出</strong>（TIMP2、HTRA1、DAG1、PRSS23、CD59、SRPX2、ANGPTL4、B4GALT1、IGFBP6、ITM2B、CTHRC1、CCL2、IGFBP4、STC2、FSTL3、MFAP2），是跨來源 CMC 品質管制（CQA）與第二階段通用可成藥標的探索的最核心候選集。
          </p>
        </div>`;
    } else {
      const prof = DATA.source_profiles[state.activeSource];
      provCohorts = DATA.cohorts.filter((c) => c.tissue_source === state.activeSource);
      bannerHtml = `
        <div class="source-banner" style="border-left-color:${color}">
          <h3>${esc(prof.name_zh)}（${esc(state.activeSource)}）</h3>
          <div class="source-axis" style="color:${color}">核心差異軸線：${esc(prof.axis_title)}</div>
          <p class="source-summary">${esc(prof.summary)}</p>
          <ul class="strength-list">${prof.strengths.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>
          <div class="caveat-box"><strong>資料判讀註記：</strong>${esc(prof.caveat)}</div>
        </div>`;
    }

    // Provenance cards for this source
    const provTitle = isPan
      ? `資料來源覆蓋：全部 ${DATA.cohorts.length} 個標準化佇列（7 項公開來源，2019–2026）`
      : `本來源已納入之公開資料來源（共 ${provCohorts.length} 個佇列）`;

    const provCardsHtml = isPan
      ? `<div class="prov-card" style="margin-bottom:18px;background:#f8fafc">
          <strong>${esc(provTitle)}</strong> — 完整 DOI 與 PRIDE 連結請見最下方 <a href="#provenance">「公開資料來源完整清冊」</a>，每項標的右側亦均標示檢出佇列代號。
        </div>`
      : `<div style="margin-bottom:8px;font-size:13.5px;font-weight:700;color:#334155;">${esc(provTitle)}</div>
        <div class="provenance-cards">
          ${provCohorts
            .map((c) => {
              const pBadge = c.is_review_pool ? "badge-pool" : c.platform.includes("DIA") ? "badge-dia" : "badge-dda";
              return `
                <div class="prov-card">
                  <div class="prov-top">
                    <span class="prov-study">${esc(c.study.includes(String(c.year)) ? c.study : `${c.study} (${c.year})`)}</span>
                    <span class="badge ${pBadge}">${esc(c.platform)}</span>
                  </div>
                  <div class="prov-meta">
                    佇列：<code class="mono">${esc(c.cohort_id)}</code> · 樣本：<strong>${esc(c.n_donors_or_reps)}</strong> · 基因數：<strong>${c.n_genes_standardized.toLocaleString()}</strong>
                  </div>
                  <div class="prov-meta">
                    出處：<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.doi_or_pxd)} ↗</a>
                  </div>
                  <div class="prov-qc">QC：${esc(c.qc_rule)}</div>
                </div>`;
            })
            .join("")}
        </div>`;

    // Left Chart: Top Quantitative Enriched Markers (or Top Pan-Core Stability)
    let leftChartTitle = "";
    let leftChartHtml = "";
    if (isPan) {
      leftChartTitle = "跨研究最穩定 Pan-MSC 核心分泌蛋白 Top 16（17/17 原始佇列 100% 檢出）";
      const top16 = DATA.pan_core_210.slice(0, 16);
      leftChartHtml = top16
        .map((p) => {
          const evSum = p.exocarta_msc + p.vesiclepedia_msc;
          const pct = (p.n_primary / 17) * 100;
          return `
            <div class="hbar-row" title="${esc(p.name)} | MSC EV 文獻數: ${evSum}">
              <div class="hbar-label">${esc(p.gene)}</div>
              <div class="hbar-track"><div class="hbar-fill" style="width:${pct}%;background:${color}"></div></div>
              <div class="hbar-val">${p.n_primary}/17</div>
            </div>`;
        })
        .join("");
    } else {
      const sigs = (DATA.signatures[state.activeSource] || []).filter((x) => x.log2fc !== null);
      leftChartTitle = `${state.activeSource} 頭對頭定量高富集經典分泌蛋白 Top 15（log₂FC vs. 其他來源）`;
      const top15 = sigs.slice(0, 15);
      const maxFC = Math.max(...top15.map((x) => x.log2fc), 1);
      leftChartHtml = top15
        .map((p) => {
          const pct = Math.max(8, (p.log2fc / maxFC) * 100);
          return `
            <div class="hbar-row" title="${esc(p.name)} | 檢出來源: ${p.n_sources}/6">
              <div class="hbar-label">${esc(p.gene)}</div>
              <div class="hbar-track"><div class="hbar-fill" style="width:${pct.toFixed(1)}%;background:${color}"></div></div>
              <div class="hbar-val">+${p.log2fc.toFixed(2)}</div>
            </div>`;
        })
        .join("");
    }

    // Optional Dental DPSC vs SHED panel
    let dentalExtraHtml = "";
    if (state.activeSource === "Dental-MSC") {
      const dUp = DATA.dpsc_vs_shed.dpsc_up.slice(0, 10);
      const sUp = DATA.dpsc_vs_shed.shed_up.slice(0, 10);
      const maxD = Math.max(...dUp.map((x) => Math.abs(x.log2fc)), 1);
      const maxS = Math.max(...sUp.map((x) => Math.abs(x.log2fc)), 1);
      dentalExtraHtml = `
        <div class="diverge-grid">
          <div class="subpanel">
            <div class="subpanel-head"><h4>恆牙 DPSC 顯著高於 乳牙 SHED（PXD083904, log₂FC）</h4></div>
            ${dUp
              .map(
                (p) => `
              <div class="hbar-row" title="${esc(p.name)}">
                <div class="hbar-label">${esc(p.gene)}</div>
                <div class="hbar-track"><div class="hbar-fill" style="width:${((p.log2fc / maxD) * 100).toFixed(1)}%;background:#0891b2"></div></div>
                <div class="hbar-val">+${p.log2fc.toFixed(2)}</div>
              </div>`
              )
              .join("")}
          </div>
          <div class="subpanel">
            <div class="subpanel-head"><h4>乳牙 SHED 顯著高於 恆牙 DPSC（PXD083904, log₂FC）</h4></div>
            ${sUp
              .map(
                (p) => `
              <div class="hbar-row" title="${esc(p.name)}">
                <div class="hbar-label">${esc(p.gene)}</div>
                <div class="hbar-track"><div class="hbar-fill" style="width:${((Math.abs(p.log2fc) / maxS) * 100).toFixed(1)}%;background:#0284c7"></div></div>
                <div class="hbar-val">+${Math.abs(p.log2fc).toFixed(2)}</div>
              </div>`
              )
              .join("")}
          </div>
        </div>`;
    }

    const libs = [
      { id: "MSigDB_Hallmark_2020", label: "Hallmark" },
      { id: "KEGG_2021_Human", label: "KEGG" },
      { id: "GO_Biological_Process_2023", label: "GO:BP" },
      { id: "Reactome_gProfiler", label: "Reactome" },
    ];

    panel.innerHTML = `
      ${bannerHtml}
      ${provCardsHtml}
      <div class="detail-charts-grid">
        <div class="subpanel">
          <div class="subpanel-head"><h4>${esc(leftChartTitle)}</h4></div>
          ${leftChartHtml}
        </div>
        <div class="subpanel">
          <div class="subpanel-head">
            <h4>顯著富集生物學通路（FDR ≤ 0.05）</h4>
            <div class="segmented" id="pathway-lib-switcher">
              ${libs.map((l) => `<button class="seg-btn ${state.activePathwayLib === l.id ? "active" : ""}" data-lib="${l.id}">${l.label}</button>`).join("")}
            </div>
          </div>
          <div id="pathway-bars-wrap">${renderPathwayBars(pathwayGroupKey, color)}</div>
        </div>
      </div>
      ${dentalExtraHtml}
      <div class="explorer-panel">
        <div class="explorer-header">
          <div>
            <h3 id="source-table-title"></h3>
            <p class="explorer-sub" id="source-table-sub"></p>
          </div>
          <div class="explorer-tools">
            ${
              isPan
                ? ""
                : `<div class="segmented" id="source-mode-switcher">
                    <button class="seg-btn ${state.sourceTableMode === "enriched" ? "active" : ""}" data-mode="enriched">定量高富集 (log₂FC≥1.5)</button>
                    <button class="seg-btn ${state.sourceTableMode === "unique" ? "active" : ""}" data-mode="unique">僅此來源獨有</button>
                    <button class="seg-btn ${state.sourceTableMode === "all_secreted" ? "active" : ""}" data-mode="all_secreted">全部經典分泌</button>
                  </div>`
            }
            <input type="text" id="source-table-search" class="input-search" value="${esc(state.sourceTableQuery)}" placeholder="搜尋此來源基因或蛋白..." />
            <button id="source-table-export" class="btn-outline">匯出 CSV</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>基因符號</th>
                <th>UniProt</th>
                <th>蛋白質名稱</th>
                <th>${isPan ? "原始佇列支持" : "最大頭對頭 log₂FC"}</th>
                <th>跨來源數</th>
                <th>可溶性 / EV 分類</th>
                <th>檢出資料來源佇列（溯源）</th>
              </tr>
            </thead>
            <tbody id="source-table-tbody"></tbody>
          </table>
        </div>
        <div class="table-footer">
          <span id="source-table-count"></span>
          <div class="pagination" id="source-table-pagination"></div>
        </div>
      </div>`;

    // Wire pathway switcher
    panel.querySelectorAll("#pathway-lib-switcher .seg-btn").forEach((b) => {
      b.addEventListener("click", () => {
        state.activePathwayLib = b.dataset.lib;
        panel.querySelectorAll("#pathway-lib-switcher .seg-btn").forEach((x) => x.classList.toggle("active", x === b));
        document.getElementById("pathway-bars-wrap").innerHTML = renderPathwayBars(pathwayGroupKey, color);
      });
    });

    // Wire source table controls
    panel.querySelectorAll("#source-mode-switcher .seg-btn").forEach((b) => {
      b.addEventListener("click", () => {
        state.sourceTableMode = b.dataset.mode;
        state.sourceTablePage = 1;
        panel.querySelectorAll("#source-mode-switcher .seg-btn").forEach((x) => x.classList.toggle("active", x === b));
        renderSourceTable();
      });
    });
    const searchEl = document.getElementById("source-table-search");
    if (searchEl) {
      searchEl.addEventListener("input", (e) => {
        state.sourceTableQuery = e.target.value;
        state.sourceTablePage = 1;
        renderSourceTable();
      });
    }
    const expBtn = document.getElementById("source-table-export");
    if (expBtn) {
      expBtn.addEventListener("click", () => {
        const rows = getSourceTableRows();
        downloadCSV(
          `MSC_${state.activeSource}_${state.sourceTableMode}.csv`,
          ["Gene_Symbol", "UniProt", "Protein_Name", "Metric", "Sources_Detected", "Compartment", "Detected_Cohorts"],
          rows.map((r) => [r.gene, r.uniprot, r.name, r.metric, r.n_sources, r.compartment, r.cohorts.join(";")])
        );
      });
    }

    renderSourceTable();
  }

  function getSourceTableRows() {
    let rows = [];
    if (state.activeSource === "PAN_CORE") {
      rows = DATA.pan_core_210.map((p) => ({
        gene: p.gene,
        uniprot: p.uniprot,
        name: p.name,
        metric: `${p.n_primary} / 17`,
        n_sources: 6,
        compartment: p.compartment,
        ecm: p.ecm,
        cohorts: p.cohorts,
      }));
    } else if (state.sourceTableMode === "all_secreted") {
      const sIdx = DATA.sources.indexOf(state.activeSource);
      rows = DATA.genes
        .filter((g) => g.sc === 1 && (g.m & (1 << sIdx)) !== 0)
        .map((g) => ({
          gene: g.g,
          uniprot: g.u,
          name: g.n,
          metric: `${g.np} / 17 佇列`,
          n_sources: g.ns,
          compartment: g.cp,
          ecm: g.ecm === 1,
          cohorts: g.c.map((i) => DATA.cohort_ids[i]),
        }));
    } else {
      const sigs = DATA.signatures[state.activeSource] || [];
      const filtered =
        state.sourceTableMode === "enriched"
          ? sigs.filter((x) => x.type.includes("Enriched"))
          : sigs.filter((x) => x.type.includes("Unique"));
      rows = filtered.map((p) => ({
        gene: p.gene,
        uniprot: p.uniprot,
        name: p.name,
        metric: p.log2fc !== null ? `+${p.log2fc.toFixed(2)}` : "僅此來源檢出",
        n_sources: p.n_sources,
        compartment: p.compartment,
        ecm: p.ecm,
        cohorts: p.cohorts,
      }));
    }

    const q = state.sourceTableQuery.trim().toLowerCase();
    if (q) {
      rows = rows.filter(
        (r) =>
          r.gene.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          r.uniprot.toLowerCase().includes(q) ||
          r.cohorts.join(" ").toLowerCase().includes(q)
      );
    }
    return rows;
  }

  function renderSourceTable() {
    const rows = getSourceTableRows();
    const pageSize = 15;
    const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
    if (state.sourceTablePage > totalPages) state.sourceTablePage = 1;
    const slice = rows.slice((state.sourceTablePage - 1) * pageSize, state.sourceTablePage * pageSize);

    const modeLabels = {
      enriched: "頭對頭定量高富集經典分泌蛋白",
      unique: "僅此組織來源獨有之經典分泌蛋白",
      all_secreted: "此組織全部檢出經典分泌 / ECM 蛋白",
    };
    document.getElementById("source-table-title").textContent =
      state.activeSource === "PAN_CORE"
        ? "Pan-MSC 6/6 全組織通用經典分泌蛋白清單"
        : `${state.activeSource} — ${modeLabels[state.sourceTableMode]}`;
    document.getElementById("source-table-sub").textContent = `共 ${rows.length.toLocaleString()} 個蛋白標的`;

    const tbody = document.getElementById("source-table-tbody");
    if (!slice.length) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#64748b;padding:22px;">無符合條件之蛋白標的（註：Dental-MSC 與 iPSC-MSC 經典分泌蛋白幾乎皆與其他來源共有，差異主要體現在定量富集倍數）</td></tr>`;
    } else {
      tbody.innerHTML = slice
        .map((r) => {
          const ci = COMP_LABELS[r.compartment] || { zh: r.compartment, cls: "badge-intra" };
          const upLink = r.uniprot ? `<a class="mono" href="https://www.uniprot.org/uniprotkb/${esc(r.uniprot)}" target="_blank" rel="noopener">${esc(r.uniprot)}</a>` : "-";
          const cBadges = r.cohorts.map((cid) => `<span class="badge badge-cohort">${esc(cid)}</span>`).join("");
          return `
            <tr>
              <td><span class="gene-sym">${esc(r.gene)}</span>${r.ecm ? ' <span class="badge badge-soluble">ECM</span>' : ""}</td>
              <td>${upLink}</td>
              <td>${esc(r.name || "-")}</td>
              <td class="mono" style="font-weight:700;color:#0f4c81">${esc(r.metric)}</td>
              <td class="mono">${r.n_sources} / 6</td>
              <td><span class="badge ${ci.cls}">${esc(ci.zh)}</span></td>
              <td>${cBadges}</td>
            </tr>`;
        })
        .join("");
    }
    document.getElementById("source-table-count").textContent = `第 ${state.sourceTablePage} / ${totalPages} 頁（共 ${rows.length} 筆）`;
    renderPagination("source-table-pagination", state.sourceTablePage, totalPages, (p) => {
      state.sourceTablePage = p;
      renderSourceTable();
    });
  }

  // -------------------------------------------------------------------------
  // 6. Inflammatory Licensing & Provenance Registry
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
        return `
          <div class="lic-card">
            <div class="lic-top">
              <span><span class="gene-sym">${esc(p.gene)}</span>${exoHtml}</span>
              <span class="lic-fc">+${p.log2fc.toFixed(1)} log₂FC</span>
            </div>
            <div class="lic-name">${nameHtml}</div>
            <div class="comp-bar-track" style="height:6px;margin-bottom:7px">
              <div class="comp-bar-fill" style="width:${pct.toFixed(1)}%;background:#e11d48"></div>
            </div>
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
        return `
          <tr>
            <td class="mono" style="font-weight:600">${esc(c.cohort_id)}</td>
            <td><strong>${esc(c.study)}</strong></td>
            <td class="mono">${c.year}</td>
            <td><a class="mono" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.doi_or_pxd)} ↗</a></td>
            <td><span class="badge" style="background:${sColor}18;color:${sColor}">${esc(c.tissue_source)}</span></td>
            <td>${esc(c.subsource)} / ${esc(c.condition)}</td>
            <td><span class="badge ${pBadge}">${esc(c.platform)}</span></td>
            <td>${esc(c.n_donors_or_reps)}</td>
            <td style="font-size:12px;color:#475569">${esc(c.qc_rule)}</td>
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
        renderHeatmap();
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

    document.getElementById("explorer-search").addEventListener("input", (e) => {
      state.explorerQuery = e.target.value;
      state.explorerPage = 1;
      renderExplorer();
    });
    document.getElementById("explorer-compartment").addEventListener("change", (e) => {
      state.explorerComp = e.target.value;
      state.explorerPage = 1;
      renderExplorer();
    });

    document.getElementById("explorer-export").addEventListener("click", () => {
      const list = getFilteredExplorerGenes();
      downloadCSV(
        `MSC_Secretome_Intersection_${state.scope}_${state.selectedPreset}.csv`,
        ["Gene_Symbol", "UniProt", "Protein_Name", "Exosome_Only_Cargo", "Sources", "Primary_Cohorts", "Compartment", "ExoCarta_Total", "ExoCarta_MSC", "Vesiclepedia_MSC", "Detected_Cohorts"],
        list.map((g) => [
          g.xo === 1 ? `${g.g} (exosome)` : g.g,
          g.u,
          g.xo === 1 && g.n ? `${g.n} (exosome)` : g.n,
          g.xo === 1 ? "TRUE" : "FALSE",
          maskToSources(g.activeMask).join(";"),
          g.np,
          g.cp,
          g.ex ?? 0,
          g.em,
          g.vm,
          g.c.map((i) => DATA.cohort_ids[i]).join(";"),
        ])
      );
    });

    document.getElementById("export-registry-csv").addEventListener("click", () => {
      downloadCSV(
        "MSC_Secretome_Dataset_Registry.csv",
        ["Cohort_ID", "Study", "Year", "DOI_or_PXD", "URL", "Tissue_Source", "Subsource", "Condition", "Platform", "Sample_Size", "QC_Rule", "Standardized_Genes"],
        DATA.cohorts.map((c) => [
          c.cohort_id, c.study, c.year, c.doi_or_pxd, c.url, c.tissue_source, c.subsource, c.condition, c.platform, c.n_donors_or_reps, c.qc_rule, c.n_genes_standardized,
        ])
      );
    });
  }

  async function boot() {
    try {
      const resp = await fetch("./data/atlas_data.json");
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      DATA = await resp.json();
      renderKPIs();
      renderUpSet();
      renderExplorer();
      renderHeatmap();
      renderCompartmentBreakdown();
      renderSourceTabs();
      renderSourceDetail();
      renderLicensing();
      renderRegistry();
      bindGlobalEvents();
    } catch (err) {
      document.body.innerHTML = `<div style="padding:40px;font-family:sans-serif;color:#b91c1c">載入資料失敗：${esc(err.message)}</div>`;
    }
  }

  boot();
})();
