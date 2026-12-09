/* ==========================================================================
   IELTS 8.0 • OBSIDIAN FORGE ULTRA — AI ADAPTIVE 0 → 8.0 ENGINE
   Layer 1: Core Bug Fixes, Gemini 4 Interactions API (v1beta/interactions) &
            Multi-Provider Real-Time SSE Streaming Adapter
   ========================================================================== */

window.ULTRA = window.ULTRA || {};

(function initUltraCore() {
  "use strict";

  // -------------------------------------------------------------------------
  // 1. IMMEDIATE STATE REPAIR (Fixes [object Object] bug in PRO_STORAGE.PLAN & BANDS)
  // -------------------------------------------------------------------------
  const DEFAULT_PRO_PLAN = {
    onboarded: false,
    targetBand: 8.0,
    targetDays: 150,
    dailyHours: 2,
    bgType: "unknown",
    startDate: typeof getTodayStr === "function" ? getTodayStr(0) : new Date().toISOString().slice(0, 10),
    mistakes: [],
    rootCause: "",
    aiRoadmapMd: ""
  };

  function safeParseObj(raw, fallback) {
    if (!raw) return JSON.parse(JSON.stringify(fallback));
    if (typeof raw === "object") return { ...JSON.parse(JSON.stringify(fallback)), ...raw };
    if (typeof raw === "string") {
      if (raw === "[object Object]") return JSON.parse(JSON.stringify(fallback));
      try {
        const p = JSON.parse(raw);
        if (p && typeof p === "object") return { ...JSON.parse(JSON.stringify(fallback)), ...p };
      } catch (_) {}
    }
    return JSON.parse(JSON.stringify(fallback));
  }

  window.ULTRA.loadPlan = function () {
    const raw = typeof safeGet === "function" ? safeGet(PRO_STORAGE.PLAN, null) : null;
    const plan = safeParseObj(raw, DEFAULT_PRO_PLAN);
    plan.targetBand = Number(plan.targetBand) || 8.0;
    plan.targetDays = Number(plan.targetDays) || 150;
    plan.dailyHours = Number(plan.dailyHours) || 2;
    if (!Array.isArray(plan.mistakes)) plan.mistakes = [];
    if (typeof proState !== "undefined") proState.plan = plan;
    return plan;
  };

  window.ULTRA.savePlan = function (planObj) {
    const clean = { ...DEFAULT_PRO_PLAN, ...(planObj || {}) };
    if (typeof proState !== "undefined") proState.plan = clean;
    if (typeof safeSet === "function") safeSet(PRO_STORAGE.PLAN, JSON.stringify(clean));
  };

  // Repair STORAGE_KEYS.BANDS if corrupted by old onboarding bug
  (function repairStoredBands() {
    try {
      const rawB = typeof safeGet === "function" ? safeGet(STORAGE_KEYS.BANDS, null) : null;
      if (rawB === "[object Object]") {
        safeSet(STORAGE_KEYS.BANDS, JSON.stringify({ L: 4.5, R: 4.5, W: 4.0, S: 4.0 }));
      } else if (typeof rawB === "string" && rawB.trim().startsWith("{")) {
        const pb = JSON.parse(rawB);
        const fixed = {
          L: Number(pb.L ?? pb.listening ?? 4.0),
          R: Number(pb.R ?? pb.reading ?? 4.0),
          W: Number(pb.W ?? pb.writing ?? 3.5),
          S: Number(pb.S ?? pb.speaking ?? 3.5)
        };
        safeSet(STORAGE_KEYS.BANDS, JSON.stringify(fixed));
        if (typeof bands === "object" && bands) {
          bands.L = fixed.L;
          bands.R = fixed.R;
          bands.W = fixed.W;
          bands.S = fixed.S;
        }
      }
    } catch (_) {}
    window.ULTRA.loadPlan();
  })();

  // Fix numeric rating bug in Flashcard swipe & Passive Audio Loop
  const _origRateFlashcard = typeof rateFlashcard === "function" ? rateFlashcard : null;
  if (_origRateFlashcard) {
    rateFlashcard = function (rating) {
      let norm = rating;
      if (rating === 2 || rating === "2") norm = "good";
      else if (rating === 1 || rating === "1") norm = "hard";
      else if (rating === 0 || rating === "0") norm = "again";
      return _origRateFlashcard(norm);
    };
  }

  // -------------------------------------------------------------------------
  // 2. GEMINI 4 INTERACTIONS API + MULTI-PROVIDER STREAMING ENGINE
  // -------------------------------------------------------------------------
  function normalizeGeminiModel(rawModel) {
    const m = String(rawModel || "").trim();
    if (!m) return "gemini-4-hydrogen";
    // Upgrade deprecated legacy models automatically per Gemini 4 migration rules
    if (/^gemini-(1\.5|2\.0|2\.5|3-flash|4-argon)/i.test(m)) {
      return "gemini-4-hydrogen";
    }
    return m;
  }

  window.applyGeminiPreset = function (modelId) {
    const pSel = document.getElementById("apiProtocolSelect");
    const bInp = document.getElementById("customBaseUrlInput");
    const mInp = document.getElementById("customModelInput");
    if (pSel) pSel.value = "gemini";
    if (bInp) bInp.value = "";
    if (mInp) mInp.value = modelId;
    if (typeof showToast === "function") {
      showToast("Đã chọn chuẩn Google Gemini 4: " + modelId, "jade");
    }
  };

  getActiveApiConfig = function () {
    const key = (safeGet("ielts_master_gemini_key", "") || "").trim();
    const baseUrl = (safeGet("ielts_master_base_url", "") || "").trim().replace(/\/+$/, "");
    const rawModel = (safeGet("ielts_master_model", "") || "").trim();
    const pref = safeGet("ielts_master_protocol", "auto");

    const looksOpenAI =
      key.startsWith("sk-") ||
      key.startsWith("gsk_") ||
      (baseUrl && !baseUrl.includes("googleapis.com"));

    const useOpenAI = pref === "openai" ? true : pref === "gemini" ? false : Boolean(looksOpenAI);
    const model = useOpenAI
      ? rawModel || "llama-3.1-8b-instant"
      : normalizeGeminiModel(rawModel || "gemini-4-hydrogen");

    return {
      key,
      baseUrl,
      model,
      useOpenAI,
      hasCreds: useOpenAI ? Boolean(baseUrl && (key || baseUrl.includes("workers.dev"))) : Boolean(key || baseUrl)
    };
  };

  window.ULTRA.isAiConnected = function () {
    return getActiveApiConfig().hasCreds;
  };

  function normalizeGBody(gBodyOrString) {
    if (typeof gBodyOrString === "string") {
      return { contents: [{ role: "user", parts: [{ text: gBodyOrString }] }] };
    }
    return gBodyOrString || { contents: [] };
  }

  function buildInteractionsPayload(gBodyRaw, modelName, isStream) {
    const gBody = normalizeGBody(gBodyRaw);
    const sysArr = [];
    if (gBody.systemInstruction?.parts?.length) {
      sysArr.push(gBody.systemInstruction.parts.map((p) => p.text || "").join("\n"));
    }
    if (gBody.generationConfig?.responseMimeType === "application/json") {
      sysArr.push("Return ONLY valid raw JSON without markdown code fences or extra commentary.");
    }
    const sysText = sysArr.filter(Boolean).join("\n\n").trim();

    const contents = gBody.contents || [];
    const textSegments = [];
    const imageItems = [];

    contents.forEach((turn, idx) => {
      const roleLabel = turn.role === "model" ? "Assistant" : "User";
      const parts = turn.parts || [];
      const t = parts
        .map((p) => p.text || "")
        .filter(Boolean)
        .join("\n");
      if (t) {
        textSegments.push(contents.length > 1 ? `${roleLabel}: ${t}` : t);
      }
      parts.forEach((p) => {
        if (p.inlineData && p.inlineData.data) {
          imageItems.push({
            type: "image",
            data: p.inlineData.data,
            mime_type: p.inlineData.mimeType || "image/png"
          });
        }
      });
    });

    const combinedText = textSegments.join("\n\n").trim() || "Hello";
    const input = imageItems.length
      ? [{ type: "text", text: combinedText }, ...imageItems]
      : combinedText;

    const payload = {
      model: normalizeGeminiModel(modelName),
      input
    };
    if (sysText) payload.system_instruction = sysText;
    if (isStream) payload.stream = true;
    return payload;
  }

  function extractInteractionText(data) {
    if (!data) return "";
    if (typeof data.output_text === "string" && data.output_text) return data.output_text;
    if (Array.isArray(data.steps)) {
      const texts = [];
      data.steps.forEach((step) => {
        if (step && step.type === "model_output" && Array.isArray(step.content)) {
          step.content.forEach((item) => {
            if (item && item.type === "text" && item.text) texts.push(item.text);
          });
        }
      });
      if (texts.length) return texts.join("");
    }
    if (Array.isArray(data.outputs)) {
      const t = data.outputs.map((o) => o.text || "").filter(Boolean).join("");
      if (t) return t;
    }
    return data.candidates?.[0]?.content?.parts?.[0]?.text || "";
  }

  fetchWithBackoff = async function (url, options = {}, maxRetries = 2) {
    const cfg = getActiveApiConfig();
    if (!cfg.hasCreds) {
      throw new Error("Chưa kết nối API Key (bấm biểu tượng ⚙️ Cài đặt góc trên phải để nhập khóa Gemini 4 / Groq / Worker miễn phí).");
    }

    const gBody = options.body ? normalizeGBody(JSON.parse(options.body)) : { contents: [] };
    let attempt = 0;

    while (attempt <= maxRetries) {
      try {
        if (cfg.useOpenAI) {
          const messages = [];
          if (gBody.systemInstruction?.parts?.length) {
            messages.push({
              role: "system",
              content: gBody.systemInstruction.parts.map((p) => p.text || "").join("\n")
            });
          }
          if (gBody.generationConfig?.responseMimeType === "application/json") {
            messages.push({
              role: "system",
              content: "Return ONLY valid raw JSON without markdown code fences or commentary."
            });
          }
          (gBody.contents || []).forEach((c) => {
            const role = c.role === "model" ? "assistant" : "user";
            const parts = c.parts || [];
            if (!parts.some((p) => p.inlineData)) {
              messages.push({ role, content: parts.map((p) => p.text || "").join("\n") });
            } else {
              const arr = [];
              parts.forEach((p) => {
                if (p.text) arr.push({ type: "text", text: p.text });
                if (p.inlineData) {
                  arr.push({
                    type: "image_url",
                    image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` }
                  });
                }
              });
              messages.push({ role, content: arr });
            }
          });

          const endpoint = `${cfg.baseUrl.endsWith("/v1") ? cfg.baseUrl : cfg.baseUrl + "/v1"}/chat/completions`;
          const headers = { "Content-Type": "application/json" };
          if (cfg.key) headers["Authorization"] = `Bearer ${cfg.key}`;

          const res = await fetch(endpoint, {
            method: "POST",
            headers,
            body: JSON.stringify({ model: cfg.model, messages, stream: false })
          });
          if (!res.ok) {
            const err = new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`);
            err.status = res.status;
            throw err;
          }
          const data = await res.json();
          const txt = data.choices?.[0]?.message?.content || "";
          return { candidates: [{ content: { parts: [{ text: txt }] } }] };
        } else {
          // Official Google Gemini 4 Interactions API (POST /v1beta/interactions)
          const host = cfg.baseUrl || "https://generativelanguage.googleapis.com";
          const endpoint = host.replace(/\/v1beta$/, "").replace(/\/v1$/, "") + "/v1beta/interactions";
          const headers = {
            "Content-Type": "application/json",
            "Api-Revision": "2026-05-20"
          };
          if (cfg.key) headers["x-goog-api-key"] = cfg.key;

          const iPayload = buildInteractionsPayload(gBody, cfg.model, false);
          const res = await fetch(endpoint, {
            method: "POST",
            headers,
            body: JSON.stringify(iPayload)
          });

          if (!res.ok) {
            const errBody = await res.text();
            const err = new Error(`Gemini API (${res.status}): ${errBody.slice(0, 160)}`);
            err.status = res.status;
            throw err;
          }
          const data = await res.json();
          const txt = extractInteractionText(data);
          return { candidates: [{ content: { parts: [{ text: txt }] } }] };
        }
      } catch (e) {
        const retryable = e.status === 503 || e.status === 429 || e.status === 502;
        if (!retryable || attempt === maxRetries) throw e;
        attempt++;
        await new Promise((r) => setTimeout(r, 550 * attempt));
      }
    }
  };

  streamAI = async function (gBodyOrString, onChunk) {
    const gBody = normalizeGBody(gBodyOrString);
    const cfg = getActiveApiConfig();
    if (!cfg.hasCreds) {
      throw new Error("Chưa kết nối API Key (bấm ⚙️ góc trên phải để gắn khóa Gemini 4 / Groq / Worker miễn phí).");
    }

    if (cfg.useOpenAI) {
      const messages = [];
      if (gBody.systemInstruction?.parts?.length) {
        messages.push({
          role: "system",
          content: gBody.systemInstruction.parts.map((p) => p.text || "").join("\n")
        });
      }
      (gBody.contents || []).forEach((c) => {
        const role = c.role === "model" ? "assistant" : "user";
        const parts = c.parts || [];
        if (!parts.some((p) => p.inlineData)) {
          messages.push({ role, content: parts.map((p) => p.text || "").join("\n") });
        } else {
          const arr = [];
          parts.forEach((p) => {
            if (p.text) arr.push({ type: "text", text: p.text });
            if (p.inlineData) {
              arr.push({
                type: "image_url",
                image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` }
              });
            }
          });
          messages.push({ role, content: arr });
        }
      });

      const endpoint = `${cfg.baseUrl.endsWith("/v1") ? cfg.baseUrl : cfg.baseUrl + "/v1"}/chat/completions`;
      const headers = { "Content-Type": "application/json" };
      if (cfg.key) headers["Authorization"] = `Bearer ${cfg.key}`;

      const res = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({ model: cfg.model, messages, stream: true })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`);
      if (!res.body) {
        const data = await res.json();
        const txt = data.choices?.[0]?.message?.content || "";
        if (onChunk) onChunk(txt);
        return txt;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let full = "";
      let buf = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() || "";
        for (const ln of lines) {
          const t = ln.trim();
          if (!t.startsWith("data:")) continue;
          const payload = t.slice(5).trim();
          if (payload === "[DONE]") continue;
          try {
            const j = JSON.parse(payload);
            const delta = j.choices?.[0]?.delta?.content || "";
            if (delta) {
              full += delta;
              if (onChunk) onChunk(full);
            }
          } catch (_) {}
        }
      }
      if (full) return full;
    } else {
      // Gemini 4 Interactions SSE Streaming (step.delta -> delta.type === "text")
      const host = cfg.baseUrl || "https://generativelanguage.googleapis.com";
      const endpoint = host.replace(/\/v1beta$/, "").replace(/\/v1$/, "") + "/v1beta/interactions?alt=sse";
      const headers = {
        "Content-Type": "application/json",
        "Accept": "text/event-stream",
        "Api-Revision": "2026-05-20"
      };
      if (cfg.key) headers["x-goog-api-key"] = cfg.key;

      const iPayload = buildInteractionsPayload(gBody, cfg.model, true);
      const res = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(iPayload)
      });

      if (res.ok && res.body) {
        const ctype = (res.headers.get("content-type") || "").toLowerCase();
        if (ctype.includes("json") && !ctype.includes("event-stream")) {
          const j = await res.json();
          const txt = extractInteractionText(j);
          if (onChunk) onChunk(txt);
          return txt;
        }
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let full = "";
        let buf = "";
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const lines = buf.split("\n");
          buf = lines.pop() || "";
          for (const ln of lines) {
            const t = ln.trim();
            if (!t.startsWith("data:")) continue;
            const payload = t.slice(5).trim();
            if (!payload || payload === "[DONE]") continue;
            try {
              const ev = JSON.parse(payload);
              if (ev.event_type === "step.delta" && ev.delta?.type === "text" && ev.delta.text) {
                full += ev.delta.text;
                if (onChunk) onChunk(full);
              } else if (!full) {
                const fallbackTxt = extractInteractionText(ev.interaction || ev);
                if (fallbackTxt) {
                  full = fallbackTxt;
                  if (onChunk) onChunk(full);
                }
              }
            } catch (_) {}
          }
        }
        if (full) return full;
      }
    }

    // Unary fallback
    const unary = await fetchWithBackoff("", { body: JSON.stringify(gBody) });
    const txt = unary.candidates?.[0]?.content?.parts?.[0]?.text || "";
    if (onChunk) onChunk(txt);
    return txt;
  };

  // Convenience helpers for all Ultra AI modules
  window.ULTRA.askAI = async function (prompt, systemText = "", expectJson = false) {
    const body = {
      contents: [{ role: "user", parts: [{ text: prompt }] }]
    };
    if (systemText) body.systemInstruction = { parts: [{ text: systemText }] };
    if (expectJson) body.generationConfig = { responseMimeType: "application/json" };
    const res = await fetchWithBackoff("", { body: JSON.stringify(body) });
    return res.candidates?.[0]?.content?.parts?.[0]?.text || "";
  };

  window.ULTRA.renderConnectAiPrompt = function (extraTip = "") {
    return `
      <div class="card-sub stack-sm" style="border-color:rgba(167,139,250,0.45);">
        <div class="row-between">
          <strong class="text-violet" style="font-size:12.5px;">⚡ Mở khóa Giám khảo AI Thời Gian Thực</strong>
          <button type="button" class="btn btn-xs btn-gold" onclick="toggleApiSettingsModal(true)">⚙️ Gắn khóa AI (20s)</button>
        </div>
        <div class="muted-xs">Hỗ trợ miễn phí <strong>Google Gemini 4 (gemini-4-hydrogen / gemini-4-carbon)</strong>, <strong>Groq</strong> hoặc <strong>Worker Proxy</strong>. ${extraTip}</div>
      </div>`;
  };

  // Inject Gemini 4 Model Presets into API Settings Modal & update AI Status Strip
  window.ULTRA.enhanceApiModalAndStrip = function () {
    const presetRow = document.querySelector("#apiSettingsModal .scroll-x");
    if (presetRow && !presetRow.dataset.ultraInjected) {
      presetRow.dataset.ultraInjected = "1";
      const gemBtns = `
        <button type="button" onclick="applyGeminiPreset('gemini-4-hydrogen')" class="btn btn-sm btn-gold shrink-0">✨ Gemini 4 Hydrogen (Chuẩn)</button>
        <button type="button" onclick="applyGeminiPreset('gemini-4-carbon')" class="btn btn-sm btn-violet shrink-0">🧠 Gemini 4 Carbon (Chấm sâu)</button>
        <button type="button" onclick="applyGeminiPreset('gemini-3.5-flash-lite')" class="btn btn-sm btn-jade shrink-0">⚡ Gemini 3.5 Flash-Lite</button>
      `;
      presetRow.insertAdjacentHTML("afterbegin", gemBtns);
    }

    window.ULTRA.refreshAiStatusStrip();
  };

  window.ULTRA.refreshAiStatusStrip = function () {
    let strip = document.getElementById("ultraAiStrip");
    const host = document.getElementById("panel-home-cultivate");
    if (!host) return;
    if (!strip) {
      strip = document.createElement("div");
      strip.id = "ultraAiStrip";
      host.insertAdjacentElement("afterbegin", strip);
    }
    const cfg = getActiveApiConfig();
    if (cfg.hasCreds) {
      strip.className = "ultra-ai-strip connected";
      strip.innerHTML = `
        <div class="row" style="min-width:0;gap:8px;">
          <span class="ultra-dot ok"></span>
          <div style="min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
            <strong>AI Đã Kích Hoạt:</strong> <span class="mono text-jade">${escapeHtml(cfg.model)}</span>
          </div>
        </div>
        <div class="row shrink-0" style="gap:5px;">
          <button type="button" class="btn btn-xs" onclick="ULTRA.openFoundationModal()">🏗️ Xây Gốc 0→8.0</button>
          <button type="button" class="btn btn-xs btn-ghost" onclick="toggleApiSettingsModal(true)">⚙️</button>
        </div>`;
    } else {
      strip.className = "ultra-ai-strip";
      strip.innerHTML = `
        <div class="row" style="min-width:0;gap:8px;">
          <span class="ultra-dot"></span>
          <div style="min-width:0;">
            <strong>Chưa gắn khóa AI:</strong> <span class="muted-xs">Kết nối Gemini 4 / Groq / Worker để bật chấm Viết, Nói & Lộ trình AI 8.0</span>
          </div>
        </div>
        <button type="button" class="btn btn-xs btn-gold shrink-0" onclick="toggleApiSettingsModal(true)">Kết nối AI</button>`;
    }
  };

  const _origSaveApiSettings = typeof saveApiSettings === "function" ? saveApiSettings : null;
  if (_origSaveApiSettings) {
    saveApiSettings = function (silent) {
      const r = _origSaveApiSettings(silent);
      window.ULTRA.refreshAiStatusStrip();
      return r;
    };
  }
})();

/* ==========================================================================
   Layer 2: Adaptive CAT Placement Engine (0 → 8.0) & Foundation Tower Modal
            (44 IPA Interactive Lab • 12 Golden Grammar Ladders • AI Thought Forger)
   ========================================================================== */

(function initUltraPlacementAndFoundation() {
  "use strict";

  // -------------------------------------------------------------------------
  // A. 18-ITEM CALIBRATED ADAPTIVE CAT QUESTION BANK (6 TIERS: BAND 3.5 -> 8.5)
  // -------------------------------------------------------------------------
  const CAT_GRAMMAR_VOCAB_TIERS = {
    1: [
      { id: "c1a", band: 3.5, tag: "Thì hiện tại đơn cơ bản", q: "She ______ English for 30 minutes every morning.", opts: ["study", "studies", "studying", "is study"], ans: 1 },
      { id: "c1b", band: 3.5, tag: "Từ vựng sinh tồn A1", q: "Airports and train stations are forms of public ______.", opts: ["transport", "homework", "weather", "kitchen"], ans: 0 },
      { id: "c1c", band: 3.5, tag: "Động từ To Be & Quá khứ", q: "Yesterday, there ______ many students in the library.", opts: ["is", "are", "was", "were"], ans: 3 }
    ],
    2: [
      { id: "c2a", band: 4.5, tag: "Hiện tại hoàn thành", q: "Online education ______ much more popular since 2020.", opts: ["became", "has become", "becomes", "is becoming"], ans: 1 },
      { id: "c2b", band: 4.5, tag: "Liên từ đối lập cơ bản", q: "______ public buses are cheap, many commuters still prefer motorbikes.", opts: ["Because", "Although", "Despite", "However"], ans: 1 },
      { id: "c2c", band: 4.5, tag: "Từ vựng chủ đề Môi trường A2", q: "Planting more trees helps reduce air ______ in big cities.", opts: ["pollution", "population", "solution", "instruction"], ans: 0 }
    ],
    3: [
      { id: "c3a", band: 5.5, tag: "Mệnh đề quan hệ", q: "Children ______ spend excessive hours on screens often suffer from poor sleep.", opts: ["which", "whom", "who", "whose"], ans: 2 },
      { id: "c3b", band: 5.5, tag: "Hòa hợp Chủ - Vị (The number of)", q: "The number of electric vehicles on urban roads ______ increasing rapidly.", opts: ["are", "were", "is", "have been"], ans: 2 },
      { id: "c3c", band: 5.5, tag: "Giới từ + Danh từ (Despite)", q: "______ heavy government investment, traffic congestion remains severe.", opts: ["Although", "Despite", "However", "Even though"], ans: 1 }
    ],
    4: [
      { id: "c4a", band: 6.5, tag: "Collocation học thuật B2+", q: "Governments should enact stricter laws to ______ the adverse impacts of climate change.", opts: ["mitigate", "do", "make", "destroy"], ans: 0 },
      { id: "c4b", band: 6.5, tag: "Câu điều kiện loại 2", q: "If universities ______ practical internships, graduates would adapt to workplaces faster.", opts: ["prioritize", "prioritized", "will prioritize", "have prioritized"], ans: 1 },
      { id: "c4c", band: 6.5, tag: "Mệnh đề quan hệ không xác định", q: "Remote working, ______ cuts daily commuting time, has transformed corporate culture.", opts: ["that", "what", "which", "where"], ans: 2 }
    ],
    5: [
      { id: "c5a", band: 7.5, tag: "Mệnh đề phân từ rút gọn C1", q: "______ with rising housing costs, many young professionals delay starting a family.", opts: ["Confronting", "Confronted", "Having confront", "To confront"], ans: 1 },
      { id: "c5b", band: 7.5, tag: "Từ vựng chính xác C1 (Exacerbate)", q: "Unregulated short-term tourist rentals often ______ local housing shortages.", opts: ["alleviate", "exacerbate", "mitigate", "pacify"], ans: 1 },
      { id: "c5c", band: 7.5, tag: "Liên từ nhượng bộ học thuật (Albeit)", q: "Solar aviation is making steady, ______ incremental, progress toward commercial flights.", opts: ["albeit", "despite", "whereas", "nevertheless"], ans: 0 }
    ],
    6: [
      { id: "c6a", band: 8.5, tag: "Đảo ngữ phủ định Band 8.0+", q: "Not only ______ operational costs, but automation also minimizes human error in hazardous tasks.", opts: ["it reduces", "reduces it", "does it reduce", "did reduced it"], ans: 2 },
      { id: "c6b", band: 8.5, tag: "Đảo ngữ điều kiện loại 3/Hỗn hợp", q: "______ municipal planners preserved urban wetlands earlier, seasonal flooding would be far less destructive today.", opts: ["If", "Were", "Should", "Had"], ans: 3 },
      { id: "c6c", band: 8.5, tag: "Danh từ hóa & Từ vựng C2 (Ubiquitous / Concomitant)", q: "Rapid industrialization brought higher living standards alongside ______ environmental degradation.", opts: ["concomitant", "complacent", "benevolent", "obsolete"], ans: 0 }
    ]
  };

  const CAT_LISTENING_ITEMS = [
    {
      band: 4.5,
      levelLbl: "Tầng 1 (Band 4.0–5.0 • Bắt số liệu & thông tin cơ bản)",
      audio: "Good morning. The city library opens at eight thirty on weekdays, and student membership costs fifteen dollars per year.",
      q: "1. How much does annual student membership cost? (Nhập số)",
      accept: ["15", "$15", "fifteen", "15 dollars"],
      answer: "15",
      tag: "Nghe bắt số liệu cơ bản"
    },
    {
      band: 6.5,
      levelLbl: "Tầng 2 (Band 6.0–6.5 • Bẫy tự sửa thông tin Cambridge)",
      audio: "We originally booked the seminar in Room B12 for Wednesday, but the projector broke, so we relocated it to Hall C4 on Thursday morning.",
      q: "2. On which day will the seminar actually take place? (ONE WORD)",
      accept: ["thursday", "thursday morning"],
      answer: "Thursday",
      tag: "Bẫy Distractor đổi lịch phút chót"
    },
    {
      band: 8.0,
      levelLbl: "Tầng 3 (Band 7.5–8.0 • Nghe học thuật & Paraphrase)",
      audio: "While most consumers assume biodegradable packaging decomposes anywhere, industrial composting facilities with sustained sixty-degree heat are actually indispensable.",
      q: "3. What does the speaker imply about biodegradable packaging?",
      opts: [
        "A. It breaks down quickly in any household bin",
        "B. It requires specialized high-temperature facilities to decompose properly",
        "C. Consumers refuse to pay extra for it"
      ],
      accept: ["b"],
      answer: "B",
      tag: "Nghe suy luận & Paraphrase C1"
    }
  ];

  const CAT_READING_ITEMS = [
    {
      band: 4.5,
      levelLbl: "Tầng 1 (Band 4.5 • Quét chi tiết trực tiếp)",
      passage: "Sleep researchers found that drinking coffee within six hours of bedtime reduces deep sleep by up to forty minutes per night.",
      q: "1. Drinking coffee shortly before bed can reduce deep sleep.",
      opts: ["TRUE", "FALSE", "NOT GIVEN"],
      answer: "TRUE",
      tag: "Đọc hiểu thông tin cơ bản"
    },
    {
      band: 6.5,
      levelLbl: "Tầng 2 (Band 6.5 • Bẫy từ trái nghĩa học thuật)",
      passage: "Far from depressing surrounding property values, newly restored urban wetlands triggered a 12% surge in nearby housing demand within three years.",
      q: "2. Restoring urban wetlands caused nearby house demand to decline.",
      opts: ["TRUE", "FALSE", "NOT GIVEN"],
      answer: "FALSE",
      tag: "Bẫy từ vựng học thuật (triggered a surge vs decline)"
    },
    {
      band: 8.0,
      levelLbl: "Tầng 3 (Band 8.0 • Phân biệt FALSE vs NOT GIVEN tinh vi)",
      passage: "Bilingual dementia patients exhibited symptoms of memory loss roughly four years later than monolinguals, even though brain scans revealed greater physical tissue atrophy at diagnosis.",
      q: "3. Bilingualism prevents physical brain tissue atrophy more effectively in women than in men.",
      opts: ["TRUE", "FALSE", "NOT GIVEN"],
      answer: "NOT GIVEN",
      tag: "Phân biệt FALSE và NOT GIVEN nâng cao"
    }
  ];

  const catSession = {
    step: 1,
    stage: 0, // 0=intro, 1=CAT grammar(6 steps), 2=Listening(3), 3=Reading(3), 4=Writing, 5=Speaking, 99=Manual
    targetBand: 8.0,
    targetDays: 150,
    dailyHours: 2,
    bgType: "unknown",
    curTier: 3,
    usedIds: [],
    catHistory: [], // { tier, ok, skipped, tag }
    curQ: null,
    listenAns: ["", "", ""],
    readAns: ["", "", ""],
    writingSample: "",
    speakingSample: "",
    spkRecOn: false,
    spkRecObj: null,
    mistakes: [],
    computed: { L: 5.0, R: 5.0, W: 4.5, S: 4.5, gramCeiling: 5.0, rootCause: "" },
    aiEvaluating: false,
    aiDiagReport: ""
  };

  function pickCatQuestion(tier) {
    const t = Math.max(1, Math.min(6, tier));
    const pool = (CAT_GRAMMAR_VOCAB_TIERS[t] || []).filter((q) => !catSession.usedIds.includes(q.id));
    if (pool.length) return pool[Math.floor(Math.random() * pool.length)];
    // Fallback to adjacent tier
    for (let d = 1; d <= 5; d++) {
      for (const cand of [t + d, t - d]) {
        if (cand >= 1 && cand <= 6) {
          const p2 = CAT_GRAMMAR_VOCAB_TIERS[cand].filter((q) => !catSession.usedIds.includes(q.id));
          if (p2.length) return p2[0];
        }
      }
    }
    return CAT_GRAMMAR_VOCAB_TIERS[3][0];
  }

  // Override Onboarding Launcher & Renderer
  proOpenOnboarding = function (force = false) {
    const plan = window.ULTRA.loadPlan();
    if (!force && plan.onboarded) return;
    catSession.step = 1;
    catSession.stage = 0;
    catSession.targetBand = plan.targetBand || 8.0;
    catSession.targetDays = plan.targetDays || 150;
    catSession.dailyHours = plan.dailyHours || 2;
    catSession.bgType = plan.bgType || "unknown";
    catSession.usedIds = [];
    catSession.catHistory = [];
    catSession.mistakes = [];
    catSession.aiDiagReport = "";
    document.getElementById("pro-ob-modal").classList.add("open");
    proRenderOb();
  };

  window.ULTRA.answerCatItem = function (optIdx) {
    const q = catSession.curQ;
    if (!q) return;
    const skipped = optIdx === -1;
    const ok = !skipped && optIdx === q.ans;
    catSession.catHistory.push({ tier: catSession.curTier, band: q.band, ok, skipped, tag: q.tag });
    if (!ok) {
      catSession.mistakes.push(q.tag);
      if (typeof addErrorToVault === "function" && !skipped) {
        addErrorToVault("Chẩn Đoán Đầu Vào", q.q, `Đáp án đúng: ${q.opts[q.ans]} (${q.tag})`);
      }
      catSession.curTier = Math.max(1, catSession.curTier - 1);
    } else {
      catSession.curTier = Math.min(6, catSession.curTier + 1);
    }

    if (catSession.catHistory.length >= 6) {
      catSession.stage = 2;
    } else {
      catSession.curQ = pickCatQuestion(catSession.curTier);
      catSession.usedIds.push(catSession.curQ.id);
    }
    proRenderOb();
  };

  window.ULTRA.submitCatListening = function () {
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    CAT_LISTENING_ITEMS.forEach((it, idx) => {
      const el = document.getElementById("cat-l-" + idx);
      if (el) catSession.listenAns[idx] = el.value.trim();
    });
    catSession.stage = 3;
    proRenderOb();
  };

  window.ULTRA.submitCatReading = function () {
    CAT_READING_ITEMS.forEach((it, idx) => {
      const el = document.getElementById("cat-r-" + idx);
      if (el) catSession.readAns[idx] = el.value.trim();
    });
    catSession.stage = 4;
    proRenderOb();
  };

  window.ULTRA.submitCatWriting = function () {
    const el = document.getElementById("cat-w-input");
    catSession.writingSample = el ? el.value.trim() : "";
    catSession.stage = 5;
    proRenderOb();
  };

  window.ULTRA.toggleCatMic = function () {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const btn = document.getElementById("catMicBtn");
    const box = document.getElementById("cat-s-input");
    if (!SR) {
      showToast("Trình duyệt này không hỗ trợ thu giọng trực tiếp — bạn hãy gõ câu trả lời vào ô nhé!", "gold");
      return;
    }
    if (catSession.spkRecOn && catSession.spkRecObj) {
      catSession.spkRecOn = false;
      try { catSession.spkRecObj.stop(); } catch (_) {}
      if (btn) { btn.classList.remove("mic-on"); btn.textContent = "🎙️ Thu giọng nói tiếng Anh"; }
      return;
    }
    const rec = new SR();
    rec.lang = typeof currentAccent !== "undefined" && currentAccent === "US" ? "en-US" : "en-GB";
    rec.continuous = true;
    rec.interimResults = true;
    const base = box ? box.value.trim() : "";
    rec.onresult = (e) => {
      const clean = typeof extractCleanTranscript === "function"
        ? extractCleanTranscript(e.results, false)
        : Array.from(e.results).map((r) => r[0].transcript).join(" ");
      if (box) box.value = (base ? base + " " : "") + clean;
    };
    rec.onend = () => {
      catSession.spkRecOn = false;
      if (btn) { btn.classList.remove("mic-on"); btn.textContent = "🎙️ Thu giọng nói tiếng Anh"; }
    };
    catSession.spkRecObj = rec;
    catSession.spkRecOn = true;
    if (btn) { btn.classList.add("mic-on"); btn.textContent = "⏹ Đang nghe... Chạm để dừng"; }
    rec.start();
  };

  function scoreHeuristicWritingOrSpeaking(text, gramCeiling, isSpeaking) {
    const trimmed = (text || "").trim();
    if (!trimmed) return Math.max(3.0, roundIeltsBand(gramCeiling - 1.0));
    const words = trimmed.split(/\s+/).filter(Boolean);
    const wc = words.length;
    const hasComplex = /\b(although|whereas|while|because|which|who|however|moreover|therefore|despite|notwithstanding|albeit)\b/i.test(trimmed);
    const hasC1Lexis = /\b(indispensable|mitigate|exacerbate|ubiquitous|fundamental|significantly|consequently|sustainable|autonomy|cognitive|productive|curiosity)\b/i.test(trimmed);
    const uniqueRatio = new Set(words.map((w) => w.toLowerCase())).size / Math.max(1, wc);

    let score = 3.5;
    if (wc >= 8) score = 4.5;
    if (wc >= 22) score = 5.5;
    if (wc >= 42 && hasComplex) score = 6.5;
    if (wc >= 60 && hasComplex && uniqueRatio > 0.58) score = 7.0;
    if (wc >= 75 && hasComplex && hasC1Lexis) score = 7.5;
    // Blend with adaptive grammar ceiling so a 1-sentence C1 writer or verbose A2 writer is balanced
    const blended = score * 0.65 + gramCeiling * 0.35;
    return Math.min(8.5, Math.max(3.0, roundIeltsBand(blended - (isSpeaking ? 0 : 0))));
  }

  window.ULTRA.finishCatAndEvaluate = async function () {
    if (catSession.spkRecOn && catSession.spkRecObj) {
      try { catSession.spkRecObj.stop(); } catch (_) {}
      catSession.spkRecOn = false;
    }
    const sEl = document.getElementById("cat-s-input");
    catSession.speakingSample = sEl ? sEl.value.trim() : "";

    // 1. Compute Adaptive Grammar/Vocab Ceiling
    const hist = catSession.catHistory;
    let weightedSum = 0;
    if (hist.length) {
      const passedBands = hist.filter((h) => h.ok).map((h) => h.band);
      if (!passedBands.length) weightedSum = 3.0;
      else {
        const maxPassed = Math.max(...passedBands);
        const acc = passedBands.length / hist.length;
        weightedSum = roundIeltsBand(maxPassed * 0.65 + (3.0 + acc * 5.0) * 0.35);
      }
    } else {
      weightedSum = 4.5;
    }

    // 2. Score 3-Tier Listening
    let lPts = 3.0;
    CAT_LISTENING_ITEMS.forEach((it, idx) => {
      const u = (catSession.listenAns[idx] || "").toLowerCase().replace(/[^a-z0-9$\s]/g, "").trim();
      const ok = it.accept.some((a) => u === a.toLowerCase());
      if (ok) lPts = Math.max(lPts + 1.2, it.band);
      else catSession.mistakes.push(it.tag);
    });
    const bandL = Math.min(8.5, Math.max(3.0, roundIeltsBand(lPts * 0.75 + weightedSum * 0.25)));

    // 3. Score 3-Tier Reading
    let rPts = 3.0;
    CAT_READING_ITEMS.forEach((it, idx) => {
      const u = (catSession.readAns[idx] || "").toUpperCase().trim();
      if (u === it.answer) rPts = Math.max(rPts + 1.2, it.band);
      else catSession.mistakes.push(it.tag);
    });
    const bandR = Math.min(8.5, Math.max(3.0, roundIeltsBand(rPts * 0.75 + weightedSum * 0.25)));

    // 4. Initial Heuristic Writing & Speaking
    const bandW = scoreHeuristicWritingOrSpeaking(catSession.writingSample, weightedSum, false);
    const bandS = scoreHeuristicWritingOrSpeaking(catSession.speakingSample, weightedSum, true);

    const uniqueMistakes = [...new Set(catSession.mistakes)].slice(0, 6);
    const weakest = [
      ["Listening", bandL],
      ["Reading", bandR],
      ["Writing", bandW],
      ["Speaking", bandS]
    ].sort((a, b) => a[1] - b[1])[0];

    catSession.computed = {
      L: bandL,
      R: bandR,
      W: bandW,
      S: bandS,
      gramCeiling: weightedSum,
      rootCause: uniqueMistakes.length
        ? `Điểm nghẽn chính ở ${weakest[0]} (${weakest[1].toFixed(1)}) & ${uniqueMistakes.slice(0, 2).join(", ")}`
        : `Ưu tiên nâng tầm ${weakest[0]} (${weakest[1].toFixed(1)}) lên chuẩn học thuật C1/C2`
    };

    catSession.step = 3;
    proRenderOb();

    // 5. If AI is connected, run Deep AI Calibration + Custom 0->8.0 Master Roadmap!
    if (window.ULTRA.isAiConnected()) {
      const aiBox = document.getElementById("catAiRoadmapStream");
      if (aiBox) aiBox.innerHTML = `<div class="muted-xs">🧠 Giám khảo AI đang chấm thực tế câu Writing/Speaking của bạn và thiết kế phác đồ cá nhân hóa lên Band ${catSession.targetBand.toFixed(1)}...</div>`;
      try {
        const prompt = `Bạn là Giám khảo trưởng IELTS 8.5+ kiêm Chuyên gia thiết kế lộ trình cá nhân hóa từ số 0 lên 8.0.
Học viên vừa hoàn thành Bài Test Chẩn Đoán Thích Ứng (CAT) với dữ liệu thực tế:
- Mục tiêu: Band ${catSession.targetBand.toFixed(1)} trong ${catSession.targetDays} ngày (${catSession.dailyHours}h/ngày).
- Trần Ngữ pháp & Từ vựng CAT đo được: ~Band ${weightedSum.toFixed(1)}.
- Kết quả Listening 3 tầng: ~Band ${bandL.toFixed(1)}.
- Kết quả Reading 3 tầng: ~Band ${bandR.toFixed(1)}.
- Các lỗ hổng phát hiện: ${uniqueMistakes.join("; ") || "Chưa có lỗi lớn ở trắc nghiệm"}.
- Mẫu Writing học viên tự viết: "${catSession.writingSample || "(Học viên để trống / chưa tự tin viết)"}"
- Mẫu Speaking học viên trả lời: "${catSession.speakingSample || "(Học viên để trống / chưa tự tin nói)"}"

Hãy trả lời sắc bén, truyền cảm hứng và cực kỳ thực tế bằng tiếng Việt:
1. Nếu học viên có viết/nói, hãy chấm Band Writing và Band Speaking chính xác (ghi dòng đầu tiên đúng định dạng nếu cần tinh chỉnh: [CALIBRATED: W=x.x, S=y.y]).
2. **Chẩn đoán X-Quang trình độ thật hiện tại**: Chỉ rõ học viên đang đứng ở nấc thang nào (CEFR A1/A2/B1/B2/C1), điểm mạnh và 2 "tử huyệt" ngăn cản lên Band ${catSession.targetBand.toFixed(1)}.
3. **Phác đồ 4 Chặng Cá Nhân Hóa (${catSession.targetDays} ngày → Band ${catSession.targetBand.toFixed(1)})**: Chia rõ tỷ lệ thời gian mỗi ngày và đúng công cụ cần dùng ngay trên web này (Tháp Xây Gốc IPA/12 Cấu trúc, SRS, Lò Paraphrase, Dictation/Shadowing, Writing Inline Diff, Full CBT 40 câu).`;

        const full = await streamAI(prompt, (partial) => {
          const cleanView = partial.replace(/\[CALIBRATED:[^\]]*\]/gi, "").trim();
          const el = document.getElementById("catAiRoadmapStream");
          if (el) el.innerHTML = formatMarkdown(cleanView);
        });

        // Parse optional AI band calibration for W and S
        const mW = full.match(/W\s*=\s*([2-9](?:\.[05])?)/i);
        const mS = full.match(/S\s*=\s*([2-9](?:\.[05])?)/i);
        if (mW) catSession.computed.W = parseFloat(mW[1]);
        if (mS) catSession.computed.S = parseFloat(mS[1]);
        catSession.aiDiagReport = full.replace(/\[CALIBRATED:[^\]]*\]/gi, "").trim();
        // Refresh numeric badges without wiping streamed roadmap
        const elW = document.getElementById("catResW");
        const elS = document.getElementById("catResS");
        const elOv = document.getElementById("catResOv");
        if (elW) elW.textContent = catSession.computed.W.toFixed(1);
        if (elS) elS.textContent = catSession.computed.S.toFixed(1);
        if (elOv) {
          const ov = roundIeltsBand((catSession.computed.L + catSession.computed.R + catSession.computed.W + catSession.computed.S) / 4);
          elOv.textContent = `${ov.toFixed(1)} → ${catSession.targetBand.toFixed(1)}`;
        }
      } catch (e) {
        const el = document.getElementById("catAiRoadmapStream");
        if (el) el.innerHTML = `<span class="muted-xs">Đã chấm điểm tức thì bằng thuật toán CAT. Kết nối khóa AI để nhận thêm bản phân tích sâu từng câu viết/nói.</span>`;
      }
    }
  };

  proRenderOb = function () {
    const body = document.getElementById("proObBody");
    const pill = document.getElementById("proObPill");
    if (!body) return;
    if (pill) pill.textContent = `BƯỚC ${catSession.step} / 3 • AI ADAPTIVE 0 → 8.0`;

    if (catSession.step === 1) {
      body.innerHTML = `
        <h2 class="title-lg">Chưa biết trình độ ở đâu? Để AI đo & dẫn bạn tới 8.0</h2>
        <p class="muted-xs">Bài chẩn đoán thích ứng đa tầng (CAT) tự động tăng/giảm độ khó theo từng câu trả lời — phù hợp cả người mất gốc hoàn toàn lẫn người đang kẹt ở 6.0–7.0.</p>
        <div class="card stack-sm">
          <div style="font-weight:700;font-size:13px;">1. Tình trạng hiện tại của bạn</div>
          <div class="stack-sm">
            ${[
              ["unknown", "🧭 Chưa rõ trình độ — muốn AI tự đo chính xác từ số 0"],
              ["beginner", "🌱 Mất gốc / Lâu không dùng tiếng Anh (bắt đầu nhẹ nhàng)"],
              ["stuck", "🚀 Đã biết cơ bản nhưng kẹt Band Writing / Speaking / Bẫy đề"]
            ].map(([k, lbl]) => `<button type="button" class="btn btn-sm ${catSession.bgType === k ? "btn-gold" : ""}" style="justify-content:flex-start;text-align:left;" onclick="ULTRA._setCatBg('${k}')">${lbl}</button>`).join("")}
          </div>

          <div style="font-weight:700;font-size:13px;margin-top:6px;">2. Mục tiêu Band IELTS</div>
          <div class="grid-4">
            ${[6.5, 7.0, 7.5, 8.0].map((b) => `<button type="button" class="btn btn-sm ${catSession.targetBand === b ? "btn-primary" : ""}" onclick="ULTRA._setCatCfg('targetBand',${b})">${b === 8.0 ? "8.0 🎯" : b.toFixed(1)}</button>`).join("")}
          </div>

          <div style="font-weight:700;font-size:13px;margin-top:6px;">3. Lộ trình cam kết & Quỹ thời gian/ngày</div>
          <div class="grid-4">
            ${[90, 120, 150, 180].map((d) => `<button type="button" class="btn btn-sm ${catSession.targetDays === d ? "btn-primary" : ""}" onclick="ULTRA._setCatCfg('targetDays',${d})">${d} ngày</button>`).join("")}
          </div>
          <div class="grid-3">
            ${[1, 2, 3].map((h) => `<button type="button" class="btn btn-sm ${catSession.dailyHours === h ? "btn-jade" : ""}" onclick="ULTRA._setCatCfg('dailyHours',${h})">${h}h+/ngày</button>`).join("")}
          </div>
        </div>
        <div class="stack-sm">
          <button type="button" class="btn btn-gold w-full" onclick="ULTRA._startAdaptiveCat()">⚡ Bắt đầu Chẩn Đoán Thích Ứng 4 Kỹ Năng (5–7 phút) →</button>
          <button type="button" class="btn btn-sm btn-ghost w-full" onclick="ULTRA._openManualSelfSelect()">Tôi đã biết Band của mình — Tự nhập nhanh</button>
        </div>`;
      return;
    }

    if (catSession.step === 2) {
      if (catSession.stage === 1) {
        const q = catSession.curQ;
        const stepNum = catSession.catHistory.length + 1;
        const stairHtml = [1, 2, 3, 4, 5, 6]
          .map((lv) => {
            const cls = lv < catSession.curTier ? "passed" : lv === catSession.curTier ? "current" : "";
            return `<div class="cat-stair-step ${cls}" title="Bậc ${lv}"></div>`;
          })
          .join("");
        body.innerHTML = `
          <div class="card stack-sm">
            <div class="row-between">
              <span class="pill pill-gold mono">CHẶNG 1/5 • THANG NGỮ PHÁP & TỪ VỰNG (${stepNum}/6)</span>
              <span class="pill pill-violet mono">Đang thử: ~Band ${q.band.toFixed(1)}</span>
            </div>
            <div class="cat-stair-track">${stairHtml}</div>
            <div style="font-size:15px;font-weight:800;line-height:1.55;padding:6px 0;">${escapeHtml(q.q)}</div>
            <div class="stack-sm">
              ${q.opts.map((o, idx) => `<button type="button" class="btn cat-opt-btn" onclick="ULTRA.answerCatItem(${idx})"><strong>${String.fromCharCode(65 + idx)}.</strong>&nbsp; ${escapeHtml(o)}</button>`).join("")}
              <button type="button" class="btn btn-sm cat-skip-btn" onclick="ULTRA.answerCatItem(-1)">🤷 Mình chưa biết câu này (Bỏ qua để máy hạ độ khó chuẩn xác)</button>
            </div>
          </div>`;
        return;
      }

      if (catSession.stage === 2) {
        body.innerHTML = `
          <div class="card stack-sm">
            <span class="pill pill-gold mono" style="width:fit-content;">CHẶNG 2/5 • CHẨN ĐOÁN LISTENING 3 TẦNG (4.5 → 8.0)</span>
            <p class="muted-xs">Bấm nghe từng câu (có thể nghe chậm 0.8x). Câu nào không nghe được cứ bỏ trống.</p>
            ${CAT_LISTENING_ITEMS.map((it, idx) => `
              <div class="card-sub stack-sm">
                <div class="row-between">
                  <span class="label-xs text-jade">${it.levelLbl}</span>
                  <div class="row" style="gap:4px;">
                    <button type="button" class="btn btn-xs btn-primary" onclick="speakSentenceNative(${JSON.stringify(it.audio).replace(/"/g, "&quot;")}, false)">▶ Nghe 1.0x</button>
                    <button type="button" class="btn btn-xs" onclick="speakSentenceNative(${JSON.stringify(it.audio).replace(/"/g, "&quot;")}, true)">🐢 0.8x</button>
                  </div>
                </div>
                <div style="font-size:13px;font-weight:700;">${escapeHtml(it.q)}</div>
                ${it.opts
                  ? `<select id="cat-l-${idx}"><option value="">-- Chọn đáp án (hoặc bỏ qua) --</option>${it.opts.map((op) => `<option value="${op.charAt(0)}">${escapeHtml(op)}</option>`).join("")}</select>`
                  : `<input id="cat-l-${idx}" type="text" placeholder="Nhập từ/số bạn nghe được (hoặc bỏ trống)...">`}
              </div>`).join("")}
            <button type="button" class="btn btn-gold w-full" onclick="ULTRA.submitCatListening()">Tiếp: Chặng 3/5 (Reading) →</button>
          </div>`;
        return;
      }

      if (catSession.stage === 3) {
        body.innerHTML = `
          <div class="card stack-sm">
            <span class="pill pill-gold mono" style="width:fit-content;">CHẶNG 3/5 • CHẨN ĐOÁN READING & BẪY TƯ DUY</span>
            ${CAT_READING_ITEMS.map((it, idx) => `
              <div class="card-sub stack-sm">
                <span class="label-xs text-violet">${it.levelLbl}</span>
                <div style="font-size:12.5px;line-height:1.55;padding:8px;background:var(--surface);border-radius:9px;">"${escapeHtml(it.passage)}"</div>
                <div style="font-size:13px;font-weight:700;">${escapeHtml(it.q)}</div>
                <select id="cat-r-${idx}">
                  <option value="">-- Chưa chắc / Bỏ qua --</option>
                  ${it.opts.map((op) => `<option value="${op}">${op}</option>`).join("")}
                </select>
              </div>`).join("")}
            <button type="button" class="btn btn-gold w-full" onclick="ULTRA.submitCatReading()">Tiếp: Chặng 4/5 (Writing Linh Hoạt) →</button>
          </div>`;
        return;
      }

      if (catSession.stage === 4) {
        body.innerHTML = `
          <div class="card stack-sm">
            <span class="pill pill-gold mono" style="width:fit-content;">CHẶNG 4/5 • CHẨN ĐOÁN WRITING (MỌI TRÌNH ĐỘ)</span>
            <div class="card-sub stack-sm">
              <div style="font-size:13px;font-weight:700;">Đề linh hoạt theo sức của bạn:</div>
              <div class="muted-xs">• <strong>Nếu mới học / mất gốc:</strong> Chỉ cần viết 1–2 câu đơn bằng tiếng Anh giới thiệu bản thân hoặc lý do học IELTS.<br>• <strong>Nếu muốn đo Band 5.5 – 8.0+:</strong> Viết 3–5 câu nêu quan điểm: <em>"Should students use Artificial Intelligence tools in daily learning?"</em></div>
            </div>
            <textarea id="cat-w-input" rows="4" placeholder="Viết tự nhiên bằng vốn tiếng Anh hiện tại của bạn (không cần tra từ điển để AI đo chuẩn nhất)...">${escapeHtml(catSession.writingSample)}</textarea>
            <button type="button" class="btn btn-gold w-full" onclick="ULTRA.submitCatWriting()">Tiếp: Chặng 5/5 (Speaking Micro) →</button>
          </div>`;
        return;
      }

      if (catSession.stage === 5) {
        body.innerHTML = `
          <div class="card stack-sm">
            <span class="pill pill-gold mono" style="width:fit-content;">CHẶNG 5/5 • CHẨN ĐOÁN SPEAKING</span>
            <div style="font-size:13.5px;font-weight:700;">Question: "Tell me a little about your daily routine, and what motivates you to reach IELTS ${catSession.targetBand.toFixed(1)}?"</div>
            <button type="button" id="catMicBtn" class="btn btn-crimson w-full" onclick="ULTRA.toggleCatMic()">🎙️ Thu giọng nói tiếng Anh (Speech-to-Text)</button>
            <textarea id="cat-s-input" rows="3" placeholder="Nhấn nút Micro ở trên để nói (hoặc gõ câu trả lời tiếng Anh của bạn tại đây)...">${escapeHtml(catSession.speakingSample)}</textarea>
            <button type="button" class="btn btn-primary w-full" onclick="ULTRA.finishCatAndEvaluate()">✨ Hoàn Tất & Để AI Phân Tích X-Quang 4 Kỹ Năng →</button>
          </div>`;
        return;
      }

      if (catSession.stage === 99) {
        const sc = catSession.computed;
        body.innerHTML = `
          <div class="card stack-sm">
            <div style="font-weight:800;">Tự chỉnh Band hiện tại 4 kỹ năng</div>
            ${[["L", "Listening"], ["R", "Reading"], ["W", "Writing"], ["S", "Speaking"]].map(([k, lbl]) => `
              <div>
                <div class="row-between"><span>${lbl}</span><strong id="cat-man-${k}" class="mono text-gold">${sc[k].toFixed(1)}</strong></div>
                <input type="range" min="2.5" max="8.5" step="0.5" value="${sc[k]}" oninput="ULTRA._setManualBand('${k}', this.value)">
              </div>`).join("")}
            <button type="button" class="btn btn-gold w-full" onclick="ULTRA._finishManualSelect()">Xác Nhận & Tạo Lộ Trình →</button>
          </div>`;
        return;
      }
    }

    // STEP 3: Diagnostic Results + Streamed AI Roadmap
    const sc = catSession.computed;
    const ov = roundIeltsBand((sc.L + sc.R + sc.W + sc.S) / 4);
    body.innerHTML = `
      <div class="card card-gold stack-sm">
        <div class="row-between">
          <div>
            <div class="label-xs text-gold">KẾT QUẢ CHẨN ĐOÁN → ĐÍCH ĐẾN</div>
            <div id="catResOv" class="mono" style="font-size:24px;font-weight:900;color:var(--gold);">${ov.toFixed(1)} → ${catSession.targetBand.toFixed(1)}</div>
          </div>
          <span class="pill pill-jade mono">${catSession.targetDays} ngày • ${catSession.dailyHours}h/ngày</span>
        </div>
        <div class="grid-4">
          <div class="card-sub" style="text-align:center;"><div class="label-xs">Listen</div><div id="catResL" class="mono" style="font-weight:900;font-size:16px;">${sc.L.toFixed(1)}</div></div>
          <div class="card-sub" style="text-align:center;"><div class="label-xs">Read</div><div id="catResR" class="mono" style="font-weight:900;font-size:16px;">${sc.R.toFixed(1)}</div></div>
          <div class="card-sub" style="text-align:center;"><div class="label-xs">Write</div><div id="catResW" class="mono" style="font-weight:900;font-size:16px;">${sc.W.toFixed(1)}</div></div>
          <div class="card-sub" style="text-align:center;"><div class="label-xs">Speak</div><div id="catResS" class="mono" style="font-weight:900;font-size:16px;">${sc.S.toFixed(1)}</div></div>
        </div>
        <div class="muted-xs"><strong>Tử huyệt cần ưu tiên:</strong> ${escapeHtml(sc.rootCause)}</div>
      </div>

      <div class="card stack-sm">
        <div class="row-between">
          <strong class="text-jade" style="font-size:13px;">🧠 Phác Đồ AI Cá Nhân Hóa Từ Band ${ov.toFixed(1)} → ${catSession.targetBand.toFixed(1)}</strong>
        </div>
        <div id="catAiRoadmapStream" class="prose" style="max-height:36dvh;overflow-y:auto;">
          ${catSession.aiDiagReport
            ? formatMarkdown(catSession.aiDiagReport)
            : window.ULTRA.isAiConnected()
              ? `<span class="muted-xs">Đang khởi tạo phác đồ AI...</span>`
              : window.ULTRA.renderConnectAiPrompt("Hiện đã tạo sẵn lộ trình 4 chặng thích ứng ở Tổng Đàn cho bạn!")}
        </div>
      </div>

      <button type="button" class="btn btn-gold w-full" style="font-size:14px;padding:12px;" onclick="proSaveOnboarding()">🚀 Kích Hoạt Phác Đồ Cá Nhân & Bắt Đầu Học Ngay</button>`;
  };

  window.ULTRA._setCatBg = function (bg) {
    catSession.bgType = bg;
    proRenderOb();
  };
  window.ULTRA._setCatCfg = function (k, v) {
    catSession[k] = v;
    proRenderOb();
  };
  window.ULTRA._startAdaptiveCat = function () {
    catSession.step = 2;
    catSession.stage = 1;
    catSession.curTier = catSession.bgType === "beginner" ? 1 : 3;
    catSession.usedIds = [];
    catSession.catHistory = [];
    catSession.curQ = pickCatQuestion(catSession.curTier);
    catSession.usedIds.push(catSession.curQ.id);
    proRenderOb();
  };
  window.ULTRA._openManualSelfSelect = function () {
    catSession.step = 2;
    catSession.stage = 99;
    catSession.computed = {
      L: bands?.L || 4.5,
      R: bands?.R || 4.5,
      W: bands?.W || 4.0,
      S: bands?.S || 4.0,
      gramCeiling: 4.5,
      rootCause: "Tự thiết lập Band khởi điểm — ưu tiên vá kỹ năng thấp nhất"
    };
    proRenderOb();
  };
  window.ULTRA._setManualBand = function (k, val) {
    catSession.computed[k] = parseFloat(val);
    const el = document.getElementById("cat-man-" + k);
    if (el) el.textContent = parseFloat(val).toFixed(1);
  };
  window.ULTRA._finishManualSelect = function () {
    catSession.step = 3;
    proRenderOb();
  };

  // Fixed proSaveOnboarding & proRenderVelocityCard (properly updates bands.L/R/W/S & JSON storage)
  proSaveOnboarding = function () {
    const sc = catSession.computed;
    const newPlan = {
      onboarded: true,
      targetBand: catSession.targetBand,
      targetDays: catSession.targetDays,
      dailyHours: catSession.dailyHours,
      bgType: catSession.bgType,
      startDate: typeof getTodayStr === "function" ? getTodayStr(0) : new Date().toISOString().slice(0, 10),
      mistakes: [...new Set(catSession.mistakes)],
      rootCause: sc.rootCause || "",
      aiRoadmapMd: catSession.aiDiagReport || ""
    };
    window.ULTRA.savePlan(newPlan);

    if (typeof bands === "object" && bands) {
      bands.L = sc.L;
      bands.R = sc.R;
      bands.W = sc.W;
      bands.S = sc.S;
      safeSet(STORAGE_KEYS.BANDS, JSON.stringify(bands));
    }
    if (typeof renderBandHUD === "function") renderBandHUD();
    if (typeof renderCultivationHUD === "function") renderCultivationHUD();
    proCloseOnboarding();
    proRenderVelocityCard();
    if (typeof window.ULTRA.renderDailyGpsCard === "function") window.ULTRA.renderDailyGpsCard();
    showToast(`Đã kích hoạt lộ trình ${newPlan.targetDays} ngày → Band ${newPlan.targetBand.toFixed(1)}!`, "jade");
  };

  proRenderVelocityCard = function () {
    const card = document.getElementById("proVelocityCard");
    if (!card) return;
    const p = window.ULTRA.loadPlan();
    const etaShort = document.getElementById("proEtaShort");
    if (etaShort) etaShort.textContent = `Lộ trình ${p.targetDays} ngày → ${p.targetBand.toFixed(1)}`;
    if (!p.onboarded) {
      card.classList.add("hidden");
      return;
    }
    card.classList.remove("hidden");

    const b = typeof bands === "object" && bands ? bands : { L: 4.5, R: 4.5, W: 4.0, S: 4.0 };
    const cur = roundIeltsBand((b.L + b.R + b.W + b.S) / 4);
    const weak = [
      ["Listening", b.L],
      ["Reading", b.R],
      ["Writing", b.W],
      ["Speaking", b.S]
    ].sort((a, b2) => a[1] - b2[1])[0];

    const start = new Date(p.startDate || getTodayStr(0));
    const elapsed = Math.max(1, Math.floor((Date.now() - start.getTime()) / 86400000) + 1);
    const nextCk = 14 - ((elapsed - 1) % 14);
    const eta = new Date(start.getTime() + p.targetDays * 86400000).toLocaleDateString("vi-VN");

    document.getElementById("proVelSub").textContent =
      `Ngày ${elapsed}/${p.targetDays} (${p.dailyHours}h/ngày) • Đích: ${eta} • Sát hạch sau ${nextCk} ngày`;
    document.getElementById("proWeakBadge").textContent = `Nghẽn: ${weak[0]} (${weak[1].toFixed(1)})`;

    const w = 340, h = 108, pad = 20;
    const minAxis = Math.min(3.0, Math.floor(cur));
    const span = Math.max(2.0, 9.0 - minAxis);
    const yF = (v) => h - pad - ((Math.min(9, Math.max(minAxis, v)) - minAxis) / span) * (h - pad * 2);
    const xE = w - pad;
    const xN = pad + Math.min(1, elapsed / p.targetDays) * (xE - pad);

    document.getElementById("proVelSvg").innerHTML = `
      <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:100%;">
        <line x1="${pad}" y1="${yF(p.targetBand)}" x2="${xE}" y2="${yF(p.targetBand)}" stroke="rgba(34,197,139,0.45)" stroke-dasharray="4 4" stroke-width="1.5"/>
        <path d="M ${pad} ${yF(Math.max(minAxis, cur - 0.1))} Q ${(pad + xE) / 2} ${(yF(cur) + yF(p.targetBand)) / 2 - 10} ${xE} ${yF(p.targetBand)}" fill="none" stroke="#DFB14B" stroke-width="3" stroke-linecap="round"/>
        <circle cx="${xN}" cy="${yF(cur)}" r="5.5" fill="#22C58B"/>
        <text x="${Math.min(xE - 85, xN + 8)}" y="${Math.max(14, yF(cur) + 4)}" fill="currentColor" font-size="11" font-weight="800">Hiện tại ${cur.toFixed(1)}</text>
        <text x="${xE}" y="${Math.max(12, yF(p.targetBand) - 5)}" text-anchor="end" fill="#22C58B" font-size="10.5" font-weight="700">Đích ${p.targetBand.toFixed(1)}</text>
      </svg>`;

    const s1 = Math.round(p.targetDays * 0.28);
    const s2 = Math.round(p.targetDays * 0.62);
    const s3 = Math.round(p.targetDays * 0.85);
    const stagesHtml = [
      [`Chặng 1 (Ngày 1–${s1})`, cur < 5.0 ? `Xây gốc 44 IPA + 12 Cấu trúc câu cốt lõi + 600 từ SRS` : `Chuẩn hóa Paraphrase & vá điểm nghẽn ${weak[0]} (${weak[1].toFixed(1)})`],
      [`Chặng 2 (Ngày ${s1 + 1}–${s2})`, `Luyện bẫy Cambridge (TFNG, Distractors) + Writing 5 bước Inline Diff`],
      [`Chặng 3 (Ngày ${s2 + 1}–${s3})`, `Nâng cấp từ vựng C1/C2, Speaking Part 2–3 Natural Upgrade & Sổ Nợ 80/20`],
      [`Chặng 4 (Ngày ${s3 + 1}–${p.targetDays})`, `Full Đề CBT 40 câu bấm giờ thật & Giám khảo máu lạnh chốt Band ${p.targetBand.toFixed(1)}`]
    ].map(([t, d]) => `<div style="padding:8px 10px;border-radius:10px;background:var(--surface-2);font-size:12px;"><strong>${t}:</strong> <span class="muted-xs">${d}</span></div>`).join("");

    const aiPlanToggle = p.aiRoadmapMd
      ? `<details class="card-sub" style="margin-top:4px;"><summary style="cursor:pointer;font-size:12px;font-weight:800;color:var(--gold);">📜 Xem Phác Đồ AI Cá Nhân Hóa Đã Lưu</summary><div class="prose" style="margin-top:8px;">${formatMarkdown(p.aiRoadmapMd)}</div></details>`
      : "";

    document.getElementById("proRoadmapStages").innerHTML = stagesHtml + aiPlanToggle;
  };

  // -------------------------------------------------------------------------
  // B. FOUNDATION TOWER MODAL (THÁP XÂY GỐC 0 -> 8.0: 44 IPA • 12 GRAMMAR • AI THOUGHT FORGER)
  // -------------------------------------------------------------------------
  const IPA_DATA = [
    { sym: "/iː/", ex: "sheep", tip: "Căng khóe miệng như đang cười nhẹ, ngân dài âm i.", trap: false },
    { sym: "/ɪ/", ex: "ship", tip: "Thả lỏng môi, phát âm ngắn và dứt khoát giữa i và ê (cực hay nhầm với /iː/).", trap: true },
    { sym: "/æ/", ex: "cat", tip: "Mở rộng miệng cả chiều dọc lẫn ngang (âm a bẹt đặc trưng giữa a và e).", trap: true },
    { sym: "/ɜː/", ex: "bird", tip: "Môi hơi tròn nhẹ, cong lưỡi nhẹ (US) hoặc thả phẳng ngân dài âm ơ sâu (UK).", trap: true },
    { sym: "/ə/", ex: "teacher", tip: "Âm Schwa quan trọng số 1 để nói tự nhiên: thả lỏng hoàn toàn môi lưỡi, đọc lướt cực nhẹ.", trap: false },
    { sym: "/ɑː/", ex: "car", tip: "Hạ thấp hàm dưới, mở rộng khoang miệng, ngân âm a sâu từ cuống họng.", trap: false },
    { sym: "/ɔː/", ex: "law", tip: "Tròn môi đẩy nhẹ về trước, ngân dài âm o sâu.", trap: false },
    { sym: "/uː/", ex: "food", tip: "Chu tròn môi nhỏ, ngân dài âm u.", trap: false },
    { sym: "/eɪ/", ex: "face", tip: "Trượt mượt từ /e/ sang /ɪ/, không đọc thành 'ây' cứng của tiếng Việt.", trap: false },
    { sym: "/aɪ/", ex: "price", tip: "Mở rộng âm /a/ rồi khép dần lên /ɪ/.", trap: false },
    { sym: "/əʊ/", ex: "goat", tip: "Bắt đầu từ âm ơ nhẹ /ə/ rồi thu tròn môi sang /ʊ/.", trap: false },
    { sym: "/aʊ/", ex: "mouth", tip: "Mở khẩu hình /a/ rồi chu môi sang /ʊ/.", trap: false },
    { sym: "/θ/", ex: "think", tip: "TỬ HUYỆT NGƯỜI VIỆT: Đặt nhẹ đầu lưỡi giữa hai hàm răng, thổi luồng hơi không rung dây thanh (KHÔNG đọc thành 'thờ' tiếng Việt!).", trap: true },
    { sym: "/ð/", ex: "although", tip: "Đặt đầu lưỡi giữa hai răng giống /θ/ nhưng RUNG cổ họng (thử đặt tay lên cổ khi đọc 'this, although').", trap: true },
    { sym: "/ʃ/", ex: "she", tip: "Chu nhẹ môi về trước như ra hiệu 'suỵt!', đẩy hơi mạnh tạo tiếng xì dày.", trap: true },
    { sym: "/ʒ/", ex: "measure", tip: "Khẩu hình chu môi y hệt /ʃ/ nhưng rung dây thanh quản ở cổ.", trap: true },
    { sym: "/tʃ/", ex: "future", tip: "Chu môi bật hơi dứt khoát (khác 'ch' tiếng Việt ở độ bật hơi và tròn môi).", trap: true },
    { sym: "/dʒ/", ex: "judge", tip: "Khẩu hình giống /tʃ/ nhưng có rung dây thanh quản.", trap: true },
    { sym: "/l/ cuối", ex: "school", tip: "Dark L cuối từ: chạm đầu lưỡi lên chân răng cửa trên để âm vang đầy, không nuốt mất âm cuối.", trap: true },
    { sym: "-s/-z", ex: "changes", tip: "Âm cuối số nhiều/chia động từ: /s/ sau p,t,k,f,θ; /ɪz/ sau s,z,ʃ,ʒ,tʃ,dʒ; còn lại rung /z/.", trap: true },
    { sym: "-ed", ex: "decided", tip: "Đuôi quá khứ -ed: đọc /ɪd/ sau t,d; đọc /t/ sau âm vô thanh; đọc /d/ sau âm hữu thanh.", trap: true }
  ];

  const GOLDEN_GRAMMAR_LADDERS = [
    {
      id: "gl1",
      title: "1. Khung Câu Đơn Chuẩn Xác → Mở Rộng Cụm Giới Từ (Xóa lỗi mất gốc)",
      rule: "S + V (chia đúng thì/số ít-nhiều) + O + Cụm bối cảnh (in contemporary cities / over the past decade)",
      b4: "Many people use smartphones every day.",
      b65: "A growing number of citizens rely on smartphones for daily communication.",
      b8: "Smartphones have become an indispensable fixture of daily communication across modern demographics."
    },
    {
      id: "gl2",
      title: "2. Mệnh Đề Quan Hệ Không Xác Định (, which + V số ít)",
      rule: "Mệnh đề chính, which + V(s/es) + hệ quả — bình luận cả ý phía trước để ăn điểm GRA 7.5+.",
      b4: "People work too much. This makes them stressed.",
      b65: "Employees often work overtime, and this causes high stress.",
      b8: "Employees increasingly work extended hours, which erodes their mental well-being and family cohesion."
    },
    {
      id: "gl3",
      title: "3. Cấu Trúc Nhượng Bộ Học Thuật (Although / Whereas / Notwithstanding)",
      rule: "While / Whereas + Quan điểm đối lập, Quan điểm chính của bạn (tạo lập luận khách quan Band 8.0).",
      b4: "AI is useful, but human teachers are still needed.",
      b65: "Although AI tools are helpful, human teachers cannot be replaced.",
      b8: "Notwithstanding the efficiency of automated tutors, human educators remain irreplaceable for fostering empathy."
    },
    {
      id: "gl4",
      title: "4. Mệnh Đề Phân Từ Rút Gọn (V-ing / V3/ed, S + V)",
      rule: "Faced with + Danh từ / Driven by + Danh từ, Chủ ngữ + Động từ chính.",
      b4: "Because cities face heavy traffic, they build subways.",
      b65: "When governments face severe congestion, they invest in metro lines.",
      b8: "Confronted with crippling gridlock, municipal authorities are prioritizing underground rail networks."
    },
    {
      id: "gl5",
      title: "5. Danh Từ Hóa Học Thuật (Nominalization — Bí quyết văn phong C1/C2)",
      rule: "Biến 'People consume too much fast food' → 'The excessive consumption of ultra-processed food...'",
      b4: "Because technology develops fast, many old jobs disappear.",
      b65: "Rapid technological growth causes traditional jobs to disappear.",
      b8: "The rapid proliferation of algorithmic automation has accelerated the obsolescence of routine clerical roles."
    },
    {
      id: "gl6",
      title: "6. Đảo Ngữ Nhấn Mạnh (Not only + Trợ động từ + S + V, but... also)",
      rule: "Dùng đúng 1 lần trong bài Essay hoặc Speaking Part 3 để phô diễn đỉnh cao ngữ pháp C1/C2.",
      b4: "Green parks clean the air and also help people relax.",
      b65: "Urban parks both improve air quality and reduce stress for residents.",
      b8: "Not only do urban green corridors purify ambient air, but they also bolster psychological resilience."
    },
    {
      id: "gl7",
      title: "7. Đảo Ngữ Câu Điều Kiện Giả Định (Were S to V / Had S + V3)",
      rule: "Were governments to subsidize X, Y would... (Giả định chính sách cực sang cho Writing Task 2).",
      b4: "If the government banned cars, air pollution would drop.",
      b65: "If authorities restricted private cars, air quality would improve.",
      b8: "Were municipal authorities to subsidize electric transit, urban carbon emissions would plummet."
    },
    {
      id: "gl8",
      title: "8. Ngôn Ngữ Thận Trọng Học Thuật (Hedging — Tránh vơ đũa cả nắm)",
      rule: "Thay 'will destroy / all people' bằng 'tend to undermine / can disproportionately affect'.",
      b4: "Social media destroys teenagers' attention.",
      b65: "Social media often harms teenagers' ability to concentrate.",
      b8: "Algorithmic video feeds tend to fragment adolescents' sustained attention spans."
    },
    {
      id: "gl9",
      title: "9. Câu Chẻ Nhấn Mạnh Nguyên Nhân Cốt Lõi (It is X that + V)",
      rule: "It is [nguyên nhân gốc rễ] rather than [nguyên nhân bề nổi] that drives...",
      b4: "Lack of practice makes learners fail Speaking.",
      b65: "Lack of daily practice is the main reason why learners struggle with fluency.",
      b8: "It is inconsistent active recall, rather than a lack of intelligence, that impedes spoken fluency."
    },
    {
      id: "gl10",
      title: "10. Cấu Trúc Mô Tả Xu Hướng & So Sánh Gấp Bội (Writing Task 1)",
      rule: "X experienced a near-threefold surge to..., overtaking Y in [year], whereas Z plummeted.",
      b4: "Solar power went up a lot from 10% to 32%, while coal went down.",
      b65: "Solar power increased sharply from 10% to 32%, whereas coal declined.",
      b8: "Solar generation witnessed a more than threefold surge from 10% to 32%, eclipsing coal by 2020."
    },
    {
      id: "gl11",
      title: "11. Chuỗi Nhân – Quả Mạch Lạc (..., thereby + V-ing)",
      rule: "S + V, thereby + V-ing (nối hành động và hệ quả trực tiếp trong 1 câu mượt mà).",
      b4: "Companies allow remote work, and so workers save commuting time.",
      b65: "Firms adopt remote work, which helps staff save commuting hours.",
      b8: "Corporations increasingly embrace hybrid schedules, thereby reclaiming billions of unproductive commuting hours."
    },
    {
      id: "gl12",
      title: "12. Cấu Trúc Kép Mở Rộng Speaking Part 3 (Granted, X..., yet Y...)",
      rule: "Thừa nhận mặt trái trước (Granted, ...), rồi phản biện sắc bén (yet / nonetheless...) như người bản xứ.",
      b4: "Online courses are cheap, but students easily give up.",
      b65: "It is true that online courses are affordable, yet completion rates are low.",
      b8: "Granted, digital courses democratize access to lectures, yet without peer accountability, completion rates remain dismal."
    }
  ];

  let activeFndTab = "ipa";
  let selectedIpaIdx = 12; // /θ/ default
  let selectedLadderIdx = 0;

  function ensureFoundationModalExists() {
    if (document.getElementById("ultraFoundationModal")) return;
    const modal = document.createElement("div");
    modal.id = "ultraFoundationModal";
    modal.className = "hidden modal-backdrop";
    modal.onclick = (e) => {
      if (e.target === modal) modal.classList.add("hidden");
    };
    modal.innerHTML = `
      <div class="modal-card stack" onclick="event.stopPropagation()">
        <div class="row-between" style="border-bottom:1px solid var(--border);padding-bottom:10px;">
          <div>
            <span class="pill pill-gold mono">FOUNDATION → BAND 8.0 ACCELERATOR</span>
            <h3 class="title-sm" style="margin-top:4px;">🏗️ Tháp Xây Gốc 0 → 8.0 (IPA • 12 Cấu Trúc Vàng • Lò Đúc Ý AI)</h3>
          </div>
          <button type="button" class="btn btn-icon" onclick="document.getElementById('ultraFoundationModal').classList.add('hidden')">✕</button>
        </div>

        <div class="segment">
          <button type="button" id="fnd-tab-ipa" class="seg-btn active" onclick="ULTRA.switchFoundationTab('ipa')">🗣️ 44 Âm IPA</button>
          <button type="button" id="fnd-tab-gram" class="seg-btn" onclick="ULTRA.switchFoundationTab('gram')">📐 12 Bậc Ngữ Pháp</button>
          <button type="button" id="fnd-tab-forger" class="seg-btn" onclick="ULTRA.switchFoundationTab('forger')">✨ Dịch Ý → Band 8.0</button>
        </div>

        <div id="ultraFoundationBody" class="stack-sm"></div>
      </div>`;
    document.body.appendChild(modal);
  }

  window.ULTRA.openFoundationModal = function (tab = "ipa") {
    ensureFoundationModalExists();
    activeFndTab = tab;
    document.getElementById("ultraFoundationModal").classList.remove("hidden");
    window.ULTRA.switchFoundationTab(tab);
  };

  window.ULTRA.switchFoundationTab = function (tab) {
    activeFndTab = tab;
    ["ipa", "gram", "forger"].forEach((k) => {
      document.getElementById("fnd-tab-" + k)?.classList.toggle("active", k === tab);
    });
    renderFoundationBody();
  };

  function renderFoundationBody() {
    const box = document.getElementById("ultraFoundationBody");
    if (!box) return;

    if (activeFndTab === "ipa") {
      const cur = IPA_DATA[selectedIpaIdx] || IPA_DATA[0];
      box.innerHTML = `
        <div class="muted-xs">Viền đỏ là <strong>âm tử huyệt người Việt hay phát âm sai nhất</strong> khiến mất điểm Pronunciation & không bắt được từ khi nghe nối âm.</div>
        <div class="ipa-grid">
          ${IPA_DATA.map((it, i) => `
            <div class="ipa-tile ${it.trap ? "trap-vn" : ""} ${i === selectedIpaIdx ? "active" : ""}" onclick="ULTRA._pickIpa(${i})">
              <div class="ipa-sym">${escapeHtml(it.sym)}</div>
              <div class="ipa-ex">${escapeHtml(it.ex)}</div>
            </div>`).join("")}
        </div>
        <div class="card-sub stack-sm" style="border-color:rgba(223,177,75,0.4);">
          <div class="row-between">
            <div>
              <strong class="mono text-gold" style="font-size:20px;">${escapeHtml(cur.sym)}</strong>
              <span style="font-size:14px;font-weight:800;margin-left:8px;">Mẫu: "${escapeHtml(cur.ex)}"</span>
            </div>
            <div class="row" style="gap:5px;">
              <button type="button" class="btn btn-xs btn-primary" onclick="playNativeWord('${cur.ex}','UK')">🔊 UK</button>
              <button type="button" class="btn btn-xs" onclick="playNativeWord('${cur.ex}','US')">🔊 US</button>
              <button type="button" id="ipaMicTestBtn" class="btn btn-xs btn-jade" onclick="ULTRA._testIpaMic('${cur.ex}')">🎙️ Đọc thử</button>
            </div>
          </div>
          <div style="font-size:12.5px;line-height:1.5;"><strong>Khẩu hình chuẩn:</strong> ${escapeHtml(cur.tip)}</div>
          <button type="button" class="btn btn-xs btn-violet w-full" onclick="ULTRA._askAiIpaDrill()">✨ AI Tạo 5 Từ Minimal Pairs & Mẹo Luyện Âm ${escapeHtml(cur.sym)}</button>
          <div id="ipaAiOut" class="prose"></div>
        </div>`;
      return;
    }

    if (activeFndTab === "gram") {
      const g = GOLDEN_GRAMMAR_LADDERS[selectedLadderIdx] || GOLDEN_GRAMMAR_LADDERS[0];
      box.innerHTML = `
        <select onchange="ULTRA._pickLadder(this.value)">
          ${GOLDEN_GRAMMAR_LADDERS.map((it, idx) => `<option value="${idx}" ${idx === selectedLadderIdx ? "selected" : ""}>${escapeHtml(it.title)}</option>`).join("")}
        </select>
        <div class="grammar-ladder-card stack-sm">
          <div style="font-size:12.5px;"><strong>Công thức cốt lõi:</strong> <span class="text-gold">${escapeHtml(g.rule)}</span></div>
          <div class="ladder-tier ladder-b4"><span class="label-xs">Band 4.0–5.0 (Câu cơ bản):</span><br>${escapeHtml(g.b4)}</div>
          <div class="ladder-tier ladder-b65"><span class="label-xs text-gold">Band 6.5 (Mượt & Đúng chuẩn):</span><br>${escapeHtml(g.b65)}</div>
          <div class="ladder-tier ladder-b8">
            <div class="row-between"><span class="label-xs text-jade">Band 8.0+ (Học thuật C1/C2):</span><button type="button" class="btn btn-xs" onclick="speakSentenceNative(${JSON.stringify(g.b8).replace(/"/g, "&quot;")})">🔊 Nghe</button></div>
            <strong>${escapeHtml(g.b8)}</strong>
          </div>
        </div>
        <div class="card-sub stack-sm">
          <span class="label-xs text-gold">✍️ Tự đặt 1 câu áp dụng cấu trúc trên để AI chấm tại chỗ (+25 EXP)</span>
          <textarea id="gramPracticeInput" rows="2" placeholder="Viết 1 câu tiếng Anh áp dụng cấu trúc này..."></textarea>
          <button type="button" id="gramCheckBtn" class="btn btn-sm btn-gold w-full" onclick="ULTRA._gradeGrammarLadder()">✨ AI Chấm Cấu Trúc & Nâng Cấp Chuẩn 8.0</button>
          <div id="gramPracticeOut" class="prose"></div>
        </div>`;
      return;
    }

    // Tab 3: Thought-to-Band-8 Forger (Vietnamese / Simple English -> Band 5.5 -> 7.0 -> 8.0+)
    box.innerHTML = `
      <div class="card-sub stack-sm">
        <div style="font-size:13px;font-weight:800;">Lò Chuyển Hóa Ý Tưởng (Tiếng Việt / Câu Vỡ Lòng → 3 Nấc Thang Band 5.5 • 7.0 • 8.0+)</div>
        <div class="muted-xs">Dành cho lúc bạn có ý rất hay trong đầu nhưng chưa biết diễn đạt tiếng Anh sao cho tự nhiên hoặc học thuật!</div>
        <select id="forgerStyleSelect">
          <option value="Writing Task 2 Academic (Trang trọng, học thuật C1/C2)">Phong cách: Writing Task 2 Học thuật</option>
          <option value="Speaking Part 2 & 3 Natural Idiomatic (Tự nhiên như người bản xứ 8.0+)">Phong cách: Speaking Tự nhiên Bản xứ</option>
          <option value="Writing Task 1 Data/Process Report (Khách quan, cô đọng số liệu)">Phong cách: Writing Task 1 Báo cáo số liệu</option>
        </select>
        <textarea id="forgerRawInput" rows="3" placeholder="Nhập ý bằng tiếng Việt HOẶC tiếng Anh đơn giản (vd: Nhiều sinh viên ra trường bị thất nghiệp vì trường đại học dạy quá nhiều lý thuyết mà thiếu thực hành)..."></textarea>
        <button type="button" id="forgerRunBtn" class="btn btn-violet w-full" onclick="ULTRA._runThoughtForger()">✨ Đúc Thành 3 Bậc Câu (Band 5.5 → 7.0 → 8.0+) (+20 EXP)</button>
        <div id="forgerOutBox" class="prose"></div>
      </div>`;
  }

  window.ULTRA._pickIpa = function (idx) {
    selectedIpaIdx = idx;
    renderFoundationBody();
    playNativeWord(IPA_DATA[idx].ex, typeof currentAccent !== "undefined" ? currentAccent : "UK");
  };

  window.ULTRA._testIpaMic = function (targetWord) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const out = document.getElementById("ipaAiOut");
    if (!SR) {
      showToast("Trình duyệt không hỗ trợ Micro SpeechRecognition.", "crimson");
      return;
    }
    const rec = new SR();
    rec.lang = typeof currentAccent !== "undefined" && currentAccent === "US" ? "en-US" : "en-GB";
    if (out) out.innerHTML = `<span class="text-gold">🎙️ Hãy đọc to từ <strong>"${escapeHtml(targetWord)}"</strong>...</span>`;
    rec.onresult = (e) => {
      const heard = (e.results[0]?.[0]?.transcript || "").trim();
      const sim = typeof wordSimilarityPct === "function" ? wordSimilarityPct(targetWord, heard) : 80;
      if (out) {
        out.innerHTML = `<div class="card-sub"><strong class="${sim >= 80 ? "text-jade" : "text-gold"}">Độ khớp phát âm: ${sim}%</strong> • Máy nghe được: "${escapeHtml(heard)}"</div>`;
      }
      if (sim >= 80 && typeof gainExp === "function") gainExp(12, `Phát âm chuẩn ${targetWord}`, 5);
    };
    rec.onerror = () => {
      if (out) out.innerHTML = `<span class="muted-xs">Chưa nghe rõ, hãy bấm 🎙️ Đọc thử lại nhé.</span>`;
    };
    rec.start();
  };

  window.ULTRA._askAiIpaDrill = async function () {
    const cur = IPA_DATA[selectedIpaIdx];
    const out = document.getElementById("ipaAiOut");
    if (!out) return;
    if (!window.ULTRA.isAiConnected()) {
      out.innerHTML = window.ULTRA.renderConnectAiPrompt();
      return;
    }
    out.innerHTML = `<span class="muted-xs">AI đang soạn bài luyện cặp âm dễ nhầm (Minimal Pairs)...</span>`;
    try {
      await streamAI(
        `Hướng dẫn người Việt phát âm chuẩn âm IPA ${cur.sym} (từ mẫu: ${cur.ex}). Đưa 4 cặp từ Minimal Pairs cực dễ nhầm trong IELTS Listening/Speaking, chỉ rõ lỗi người Việt hay mắc và 1 câu tongue-twister ngắn để luyện miệng. Ngắn gọn, súc tích.`,
        (txt) => { out.innerHTML = formatMarkdown(txt); }
      );
    } catch (e) {
      out.innerHTML = `<span class="text-crimson">${escapeHtml(e.message)}</span>`;
    }
  };

  window.ULTRA._pickLadder = function (idx) {
    selectedLadderIdx = Number(idx) || 0;
    renderFoundationBody();
  };

  window.ULTRA._gradeGrammarLadder = async function () {
    const g = GOLDEN_GRAMMAR_LADDERS[selectedLadderIdx];
    const inp = document.getElementById("gramPracticeInput");
    const out = document.getElementById("gramPracticeOut");
    const sent = (inp?.value || "").trim();
    if (!sent) {
      showToast("Hãy viết 1 câu thực hành trước!", "crimson");
      return;
    }
    if (!window.ULTRA.isAiConnected()) {
      out.innerHTML = window.ULTRA.renderConnectAiPrompt();
      return;
    }
    out.innerHTML = `<span class="muted-xs">AI đang kiểm tra cấu trúc "${escapeHtml(g.title)}"...</span>`;
    try {
      await streamAI(
        `Học viên đang luyện cấu trúc "${g.title}" (Công thức: ${g.rule}). Câu học viên viết: "${sent}".
Hãy chấm ngắn gọn bằng tiếng Việt:
1. Đã áp dụng đúng cấu trúc chưa & chỉ rõ bất kỳ lỗi ngữ pháp/từ vựng nào.
2. Viết bản chỉnh sửa hoàn hảo chuẩn Band 8.0+ giữ nguyên ý của học viên.`,
        (txt) => { out.innerHTML = formatMarkdown(txt); }
      );
      if (typeof gainExp === "function") gainExp(25, "Luyện Tháp Ngữ Pháp 8.0", 12);
    } catch (e) {
      out.innerHTML = `<span class="text-crimson">${escapeHtml(e.message)}</span>`;
    }
  };

  window.ULTRA._runThoughtForger = async function () {
    const raw = (document.getElementById("forgerRawInput")?.value || "").trim();
    const style = document.getElementById("forgerStyleSelect")?.value || "Writing Task 2 Academic";
    const out = document.getElementById("forgerOutBox");
    if (!raw) {
      showToast("Nhập ý tưởng tiếng Việt hoặc câu tiếng Anh đơn giản vào ô trước!", "crimson");
      return;
    }
    if (!window.ULTRA.isAiConnected()) {
      out.innerHTML = window.ULTRA.renderConnectAiPrompt();
      return;
    }
    out.innerHTML = `<span class="muted-xs">AI đang đúc ý tưởng của bạn thành 3 bậc Band 5.5 → 7.0 → 8.0+...</span>`;
    try {
      await streamAI(
        `Học viên muốn diễn đạt ý sau sang tiếng Anh theo phong cách "${style}":
"${raw}"

Hãy trình bày rõ ràng bằng tiếng Việt + tiếng Anh:
1. **Bậc 1 — Band 5.5 (Đúng ngữ pháp cốt lõi, dễ nhớ):** [Câu tiếng Anh]
2. **Bậc 2 — Band 7.0 (Mượt mà, có liên từ & collocation B2):** [Câu tiếng Anh]
3. **Bậc 3 — Band 8.0+ (Đỉnh cao C1/C2 ăn điểm tuyệt đối):** [Câu tiếng Anh]
4. **3 Cụm từ đắt giá nhất vừa dùng:** Giải nghĩa ngắn + IPA để học viên học thuộc ngay.`,
        (txt) => { out.innerHTML = formatMarkdown(txt); }
      );
      if (typeof gainExp === "function") gainExp(20, "Đúc Ý Tưởng Band 8.0", 10);
    } catch (e) {
      out.innerHTML = `<span class="text-crimson">${escapeHtml(e.message)}</span>`;
    }
  };
})();

/* ==========================================================================
   Layer 3: Autonomous Daily AI GPS, Real AI Writing 5-Step Inline Diff,
            Real AI Speaking Coach -> Shadowing Bridge, Context-Aware AI
            Study Buddy, CBT AI Contextual Dictionary (Key T -> SRS), and
            40Q CBT Post-Exam AI X-Ray Autopsy
   ========================================================================== */

(function initUltraDeepAiIntegrations() {
  "use strict";

  // -------------------------------------------------------------------------
  // 1. AUTONOMOUS DAILY AI MISSION DIRECTOR ("HÔM NAY HỌC GÌ ĐỂ LÊN 8.0?")
  // -------------------------------------------------------------------------
  function computeAdaptiveMissions() {
    const b = typeof bands === "object" && bands ? bands : { L: 4.0, R: 4.0, W: 3.5, S: 3.5 };
    const ov = roundIeltsBand((b.L + b.R + b.W + b.S) / 4);
    const dueCount = typeof getDueSrsWords === "function" ? getDueSrsWords().length : 0;
    const errCount = typeof errorVault !== "undefined" && Array.isArray(errorVault) ? errorVault.length : 0;
    const sorted = [
      { k: "L", name: "Listening", val: b.L },
      { k: "R", name: "Reading", val: b.R },
      { k: "W", name: "Writing", val: b.W },
      { k: "S", name: "Speaking", val: b.S }
    ].sort((x, y) => x.val - y.val);
    const weakest = sorted[0];

    let phaseTitle = "";
    let phaseTip = "";
    if (ov < 4.5) {
      phaseTitle = "Giai Đoạn 1: Xây Móng Sinh Tồn (Band 0 → 4.5)";
      phaseTip = "Ưu tiên chuẩn hóa 44 âm IPA, 12 khung câu đơn-phức & từ vựng cốt lõi trước khi giải đề dài.";
    } else if (ov < 6.0) {
      phaseTitle = "Giai Đoạn 2: Phá Kén Câu Phức & Bắt Bẫy Đề (Band 4.5 → 6.0)";
      phaseTip = "Tập trung nối âm Dictation, quét từ đồng nghĩa TFNG và mở rộng câu Band 6.5.";
    } else if (ov < 7.5) {
      phaseTitle = "Giai Đoạn 3: Bứt Tốc Học Thuật C1 (Band 6.0 → 7.5)";
      phaseTip = "Tối ưu Collocations C1, sửa bài Writing Inline Diff và luyện phản biện Speaking Part 3.";
    } else {
      phaseTitle = "Giai Đoạn 4: Đạp Thiên Chốt Đích 8.0+ (Band 7.5 → 8.5)";
      phaseTip = "Luyện Full Đề CBT 40 câu dưới áp lực giờ thật + chế độ Giám Khảo Máu Lạnh.";
    }

    const missions = [];
    if (ov < 5.0) {
      missions.push({
        title: "Xây gốc: Luyện 3 âm IPA tử huyệt & 1 bậc Ngữ pháp vàng",
        sub: "Nền tảng bắt buộc để không mất điểm oan ở Nghe, Nói, Viết",
        btn: "Mở Tháp Xây Gốc",
        run: "ULTRA.openFoundationModal('ipa')"
      });
    } else {
      missions.push({
        title: `Khóa trí nhớ SRS: Ôn ${Math.max(5, dueCount)} thẻ từ & tự đặt câu với AI`,
        sub: dueCount ? `Đang có ${dueCount} từ đến hạn ôn ngắt quãng hôm nay` : "Nạp thêm 1 bộ từ C1 mới qua AI Topic Forge",
        btn: "Ôn SRS",
        run: "jumpToDueFlashcards()"
      });
    }

    // Mission 2 targets the #1 weakest skill dynamically
    if (weakest.k === "W") {
      missions.push({
        title: `Kéo Writing (${weakest.val.toFixed(1)}): Luyện Paraphrase 8.0 hoặc Chấm Inline Diff`,
        sub: ov < 5.5 ? "Đúc ý Việt → Anh 3 bậc để hết sợ viết câu dài" : "Viết 1 đoạn Task 2 & bấm AI Sửa Từng Câu Inline Diff",
        btn: "Vào Luyện Viết",
        run: ov < 5.5 ? "ULTRA.openFoundationModal('forger')" : "switchMainTab('writing');switchSubTab('write','compose')"
      });
    } else if (weakest.k === "S") {
      missions.push({
        title: `Kéo Speaking (${weakest.val.toFixed(1)}): Shadowing nhịp C1 + Thu âm Natural Upgrade`,
        sub: "Đo WPM, lọc từ đệm (uhm/like) và nhại lại chính câu trả lời Band 8.0 của bạn",
        btn: "Luyện Nói AI",
        run: "switchMainTab('speaking');switchSubTab('spk','partner')"
      });
    } else if (weakest.k === "L") {
      missions.push({
        title: `Kéo Listening (${weakest.val.toFixed(1)}): Nghe chép chính tả soi Diff & Bẫy đổi ý`,
        sub: "Bắt trọn âm cuối -s/-ed và bẫy tự sửa thông tin của Cambridge",
        btn: "Luyện Nghe",
        run: "switchMainTab('speaking');switchSubTab('spk','dictation')"
      });
    } else {
      missions.push({
        title: `Kéo Reading (${weakest.val.toFixed(1)}): Luyện Passage CBT & Bẫy FALSE vs NOT GIVEN`,
        sub: "Bôi đen từ mới bấm phím T để AI giải nghĩa theo ngữ cảnh & lưu vào SRS",
        btn: "Luyện Đọc",
        run: "switchMainTab('exam');switchSubTab('exam','cambridge')"
      });
    }

    // Mission 3 targets Error Vault 80/20 or Full CBT Test
    if (errCount > 0) {
      missions.push({
        title: `Quy tắc 80/20: Trảm ${errCount} lỗi sai tồn đọng trong Sổ Nợ`,
        sub: "Biến điểm mù từng sai thành bài tập thực chiến để không bao giờ mất điểm lại",
        btn: "AI Trảm Lỗi",
        run: "switchMainTab('roadmap');switchSubTab('home','calendar');runErrorVaultDrill()"
      });
    } else {
      missions.push({
        title: "Thực chiến Phòng Thi CBT: Làm 1 Section bấm giờ chuẩn thi thật",
        sub: "Làm quen áp lực đồng hồ đỏ & mổ xẻ bẫy với AI sau khi nộp bài",
        btn: "Phòng Thi CBT",
        run: "switchMainTab('exam');switchSubTab('exam','cambridge')"
      });
    }

    return { ov, weakest, phaseTitle, phaseTip, missions };
  }

  window.ULTRA.renderDailyGpsCard = function () {
    const host = document.getElementById("panel-home-cultivate");
    if (!host) return;
    let card = document.getElementById("ultraGpsCard");
    if (!card) {
      card = document.createElement("div");
      card.id = "ultraGpsCard";
      card.className = "ultra-gps-card stack-sm";
      const sprintBar = host.querySelector(".pro-sprint-bar");
      if (sprintBar) sprintBar.insertAdjacentElement("afterend", card);
      else host.insertAdjacentElement("afterbegin", card);
    }

    const plan = window.ULTRA.loadPlan();
    const info = computeAdaptiveMissions();

    card.innerHTML = `
      <div class="row-between">
        <div class="row" style="gap:6px;">
          <span class="pill pill-gold mono">🧭 AI ĐIỀU PHỐI HÔM NAY</span>
          <span class="pill pill-jade mono">Band ${info.ov.toFixed(1)} → ${plan.targetBand.toFixed(1)}</span>
        </div>
        <button type="button" class="btn btn-xs btn-ghost" onclick="proOpenOnboarding(true)" title="Chẩn đoán lại trình độ">🎯 Đo lại trình độ</button>
      </div>

      <div class="ultra-phase-banner">
        <div style="min-width:0;">
          <div style="font-size:12.5px;font-weight:800;color:var(--gold);">${escapeHtml(info.phaseTitle)}</div>
          <div class="muted-xs" style="font-size:11px;margin-top:2px;">${escapeHtml(info.phaseTip)}</div>
        </div>
        <button type="button" class="btn btn-xs shrink-0" onclick="ULTRA.openFoundationModal('gram')">🏗️ Tháp Xây Gốc</button>
      </div>

      <div class="stack-sm">
        ${info.missions.map((m, i) => `
          <div class="ultra-mission-item">
            <div class="row" style="gap:9px;min-width:0;flex:1;">
              <span class="ultra-mission-num">${i + 1}</span>
              <div style="min-width:0;">
                <div style="font-size:12.5px;font-weight:700;line-height:1.35;">${escapeHtml(m.title)}</div>
                <div class="muted-xs" style="font-size:11px;">${escapeHtml(m.sub)}</div>
              </div>
            </div>
            <button type="button" class="btn btn-xs btn-primary shrink-0" onclick="${m.run}">${escapeHtml(m.btn)} →</button>
          </div>`).join("")}
      </div>

      <div class="row" style="gap:6px;flex-wrap:wrap;padding-top:2px;">
        <button type="button" id="ultraAiBriefBtn" class="btn btn-sm btn-violet flex-1" onclick="ULTRA.runAiDailyBriefing()">
          ✨ AI Phân Tích Điểm Mù & Kê Đơn Học Chi Tiết Hôm Nay
        </button>
        <button type="button" class="btn btn-sm" onclick="ULTRA.openFoundationModal('forger')" title="Chuyển ý tiếng Việt sang câu Band 8.0">
          🪄 Dịch Ý → 8.0
        </button>
      </div>
      <div id="ultraAiBriefOut" class="hidden card-sub prose"></div>`;
  };

  window.ULTRA.runAiDailyBriefing = async function () {
    const out = document.getElementById("ultraAiBriefOut");
    const btn = document.getElementById("ultraAiBriefBtn");
    if (!out) return;
    out.classList.remove("hidden");
    if (!window.ULTRA.isAiConnected()) {
      out.innerHTML = window.ULTRA.renderConnectAiPrompt();
      return;
    }
    const b = typeof bands === "object" && bands ? bands : { L: 4.0, R: 4.0, W: 3.5, S: 3.5 };
    const plan = window.ULTRA.loadPlan();
    const recentErrors = (typeof errorVault !== "undefined" ? errorVault : [])
      .slice(0, 5)
      .map((e) => `[${e.type}] ${e.title}`)
      .join("; ");
    const dueSrs = typeof getDueSrsWords === "function" ? getDueSrsWords().length : 0;

    if (btn) btn.disabled = true;
    out.innerHTML = `<span class="muted-xs">🧠 Cố vấn AI đang đọc chỉ số 4 kỹ năng & Sổ Nợ Lỗi Sai của bạn...</span>`;
    try {
      await streamAI(
        `Bạn là Huấn luyện viên IELTS 8.5+ cá nhân của học viên. Dữ liệu thực tế hôm nay:
- Điểm hiện tại: Listening ${b.L.toFixed(1)}, Reading ${b.R.toFixed(1)}, Writing ${b.W.toFixed(1)}, Speaking ${b.S.toFixed(1)}.
- Mục tiêu: Band ${plan.targetBand.toFixed(1)} trong ${plan.targetDays} ngày (${plan.dailyHours}h/ngày).
- Thẻ SRS đến hạn: ${dueSrs} từ.
- Các lỗi gần nhất trong Sổ Nợ: ${recentErrors || "Chưa ghi nhận lỗi mới"}.

Hãy lập kế hoạch hành động cho buổi học hôm nay thật ngắn gọn, sắc bén bằng tiếng Việt:
1. **Nhận định 1 câu thẳng thắn** về khoảng cách hiện tại và kỹ năng đòn bẩy giúp tăng Band nhanh nhất.
2. **Thời khóa biểu ${plan.dailyHours} giờ hôm nay** chia theo từng khung phút rõ ràng (khởi động, trọng tâm, trảm lỗi).
3. **1 thử thách nhỏ 2 phút ngay lập tức**: Đưa 1 câu tiếng Việt chủ đề IELTS để học viên dịch nhanh sang tiếng Anh Band ${Math.min(8.0, Math.max(5.5, b.W + 1.0)).toFixed(1)}.`,
        (txt) => { out.innerHTML = formatMarkdown(txt); }
      );
    } catch (e) {
      out.innerHTML = `<span class="text-crimson">${escapeHtml(e.message)}</span>`;
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  // Hook updateSkillBand so GPS card & Velocity chart auto-update whenever any band changes!
  const _origUpdateSkillBand = typeof updateSkillBand === "function" ? updateSkillBand : null;
  if (_origUpdateSkillBand) {
    updateSkillBand = function (k, val) {
      _origUpdateSkillBand(k, val);
      try { proRenderVelocityCard(); } catch (_) {}
      try { window.ULTRA.renderDailyGpsCard(); } catch (_) {}
    };
  }

  // -------------------------------------------------------------------------
  // 2. REAL AI WRITING 5-STEP: DYNAMIC GUIDE, REAL INLINE DIFF & DYNAMIC 8.5 SAMPLE
  // -------------------------------------------------------------------------
  let lastInlineDiffCollocs = [];
  let lastInlineDiffErrors = [];

  function getCurrentActiveWritingPromptText() {
    const inp = document.getElementById("writingTopicInput");
    const typeSel = document.getElementById("writingTaskType");
    return {
      prompt: (inp?.value || "").trim() || "Some people think AI will replace teachers. To what extent do you agree or disagree?",
      taskType: typeSel?.value || "Task 2"
    };
  }

  proShowWritingGuide = async function () {
    const out = document.getElementById("proWrtOut");
    if (!out) return;
    const { prompt, taskType } = getCurrentActiveWritingPromptText();

    if (!window.ULTRA.isAiConnected()) {
      const fallbackCollocs = [
        "indispensable pedagogical mentorship",
        "mitigate socioeconomic disparities",
        "a multifaceted phenomenon",
        "yield tangible long-term dividends",
        "augment rather than supersede"
      ];
      out.innerHTML = `
        <div class="card stack-sm" style="background:var(--surface-2);">
          <strong>Bước 1–2: Chiến thuật & Collocation 8.0 (Chế độ Offline)</strong>
          <div class="muted-xs">• Xác định rõ câu hỏi đề bài và nêu lập trường xuyên suốt từ Intro đến Conclusion.<br>• Chạm để chèn nhanh Collocation C1 vào khung viết:</div>
          <div class="row-wrap">
            ${fallbackCollocs.map((c) => `<button type="button" class="ultra-chip-btn" onclick="ULTRA._insertEssayPhrase('${c.replace(/'/g, "\\'")}')">+ ${escapeHtml(c)}</button>`).join("")}
          </div>
          ${window.ULTRA.renderConnectAiPrompt("Khi kết nối AI, nút này sẽ phân tích bẫy & tạo 6 Collocations đo ni đóng giày riêng cho đúng đề bài bạn đang chọn!")}
        </div>`;
      return;
    }

    out.innerHTML = `<div class="card muted-xs">🧠 AI đang mổ xẻ bẫy đề bài & trích xuất 6 Collocations Band 8.0+ đúng chủ đề này...</div>`;
    try {
      const raw = await window.ULTRA.askAI(
        `Analyze this IELTS Writing prompt (${taskType}):
"${prompt}"
Return ONLY raw valid JSON object:
{
  "trap": "1-2 câu tiếng Việt chỉ rõ bẫy lạc đề thí sinh hay mắc ở đề này",
  "thesis_tip": "1 câu gợi ý Thesis Statement / Overview ăn điểm Band 8.0 (tiếng Anh + giải thích ngắn)",
  "collocations": [
    {"phrase": "academic C1 collocation", "vi": "nghĩa tiếng Việt ngắn"}
  ]
}
Provide 6 high-scoring collocations directly tailored to this exact topic.`,
        "You are an elite IELTS Writing Band 8.5+ Examiner.",
        true
      );
      const data = safeParseJson(raw, true);
      const collocs = Array.isArray(data.collocations) ? data.collocations : [];
      lastInlineDiffCollocs = collocs;
      out.innerHTML = `
        <div class="card stack-sm" style="background:var(--surface-2);border-color:rgba(34,197,139,0.4);">
          <div class="row-between">
            <span class="pill pill-jade mono">BƯỚC 1–2 • PHÂN TÍCH ĐỀ & COLLOCATIONS 8.0</span>
            ${collocs.length ? `<button type="button" class="btn btn-xs btn-gold" onclick="ULTRA._saveWritingCollocsToSrs()">+ Lưu ${collocs.length} cụm vào SRS</button>` : ""}
          </div>
          <div style="font-size:12.5px;"><strong>⚠️ Bẫy đề cần tránh:</strong> ${escapeHtml(data.trap || "")}</div>
          <div style="font-size:12.5px;"><strong>🎯 Hướng mở bài / Overview 8.0:</strong> ${escapeHtml(data.thesis_tip || "")}</div>
          <div class="muted-xs">Chạm vào cụm bất kỳ để chèn thẳng vào vị trí con trỏ bài viết:</div>
          <div class="row-wrap">
            ${collocs.map((c) => `<button type="button" class="ultra-chip-btn" title="${escapeHtml(c.vi || "")}" onclick="ULTRA._insertEssayPhrase('${String(c.phrase || "").replace(/'/g, "\\'")}')">+ ${escapeHtml(c.phrase)} <span class="muted-xs">(${escapeHtml(c.vi || "")})</span></button>`).join("")}
          </div>
        </div>`;
    } catch (e) {
      out.innerHTML = `<div class="card text-crimson">Lỗi phân tích đề: ${escapeHtml(e.message)}</div>`;
    }
  };

  window.ULTRA._insertEssayPhrase = function (phrase) {
    const ed = document.getElementById("writingEssayInput");
    if (!ed) return;
    const s = ed.selectionStart ?? ed.value.length;
    const e = ed.selectionEnd ?? ed.value.length;
    const before = ed.value.slice(0, s);
    const after = ed.value.slice(e);
    const pad = before && !/\s$/.test(before) ? " " : "";
    ed.value = before + pad + phrase + after;
    ed.focus();
    const pos = (before + pad + phrase).length;
    ed.setSelectionRange(pos, pos);
    if (typeof handleWritingInput === "function") handleWritingInput();
    if (typeof proUpdateWritingMetrics === "function") proUpdateWritingMetrics();
    showToast("Đã chèn: " + phrase, "jade");
  };

  proShowWritingSample = async function () {
    const out = document.getElementById("proWrtOut");
    if (!out) return;
    const { prompt, taskType } = getCurrentActiveWritingPromptText();
    if (!window.ULTRA.isAiConnected()) {
      out.innerHTML = window.ULTRA.renderConnectAiPrompt("Kết nối khóa AI để sinh bài mẫu Band 8.5 viết riêng cho từng đề bài bạn chọn.");
      return;
    }
    out.innerHTML = `<div class="card muted-xs">✍️ Giám khảo AI đang biên soạn Bài Mẫu Band 8.5 chuẩn học thuật cho đúng đề bài của bạn...</div>`;
    try {
      await streamAI(
        `Viết một bài mẫu IELTS Writing hoàn chỉnh đạt Band 8.5+ cho đề bài sau (${taskType}):
"${prompt}"

Trình bày gồm:
1. **Bài mẫu Band 8.5 hoàn chỉnh** (chia đoạn rõ ràng, độ dài chuẩn thi thật).
2. **Giải phẫu 5 cụm từ / cấu trúc C1-C2 đắt giá nhất** đã dùng trong bài (kèm nghĩa tiếng Việt để học viên áp dụng).`,
        (partial) => {
          out.innerHTML = `<div class="card prose" style="background:var(--surface-2);border-color:rgba(223,177,75,0.4);">${formatMarkdown(partial)}</div>`;
        }
      );
    } catch (e) {
      out.innerHTML = `<div class="card text-crimson">${escapeHtml(e.message)}</div>`;
    }
  };

  proGradeWritingInlineDiff = async function () {
    const ed = document.getElementById("writingEssayInput");
    const essay = (ed?.value || "").trim();
    const wc = essay ? essay.split(/\s+/).length : 0;
    if (wc < 8) {
      showToast("Hãy viết ít nhất 1–2 câu tiếng Anh vào ô bài viết để AI chấm Inline Diff!", "crimson");
      return;
    }
    const out = document.getElementById("proWrtOut");
    const { prompt, taskType } = getCurrentActiveWritingPromptText();

    if (!window.ULTRA.isAiConnected()) {
      out.innerHTML = window.ULTRA.renderConnectAiPrompt("Kết nối khóa AI để Giám khảo chấm thực tế 4 tiêu chí & sửa từng câu <del>lỗi</del> → <ins>Band 8.0</ins>.");
      return;
    }

    out.innerHTML = `<div class="card muted-xs">🔍 Giám khảo AI đang chấm 4 tiêu chí (TR • CC • LR • GRA) và sửa từng câu Inline Diff cho bài viết (${wc} từ)...</div>`;
    try {
      const strict = typeof prefs === "object" && prefs.strictExaminer
        ? "Grade strictly like a cold-blooded senior Cambridge examiner (no score inflation)."
        : "Grade accurately according to official IELTS public band descriptors.";

      const raw = await window.ULTRA.askAI(
        `${strict}
Evaluate the student's IELTS Writing response (${wc} words, ${taskType}) for the prompt:
"${prompt}"

Student Essay:
"""
${essay}
"""

Return ONLY valid raw JSON object with exact schema:
{
  "overall": 6.5,
  "tr": 6.5,
  "cc": 6.5,
  "lr": 6.5,
  "gra": 6.0,
  "verdict_vi": "Nhận xét tổng quan 2 câu sắc bén bằng tiếng Việt chỉ ra lý do đạt mức điểm này và cách lên +1.0 Band",
  "diffs": [
    {
      "original": "Exact weak or erroneous sentence/clause from student's essay",
      "improved": "Upgraded Band 8.0+ academic replacement preserving student's meaning",
      "why_vi": "Giải thích ngắn gọn bằng tiếng Việt tại sao bản sửa ăn điểm LR/GRA cao hơn"
    }
  ],
  "errors_to_vault": [
    {"title": "Lỗi ngữ pháp/từ vựng học viên mắc", "fix": "Cách sửa đúng chuẩn Band 8.0"}
  ],
  "collocations": [
    {"phrase": "Band 8.0 collocation from upgraded version", "vi": "nghĩa tiếng Việt"}
  ]
}
Include 3 to 5 items in "diffs", up to 3 in "errors_to_vault", and 4 in "collocations".`,
        "You are a Senior IELTS Writing Examiner returning clean JSON.",
        true
      );

      const res = safeParseJson(raw, true);
      const ov = Number(res.overall) || 6.0;
      if (typeof updateSkillBand === "function") updateSkillBand("W", ov);
      if (typeof gainExp === "function") gainExp(40, "AI Writing Inline Diff", 20);
      if (typeof recordQuestProgress === "function") recordQuestProgress("t4", 1);

      lastInlineDiffCollocs = Array.isArray(res.collocations) ? res.collocations : [];
      lastInlineDiffErrors = Array.isArray(res.errors_to_vault) ? res.errors_to_vault : [];

      const diffsHtml = (res.diffs || [])
        .map(
          (d, idx) => `
          <div class="card-sub stack-sm">
            <div class="pro-diff-box">
              <span class="pill mono" style="margin-right:6px;">Câu ${idx + 1}</span>
              <del>${escapeHtml(d.original || "")}</del>
              <ins>${escapeHtml(d.improved || "")}</ins>
            </div>
            <div class="muted-xs">💡 ${escapeHtml(d.why_vi || "")}</div>
          </div>`
        )
        .join("");

      out.innerHTML = `
        <div class="card card-gold stack-sm">
          <div class="row-between" style="flex-wrap:wrap;gap:6px;">
            <strong style="font-size:15px;color:var(--gold);">🏆 Kết Quả AI Inline Diff: Band ${ov.toFixed(1)}</strong>
            <span class="pill pill-jade mono">TR ${Number(res.tr || ov).toFixed(1)} • CC ${Number(res.cc || ov).toFixed(1)} • LR ${Number(res.lr || ov).toFixed(1)} • GRA ${Number(res.gra || ov).toFixed(1)}</span>
          </div>
          <div style="font-size:12.5px;line-height:1.55;">${escapeHtml(res.verdict_vi || "")}</div>
          <div class="stack-sm">${diffsHtml}</div>
          <div class="row" style="gap:6px;flex-wrap:wrap;">
            ${lastInlineDiffErrors.length ? `<button type="button" class="btn btn-xs btn-crimson flex-1" onclick="ULTRA._saveWritingErrorsToVault()">+ Lưu ${lastInlineDiffErrors.length} lỗi vào Sổ Nợ 80/20</button>` : ""}
            ${lastInlineDiffCollocs.length ? `<button type="button" class="btn btn-xs btn-jade flex-1" onclick="ULTRA._saveWritingCollocsToSrs()">+ Lưu ${lastInlineDiffCollocs.length} cụm C1 vào SRS</button>` : ""}
          </div>
        </div>`;
    } catch (e) {
      out.innerHTML = `<div class="card text-crimson">Lỗi chấm Inline Diff: ${escapeHtml(e.message)}</div>`;
    }
  };

  window.ULTRA._saveWritingErrorsToVault = function () {
    if (!lastInlineDiffErrors.length || typeof addErrorToVault !== "function") return;
    lastInlineDiffErrors.forEach((er) => {
      addErrorToVault("Writing AI Diff", er.title || "Lỗi diễn đạt Writing", er.fix || "");
    });
    showToast(`Đã lưu ${lastInlineDiffErrors.length} lỗi Writing vào Sổ Nợ Lỗi Sai!`, "jade");
  };

  window.ULTRA._saveWritingCollocsToSrs = function () {
    if (!lastInlineDiffCollocs.length) return;
    const mapped = lastInlineDiffCollocs.map((c) => ({
      word: c.phrase,
      pos: "colloc.",
      ipa: "/C1 Collocation/",
      level: "Band 8.0",
      meaning: c.vi || "Cụm học thuật Band 8.0",
      collocation: c.phrase,
      example: `Using "${c.phrase}" elevates academic precision in IELTS Writing.`
    }));
    const prev = JSON.parse(safeGet(STORAGE_KEYS.CUSTOM_VOCAB, "[]") || "[]");
    safeSet(STORAGE_KEYS.CUSTOM_VOCAB, JSON.stringify([...mapped, ...prev].slice(0, 150)));
    if (typeof VOCAB_DATABASE !== "undefined") {
      VOCAB_DATABASE.unshift(...mapped);
      if (typeof renderVocabGrid === "function") renderVocabGrid();
      if (typeof renderFlashcard === "function") renderFlashcard();
    }
    showToast(`Đã nạp ${mapped.length} Collocations Band 8.0 vào Flashcard SRS!`, "jade");
  };

  // -------------------------------------------------------------------------
  // 3. REAL AI SPEAKING NATURAL UPGRADE + 1-CLICK BRIDGE TO SHADOWING STUDIO
  // -------------------------------------------------------------------------
  let lastUpgradedSpeaking80 = "";

  proAnalyzeSpeakingNow = async function () {
    const m = typeof proAnalyzeSpeakingMetricsOnly === "function"
      ? proAnalyzeSpeakingMetricsOnly()
      : { txt: "", words: 0, wpm: 0, fillers: 0 };

    // Fall back to last user turn in speakingHistory if input box was already submitted
    let spoken = m.txt;
    if (!spoken && typeof speakingHistory !== "undefined" && Array.isArray(speakingHistory)) {
      const lastUser = [...speakingHistory].reverse().find((h) => h.role === "user");
      if (lastUser) spoken = lastUser.text;
    }
    const lastQ =
      (typeof speakingHistory !== "undefined" && speakingHistory[0]?.text) ||
      "IELTS Speaking Practice Question";

    const out = document.getElementById("proSpkUpgradeOut");
    if (!out) return;

    if (!spoken) {
      showToast("Hãy nói bằng nút Micro hoặc gõ câu trả lời vào ô bên dưới trước khi bấm Chấm & Natural Upgrade!", "crimson");
      return;
    }

    if (!window.ULTRA.isAiConnected()) {
      out.innerHTML = window.ULTRA.renderConnectAiPrompt("Kết nối khóa AI để nâng cấp trực tiếp chính câu nói của bạn lên Band 8.0+ tự nhiên.");
      return;
    }

    out.innerHTML = `<div class="card muted-xs" style="margin-top:6px;">🎙️ Giám khảo AI đang phân tích câu nói của bạn (${m.words || spoken.split(/\s+/).length} từ • WPM ${m.wpm} • Từ đệm ${m.fillers})...</div>`;
    try {
      const raw = await window.ULTRA.askAI(
        `You are an IELTS Speaking Band 8.5+ Coach.
Question asked: "${lastQ}"
Student's spoken transcript: "${spoken}"
Fluency telemetry: ~${m.wpm} WPM, ${m.fillers} filler words detected.

Return ONLY valid raw JSON object:
{
  "band": 6.5,
  "feedback_vi": "Nhận xét ngắn gọn 2 câu bằng tiếng Việt về độ trôi chảy, lỗi ngữ pháp/từ vựng trong câu nói vừa rồi",
  "upgrade_70": "Natural Band 7.0 spoken version keeping the student's exact personal idea",
  "upgrade_80_chunked": "Idiomatic Band 8.0+ native-like version with breathing pauses marked by / slashes / for shadowing",
  "upgrade_80_plain": "Same Band 8.0+ version without slashes",
  "upgrade_vi": "Bản dịch tiếng Việt tự nhiên của câu Band 8.0+",
  "hard_words": ["word1", "word2", "word3"]
}`,
        "Return clean valid JSON only.",
        true
      );

      const data = safeParseJson(raw, true);
      const b = Number(data.band) || 6.5;
      if (typeof updateSkillBand === "function") updateSkillBand("S", b);
      if (typeof gainExp === "function") gainExp(30, "Speaking Natural Upgrade 8.0", 15);

      lastUpgradedSpeaking80 = {
        band: `Band 8.0+ • Của bạn`,
        chunk: data.upgrade_80_chunked || data.upgrade_80_plain || spoken,
        plain: data.upgrade_80_plain || spoken,
        vi: data.upgrade_vi || "Bản nâng cấp Speaking cá nhân hóa"
      };

      const hw = Array.isArray(data.hard_words) ? data.hard_words.slice(0, 4) : [];
      out.innerHTML = `
        <div class="card stack-sm" style="margin-top:6px;border-color:var(--jade);">
          <div class="row-between">
            <span class="pill pill-jade mono">✨ AI NATURAL UPGRADE • BAND ${b.toFixed(1)} → 8.0+</span>
            <span class="muted-xs mono">WPM ${m.wpm} • Đệm ${m.fillers}</span>
          </div>
          <div style="font-size:12.5px;">${escapeHtml(data.feedback_vi || "")}</div>
          <div class="card-sub" style="font-size:12.5px;">
            <span class="label-xs text-gold">Bậc 1 — Band 7.0 (Tự nhiên, dễ áp dụng ngay):</span>
            <div style="margin-top:3px;">"${escapeHtml(data.upgrade_70 || "")}"</div>
          </div>
          <div class="card-sub" style="font-size:13px;border-color:rgba(34,197,139,0.4);">
            <div class="row-between">
              <span class="label-xs text-jade">Bậc 2 — Band 8.0+ Idiomatic (Ngắt nhịp thở /):</span>
              <button type="button" class="btn btn-xs" onclick="speakSentenceNative(${JSON.stringify(lastUpgradedSpeaking80.plain).replace(/"/g, "&quot;")})">🔊 Nghe mẫu</button>
            </div>
            <div style="font-weight:700;margin-top:4px;line-height:1.6;">"${escapeHtml(lastUpgradedSpeaking80.chunk)}"</div>
          </div>
          ${hw.length ? `<div class="row-wrap">${hw.map((w) => `<button type="button" class="btn btn-xs" onclick="playNativeWord('${String(w).replace(/'/g, "\\'")}')">🔊 ${escapeHtml(w)}</button>`).join("")}</div>` : ""}
          <button type="button" class="btn btn-sm btn-primary w-full" onclick="ULTRA._sendUpgradedToShadowing()">
            🎙️ Nạp Câu Band 8.0 Này Vào Phòng Shadowing Để Đọc Đuổi Ngay
          </button>
        </div>`;
    } catch (e) {
      out.innerHTML = `<div class="card text-crimson" style="margin-top:6px;">${escapeHtml(e.message)}</div>`;
    }
  };

  window.ULTRA._sendUpgradedToShadowing = function () {
    if (!lastUpgradedSpeaking80) return;
    if (typeof SHADOW_BANK !== "undefined" && Array.isArray(SHADOW_BANK)) {
      SHADOW_BANK.unshift(lastUpgradedSpeaking80);
      if (typeof shadowIdx !== "undefined") shadowIdx = 0;
      const prev = JSON.parse(safeGet(STORAGE_KEYS.CUSTOM_SHADOW, "[]") || "[]");
      safeSet(STORAGE_KEYS.CUSTOM_SHADOW, JSON.stringify([lastUpgradedSpeaking80, ...prev].slice(0, 50)));
    }
    switchSubTab("spk", "shadow");
    if (typeof renderShadowCard === "function") renderShadowCard();
    speakSentenceNative(lastUpgradedSpeaking80.plain, false);
    showToast("Đã nạp bản nâng cấp của bạn vào Phòng Shadowing!", "jade");
  };

  // -------------------------------------------------------------------------
  // 4. CONTEXT-AWARE FLOATING AI CO-PILOT (🤖 #pro-study-buddy)
  // -------------------------------------------------------------------------
  function getLiveUserContextSummary() {
    const sel = window.getSelection ? window.getSelection().toString().trim() : "";
    if (document.body.classList.contains("cbt-pro-active") && typeof cbtV2 === "object" && cbtV2) {
      const part = cbtV2.parts?.[cbtV2.partIdx];
      const q = (part?.questions || []).find((x) => x.num === cbtV2.activeQNum) || part?.questions?.[0];
      return {
        label: `Phòng Thi CBT • ${cbtV2.skill?.toUpperCase()} ${part?.label || ""} ${q ? "• Q" + q.num : ""}`,
        detail: `Học viên đang ở Phòng Thi IELTS CBT (${cbtV2.title}), ${part?.title || ""}. ${q ? `Câu hỏi đang xem Q${q.num}: "${q.prompt}"` : ""} ${sel ? `Đoạn văn đang bôi đen: "${sel}"` : ""}`
      };
    }
    const activePanel = document.querySelector(".tab-panel.active")?.id || "view-roadmap";
    if (activePanel === "view-writing") {
      const { prompt } = getCurrentActiveWritingPromptText();
      const draft = (document.getElementById("writingEssayInput")?.value || "").trim().slice(0, 500);
      return {
        label: "Writing Studio • Đang làm bài viết",
        detail: `Đề Writing: "${prompt}". Bản nháp hiện tại: "${draft || "(Chưa viết)"}". ${sel ? `Đoạn bôi đen: "${sel}"` : ""}`
      };
    }
    if (activePanel === "view-vocab" && typeof currentTargetWord === "object" && currentTargetWord) {
      return {
        label: `Từ Vựng SRS • "${currentTargetWord.word}"`,
        detail: `Đang học từ vựng "${currentTargetWord.word}" (${currentTargetWord.meaning}, ví dụ: ${currentTargetWord.example}). ${sel ? `Đoạn bôi đen: "${sel}"` : ""}`
      };
    }
    if (activePanel === "view-speaking") {
      return {
        label: "Phòng Luyện Nghe & Speaking AI",
        detail: `Đang ở khu vực Nghe Chép / Shadowing / Speaking. ${sel ? `Đoạn bôi đen: "${sel}"` : ""}`
      };
    }
    const b = typeof bands === "object" && bands ? bands : { L: 4.0, R: 4.0, W: 3.5, S: 3.5 };
    return {
      label: `Tổng Đàn • Band L${b.L}/R${b.R}/W${b.W}/S${b.S}`,
      detail: `Chỉ số học viên: L=${b.L}, R=${b.R}, W=${b.W}, S=${b.S}. ${sel ? `Đoạn văn đang bôi đen: "${sel}"` : ""}`
    };
  }

  let latestBuddySelection = "";
  document.addEventListener("selectionchange", () => {
    const s = window.getSelection ? window.getSelection().toString().trim() : "";
    if (s && s.length >= 2 && s.length <= 450) latestBuddySelection = s;
  });

  const _prevProOpenSheet = typeof proOpenSheet === "function" ? proOpenSheet : null;
  proOpenSheet = function (type) {
    if (type === "buddy") {
      const bd = document.getElementById("pro-sheet-backdrop");
      const title = document.getElementById("pro-sheet-title");
      const body = document.getElementById("pro-sheet-body");
      document.getElementById("pro-sheet-panel").style.transform = "translateY(0)";
      const ctx = getLiveUserContextSummary();
      title.textContent = "🤖 Trợ Lý AI Co-Pilot (Nhận Diện Ngữ Cảnh)";
      body.innerHTML = `
        <div class="stack-sm">
          <div class="buddy-ctx-banner">📍 Ngữ cảnh: ${escapeHtml(ctx.label)}${latestBuddySelection ? ` • Đã bắt đoạn bôi đen (${latestBuddySelection.slice(0, 26)}...)` : ""}</div>
          <div class="row">
            <input id="proBuddyIn" class="flex-1" placeholder="Hỏi bất kỳ điều gì về câu đang làm, ngữ pháp, từ vựng..." onkeydown="if(event.key==='Enter') proAskBuddy()">
            <button type="button" class="btn btn-sm btn-primary" onclick="proAskBuddy()">Hỏi AI</button>
          </div>
          <div class="row-wrap">
            <button type="button" class="ultra-chip-btn" onclick="ULTRA._buddyQuick('Gợi ý cách tư duy câu mình đang làm mà KHÔNG tiết lộ thẳng đáp án')">💡 Gợi ý không lộ đáp án</button>
            <button type="button" class="ultra-chip-btn" onclick="ULTRA._buddyQuick('Dịch và phân tích ngữ pháp + từ vựng C1 của câu/đoạn mình vừa bôi đen: ' + (ULTRA.getLastSel() || 'câu đang xem'))">🔬 Giải phẫu đoạn bôi đen</button>
            <button type="button" class="ultra-chip-btn" onclick="ULTRA._buddyQuick('Viết lại ý sau sang chuẩn IELTS Band 8.0 học thuật và tự nhiên: ' + (ULTRA.getLastSel() || ''))">💎 Nâng cấp Band 8.0</button>
            <button type="button" class="ultra-chip-btn" onclick="proCloseSheet();ULTRA.openFoundationModal('forger')">🏗️ Mở Tháp Xây Gốc 0→8.0</button>
          </div>
          <div id="proBuddyOut" class="card-sub prose">Hỏi trực tiếp để AI giải thích theo đúng màn hình bạn đang mở. <em>(Mẹo: Nhấn giữ nút 🤖 2 giây để mở Sổ ghi chú nhanh).</em></div>
        </div>`;
      bd.classList.add("open");
      return;
    }
    if (_prevProOpenSheet) _prevProOpenSheet(type);
  };

  window.ULTRA.getLastSel = function () {
    return latestBuddySelection;
  };
  window.ULTRA._buddyQuick = function (qText) {
    const inp = document.getElementById("proBuddyIn");
    if (inp) inp.value = qText;
    proAskBuddy();
  };

  proAskBuddy = async function () {
    const q = (document.getElementById("proBuddyIn")?.value || "").trim();
    const out = document.getElementById("proBuddyOut");
    if (!q || !out) return;
    const ctx = getLiveUserContextSummary();

    if (!window.ULTRA.isAiConnected()) {
      out.innerHTML = window.ULTRA.renderConnectAiPrompt("Kết nối khóa AI để Trợ lý nổi 🤖 giải đáp tức thì mọi câu hỏi ngay trong Phòng thi & Phòng viết.");
      return;
    }

    out.innerHTML = `<span class="muted-xs">🤖 AI Co-Pilot đang phân tích theo ngữ cảnh...</span>`;
    try {
      await streamAI(
        `Ngữ cảnh màn hình hiện tại của học viên IELTS (mục tiêu Band 8.0):
${ctx.detail}

Câu hỏi của học viên: "${q}"
Hãy trả lời ngắn gọn, trúng trọng tâm, dễ hiểu bằng tiếng Việt kèm ví dụ tiếng Anh chuẩn Band 8.0 nếu phù hợp.`,
        (partial) => { out.innerHTML = formatMarkdown(partial); }
      );
    } catch (e) {
      out.innerHTML = `<span class="text-crimson">${escapeHtml(e.message)}</span>`;
    }
  };

  // -------------------------------------------------------------------------
  // 5. CBT QUICK DICTIONARY (KEY T): LIVE IPA + AI CONTEXTUAL MEANING + 1-CLICK SRS
  // -------------------------------------------------------------------------
  let lastDictEntry = null;

  runCbtDictLookup = async function () {
    const w = (document.getElementById("cbtDictInput")?.value || "").trim();
    const out = document.getElementById("cbtDictResult");
    if (!w || !out) return;

    const cleanW = w.replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, "") || w;
    const localHit = (typeof VOCAB_DATABASE !== "undefined" ? VOCAB_DATABASE : []).find(
      (v) => v.word.toLowerCase() === cleanW.toLowerCase()
    );

    let ipa = localHit?.ipa || "";
    let defEn = "";
    let pos = localHit?.pos || "vocab";

    out.innerHTML = `<div class="muted-xs">🔍 Đang tra phiên âm & nghĩa học thuật của <strong>"${escapeHtml(cleanW)}"</strong>...</div>`;

    // 1. Fetch phonetic IPA from free dictionary API if not in local DB
    if (!ipa && !cleanW.includes(" ")) {
      try {
        const r = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanW.toLowerCase())}`);
        if (r.ok) {
          const d = await r.json();
          if (d && d[0]) {
            ipa = d[0].phonetic || (d[0].phonetics || []).find((p) => p.text)?.text || "";
            pos = d[0].meanings?.[0]?.partOfSpeech || pos;
            defEn = d[0].meanings?.[0]?.definitions?.[0]?.definition || "";
          }
        }
      } catch (_) {}
    }

    lastDictEntry = {
      word: cleanW,
      pos,
      ipa: ipa || "/.../",
      level: "Band 8.0",
      meaning: localHit?.meaning || defEn || "Từ vựng trích từ bài đọc CBT",
      collocation: localHit?.collocation || cleanW,
      example: localHit?.example || latestBuddySelection || `Academic context with "${cleanW}".`
    };

    const baseHtml = `
      <div class="row-between">
        <div>
          <strong style="font-size:16px;color:var(--gold);">${escapeHtml(cleanW)}</strong>
          <span class="muted-xs mono">${escapeHtml(ipa)} (${escapeHtml(pos)})</span>
        </div>
        <div class="row" style="gap:4px;">
          <button type="button" class="btn btn-xs btn-primary" onclick="playNativeWord('${cleanW.replace(/'/g, "\\'")}','UK')">🔊 UK</button>
          <button type="button" class="btn btn-xs" onclick="playNativeWord('${cleanW.replace(/'/g, "\\'")}','US')">🔊 US</button>
        </div>
      </div>
      ${localHit ? `<div><strong>Nghĩa:</strong> ${escapeHtml(localHit.meaning)}</div>` : defEn ? `<div style="font-size:12.5px;"><strong>EN:</strong> ${escapeHtml(defEn)}</div>` : ""}
      <div id="cbtDictAiBox" class="prose muted-xs">${window.ULTRA.isAiConnected() ? "✨ AI đang giải nghĩa tiếng Việt theo đúng ngữ cảnh đoạn văn & gợi ý Paraphrase..." : "Kết nối AI để dịch sát ngữ cảnh bài đọc & xem từ đồng nghĩa Cambridge."}</div>
      <div class="row" style="gap:6px;margin-top:4px;">
        <button type="button" class="btn btn-xs btn-jade flex-1" onclick="ULTRA._saveCbtWordToSrs()">➕ Lưu Vào Flashcard SRS (+10 EXP)</button>
      </div>`;
    out.innerHTML = baseHtml;

    if (window.ULTRA.isAiConnected()) {
      try {
        const raw = await window.ULTRA.askAI(
          `Giải thích từ/cụm từ "${cleanW}" trong ngữ cảnh bài thi IELTS${latestBuddySelection ? ` (câu chứa từ: "${latestBuddySelection.slice(0, 220)}")` : ""}.
Return ONLY raw JSON object:
{"meaning_vi":"Nghĩa tiếng Việt chính xác trong ngữ cảnh học thuật","collocation":"1 collocation ăn điểm C1 chứa từ này","synonyms":"2-3 từ đồng nghĩa hay dùng để Paraphrase trong IELTS Reading/Listening","example":"1 câu ví dụ IELTS ngắn gọn"}`,
          "",
          true
        );
        const aiD = safeParseJson(raw, true);
        lastDictEntry.meaning = aiD.meaning_vi || lastDictEntry.meaning;
        lastDictEntry.collocation = aiD.collocation || cleanW;
        lastDictEntry.example = aiD.example || lastDictEntry.example;
        const aiBox = document.getElementById("cbtDictAiBox");
        if (aiBox) {
          aiBox.className = "stack-sm";
          aiBox.innerHTML = `
            <div><strong>Nghĩa ngữ cảnh:</strong> <span class="text-jade">${escapeHtml(aiD.meaning_vi || "")}</span></div>
            <div style="font-size:12px;"><strong>Collocation C1:</strong> ${escapeHtml(aiD.collocation || "")}</div>
            <div style="font-size:12px;"><strong>Paraphrase Cambridge:</strong> ${escapeHtml(aiD.synonyms || "")}</div>`;
        }
      } catch (_) {}
    }
  };

  window.ULTRA._saveCbtWordToSrs = function () {
    if (!lastDictEntry) return;
    const prev = JSON.parse(safeGet(STORAGE_KEYS.CUSTOM_VOCAB, "[]") || "[]");
    safeSet(STORAGE_KEYS.CUSTOM_VOCAB, JSON.stringify([lastDictEntry, ...prev].slice(0, 150)));
    if (typeof VOCAB_DATABASE !== "undefined") {
      if (!VOCAB_DATABASE.some((v) => v.word.toLowerCase() === lastDictEntry.word.toLowerCase())) {
        VOCAB_DATABASE.unshift(lastDictEntry);
      }
      if (typeof savedWords !== "undefined" && Array.isArray(savedWords)) {
        const lw = lastDictEntry.word.toLowerCase();
        if (!savedWords.includes(lw)) {
          savedWords.unshift(lw);
          safeSet(STORAGE_KEYS.SAVED_VOCAB, JSON.stringify(savedWords));
        }
      }
      if (typeof renderVocabGrid === "function") renderVocabGrid();
      if (typeof renderFlashcard === "function") renderFlashcard();
    }
    if (typeof gainExp === "function") gainExp(10, `Lưu từ "${lastDictEntry.word}"`, 5);
    showToast(`Đã lưu "${lastDictEntry.word}" vào Sổ Tay & Flashcard SRS!`, "jade");
    if (typeof closeCbtDictModal === "function") closeCbtDictModal();
  };

  // -------------------------------------------------------------------------
  // 6. 40Q CBT POST-EXAM AI X-RAY AUTOPSY (MỔ XẺ CÁC CÂU SAI SAU KHI NỘP BÀI)
  // -------------------------------------------------------------------------
  const _origCbtV2RenderResultDashboard =
    typeof cbtV2RenderResultDashboard === "function" ? cbtV2RenderResultDashboard : null;

  if (_origCbtV2RenderResultDashboard) {
    cbtV2RenderResultDashboard = function () {
      _origCbtV2RenderResultDashboard();
      if (typeof cbtV2 === "object" && cbtV2 && cbtV2.scoreSummary) {
        const sk = cbtV2.skill === "listening" ? "L" : cbtV2.skill === "reading" ? "R" : null;
        if (sk && typeof updateSkillBand === "function" && cbtV2.scoreSummary.total >= 10) {
          updateSkillBand(sk, cbtV2.scoreSummary.band);
        }
        const topPane = document.getElementById("proCbtTop");
        const hostStack = topPane?.querySelector(".stack");
        if (hostStack && !document.getElementById("ultraCbtAutopsyCard")) {
          const autopsy = document.createElement("div");
          autopsy.id = "ultraCbtAutopsyCard";
          autopsy.className = "card-sub stack-sm";
          autopsy.style.borderColor = "rgba(167,139,250,0.45)";
          autopsy.innerHTML = `
            <div class="row-between">
              <strong style="font-size:13px;color:var(--violet);">🧠 AI Mổ Xẻ Bẫy Đề Vừa Làm & Kê Bài Tập Khắc Phục</strong>
            </div>
            <div class="muted-xs">Phân tích nhóm lỗi bạn vừa mắc/bỏ trống để chỉ ra quy luật bẫy Cambridge & tạo 3 câu luyện phục hồi ngay tại chỗ.</div>
            <button type="button" id="ultraAutopsyBtn" class="btn btn-sm btn-violet w-full" onclick="ULTRA.runCbtAiAutopsy()">✨ Chạy AI Mổ Xẻ Bài Thi Này</button>
            <div id="ultraAutopsyOut" class="prose"></div>`;
          hostStack.appendChild(autopsy);
        }
      }
    };
  }

  window.ULTRA.runCbtAiAutopsy = async function () {
    const out = document.getElementById("ultraAutopsyOut");
    const btn = document.getElementById("ultraAutopsyBtn");
    if (!out || typeof cbtV2 !== "object" || !cbtV2) return;
    if (!window.ULTRA.isAiConnected()) {
      out.innerHTML = window.ULTRA.renderConnectAiPrompt();
      return;
    }
    const allQs = cbtV2.parts.flatMap((p) => p.questions || []);
    const missed = allQs
      .filter((q) => !q._userOk)
      .slice(0, 8)
      .map((q) => `Q${q.num} (${q.qType}): "${q.prompt}" | Học viên điền: "${cbtV2.answers[q.num] || "Bỏ trống"}" | Đáp án đúng: "${q.answer}"`)
      .join("\n");

    if (!missed) {
      out.innerHTML = `<div class="text-jade" style="font-weight:700;">Tuyệt đỉnh! Bạn trả lời đúng 100% không sai câu nào — sẵn sàng chinh phục Band 8.5+!</div>`;
      return;
    }

    if (btn) btn.disabled = true;
    out.innerHTML = `<span class="muted-xs">🔬 AI đang phân loại mô hình lỗi sai & biên soạn bài tập vá lỗ hổng...</span>`;
    try {
      await streamAI(
        `Học viên vừa hoàn thành đề IELTS CBT "${cbtV2.title}" (đạt Band ${cbtV2.scoreSummary?.band?.toFixed(1)}, đúng ${cbtV2.scoreSummary?.correct}/${cbtV2.scoreSummary?.total}).
Danh sách các câu sai hoặc bỏ trống tiêu biểu:
${missed}

Hãy phân tích ngắn gọn, sắc sảo bằng tiếng Việt:
1. **Chẩn đoán mô hình mất điểm chính** (do nhầm FALSE/NOT GIVEN, thiếu từ vựng Paraphrase, bẫy Distractor hay sai chính tả/loại từ?).
2. **Chiến thuật 3 bước xử lý nhanh** lần sau gặp lại dạng này để tiến thẳng lên Band 8.0.
3. **2 câu bài tập mini tương tự** (kèm đáp án ẩn ở dòng cuối) để học viên phục hồi ngay lập tức.`,
        (partial) => { out.innerHTML = formatMarkdown(partial); }
      );
    } catch (e) {
      out.innerHTML = `<span class="text-crimson">${escapeHtml(e.message)}</span>`;
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  // -------------------------------------------------------------------------
  // 7. BOOTSTRAP ALL ULTRA UPGRADES CLEANLY ON PAGE LOAD
  // -------------------------------------------------------------------------
  const _prevWindowOnload = window.onload;
  window.onload = function () {
    window.ULTRA.loadPlan();
    if (typeof _prevWindowOnload === "function") {
      try { _prevWindowOnload(); } catch (err) { console.error("Base init warning:", err); }
    }
    try { window.ULTRA.enhanceApiModalAndStrip(); } catch (_) {}
    try { window.ULTRA.renderDailyGpsCard(); } catch (_) {}
    try { proRenderVelocityCard(); } catch (_) {}
  };
})();
