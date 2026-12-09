// BandNine — All-in-One IELTS Study Hub Application Logic

(function () {
  "use strict";

  const STORAGE_KEY = "bandnine_ielts_hub_v1";
  const DATA = window.IELTS_DATA;

  const ACADEMIC_LINKERS = [
    "however", "furthermore", "moreover", "nevertheless", "notwithstanding",
    "consequently", "conversely", "therefore", "subsequently", "albeit",
    "whereas", "nonetheless", "specifically", "similarly", "alternatively",
    "in contrast", "on the other hand", "for instance", "for example",
    "as a result", "in conclusion", "to illustrate", "by contrast"
  ];

  const STOPWORDS = new Set([
    "the", "and", "that", "have", "for", "not", "with", "you", "this", "but",
    "his", "from", "they", "she", "which", "would", "there", "their", "what",
    "about", "into", "more", "other", "some", "could", "them", "these", "then",
    "than", "also", "been", "were", "when", "will", "your", "can", "are", "was",
    "has", "had", "may", "such", "many", "most", "only", "over", "very", "while",
    "should", "people", "often", "between", "because", "through"
  ]);

  const DEFAULT_STATE = {
    theme: "light",
    activeTab: "overview",
    targetBand: 7.5,
    wotdIndex: 1,
    calc: {
      module: "academic",
      listeningRaw: 32,
      listeningBand: 7.5,
      readingRaw: 33,
      readingBand: 7.5,
      writingBand: 6.5,
      speakingBand: 7.0
    },
    scoreLog: [],
    writing: {
      activeTask: "task2",
      promptId: "w-t2-edu-1",
      drafts: {}
    },
    speaking: {
      partFilter: "all",
      cardId: "sp-p2-1",
      practicedIds: [],
      notes: {}
    },
    vocab: {
      masteredIds: [],
      topicFilter: "All",
      statusFilter: "all",
      searchQuery: "",
      currentIndex: 0
    },
    reading: {
      bestScore: null,
      fontSizeRem: 1.08
    }
  };

  let state = loadState();

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredCloneFallback(DEFAULT_STATE);
      const parsed = JSON.parse(raw);
      return {
        ...structuredCloneFallback(DEFAULT_STATE),
        ...parsed,
        calc: { ...DEFAULT_STATE.calc, ...(parsed.calc || {}) },
        writing: {
          ...DEFAULT_STATE.writing,
          ...(parsed.writing || {}),
          drafts: { ...((parsed.writing && parsed.writing.drafts) || {}) }
        },
        speaking: {
          ...DEFAULT_STATE.speaking,
          ...(parsed.speaking || {}),
          notes: { ...((parsed.speaking && parsed.speaking.notes) || {}) }
        },
        vocab: { ...DEFAULT_STATE.vocab, ...(parsed.vocab || {}) },
        reading: { ...DEFAULT_STATE.reading, ...(parsed.reading || {}) }
      };
    } catch (_) {
      return structuredCloneFallback(DEFAULT_STATE);
    }
  }

  function structuredCloneFallback(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      // Ignore storage quota errors in private browsing
    }
  }

  // ==================== UTILITIES: TOAST, AUDIO CHIME & SPEECH ====================
  let toastTimeout = null;
  function showToast(message) {
    const el = document.getElementById("app-toast");
    if (!el) return;
    el.textContent = message;
    el.classList.remove("hidden");
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      el.classList.add("hidden");
    }, 2800);
  }

  function playExamChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = [523.25, 659.25, 783.99];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + idx * 0.14 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + idx * 0.14 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.14);
        osc.stop(ctx.currentTime + idx * 0.14 + 0.38);
      });
    } catch (_) {
      // Audio context blocked or unavailable
    }
  }

  function speakText(word) {
    if (!("speechSynthesis" in window)) {
      showToast("Speech synthesis is not supported in this browser.");
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(word);
    const voices = window.speechSynthesis.getVoices();
    const british = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("en-gb"));
    const english = british || voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("en"));
    if (english) utter.voice = english;
    utter.rate = 0.92;
    window.speechSynthesis.speak(utter);
  }

  function formatMMSS(totalSeconds) {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return String(mins).padStart(2, "0") + ":" + String(secs).padStart(2, "0");
  }

  // ==================== THEME & NAVIGATION ====================
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    const sun = document.getElementById("theme-icon-sun");
    const moon = document.getElementById("theme-icon-moon");
    if (theme === "dark") {
      sun.classList.remove("hidden");
      moon.classList.add("hidden");
    } else {
      sun.classList.add("hidden");
      moon.classList.remove("hidden");
    }
  }

  function switchTab(tabId) {
    const validTabs = ["overview", "calculator", "writing", "speaking", "vocab", "reading"];
    if (!validTabs.includes(tabId)) tabId = "overview";
    state.activeTab = tabId;
    saveState();

    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tabId);
    });
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === "panel-" + tabId);
    });

    if (tabId === "overview") {
      refreshOverviewStats();
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function initHeaderAndNav() {
    applyTheme(state.theme);

    document.getElementById("theme-toggle-btn").addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      applyTheme(state.theme);
      saveState();
    });

    const targetSelect = document.getElementById("target-band-select");
    targetSelect.value = Number(state.targetBand).toFixed(1);
    targetSelect.addEventListener("change", () => {
      state.targetBand = parseFloat(targetSelect.value);
      saveState();
      updateCalculatorResults();
      refreshOverviewStats();
      showToast("Target band updated to " + state.targetBand.toFixed(1));
    });

    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    document.querySelectorAll(".module-launch-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.goto));
    });

    document.getElementById("brand-home-link").addEventListener("click", (e) => {
      e.preventDefault();
      switchTab("overview");
    });

    document.getElementById("reset-all-progress-btn").addEventListener("click", () => {
      if (!window.confirm("Reset all saved drafts, mastered flashcards, and mock score logs?")) return;
      localStorage.removeItem(STORAGE_KEY);
      state = structuredCloneFallback(DEFAULT_STATE);
      window.location.reload();
    });
  }

  // ==================== 1. OVERVIEW & SPOTLIGHT ====================
  function renderSpotlightWord() {
    const list = DATA.vocabulary;
    const item = list[state.wotdIndex % list.length];
    document.getElementById("wotd-word").textContent = item.word;
    document.getElementById("wotd-ipa").textContent = item.ipa;
    document.getElementById("wotd-pos").textContent = item.pos;
    document.getElementById("wotd-band").textContent = item.band;
    document.getElementById("wotd-def").textContent = item.definition;
    document.getElementById("wotd-example").textContent = "“" + item.example + "”";
  }

  function initOverview() {
    renderSpotlightWord();

    document.getElementById("wotd-speak-btn").addEventListener("click", () => {
      const item = DATA.vocabulary[state.wotdIndex % DATA.vocabulary.length];
      speakText(item.word);
    });

    document.getElementById("wotd-shuffle-btn").addEventListener("click", () => {
      state.wotdIndex = (state.wotdIndex + 1 + Math.floor(Math.random() * (DATA.vocabulary.length - 1))) % DATA.vocabulary.length;
      saveState();
      renderSpotlightWord();
    });
  }

  function countWords(text) {
    const trimmed = (text || "").trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
  }

  function refreshOverviewStats() {
    const overall = computeOverallBand();
    document.getElementById("stat-overall-band").textContent = overall.toFixed(1);

    const diff = +(state.targetBand - overall).toFixed(1);
    const gapEl = document.getElementById("stat-target-gap");
    if (diff <= 0) {
      gapEl.textContent = "Target " + state.targetBand.toFixed(1) + " achieved ✓";
    } else {
      gapEl.textContent = diff.toFixed(1) + " band to " + state.targetBand.toFixed(1) + " goal";
    }

    const totalDraftWords = Object.values(state.writing.drafts || {}).reduce(
      (sum, text) => sum + countWords(text),
      0
    );
    document.getElementById("stat-words-written").textContent = String(totalDraftWords);

    document.getElementById("stat-vocab-mastered").textContent =
      state.vocab.masteredIds.length + " / " + DATA.vocabulary.length;

    document.getElementById("stat-cards-practiced").textContent =
      state.speaking.practicedIds.length + " / " + DATA.speakingCards.length;

    document.getElementById("stat-reading-score").textContent =
      state.reading.bestScore !== null
        ? state.reading.bestScore + " / " + DATA.readingMiniTest.questions.length
        : "-- / " + DATA.readingMiniTest.questions.length;
  }

  // ==================== 2. OFFICIAL BAND SCORE CALCULATOR ====================
  function rawToListeningBand(raw) {
    if (raw >= 39) return 9.0;
    if (raw >= 37) return 8.5;
    if (raw >= 35) return 8.0;
    if (raw >= 32) return 7.5;
    if (raw >= 30) return 7.0;
    if (raw >= 26) return 6.5;
    if (raw >= 23) return 6.0;
    if (raw >= 18) return 5.5;
    if (raw >= 16) return 5.0;
    if (raw >= 13) return 4.5;
    if (raw >= 10) return 4.0;
    if (raw >= 8) return 3.5;
    if (raw >= 6) return 3.0;
    if (raw >= 4) return 2.5;
    if (raw >= 2) return 2.0;
    if (raw === 1) return 1.0;
    return 0.0;
  }

  function rawToReadingBand(raw, moduleType) {
    if (moduleType === "general") {
      if (raw >= 40) return 9.0;
      if (raw >= 39) return 8.5;
      if (raw >= 37) return 8.0;
      if (raw >= 36) return 7.5;
      if (raw >= 34) return 7.0;
      if (raw >= 32) return 6.5;
      if (raw >= 30) return 6.0;
      if (raw >= 27) return 5.5;
      if (raw >= 23) return 5.0;
      if (raw >= 19) return 4.5;
      if (raw >= 15) return 4.0;
      if (raw >= 12) return 3.5;
      if (raw >= 9) return 3.0;
      if (raw >= 6) return 2.5;
      if (raw >= 3) return 2.0;
      if (raw >= 1) return 1.0;
      return 0.0;
    }
    // Academic Reading
    if (raw >= 39) return 9.0;
    if (raw >= 37) return 8.5;
    if (raw >= 35) return 8.0;
    if (raw >= 33) return 7.5;
    if (raw >= 30) return 7.0;
    if (raw >= 27) return 6.5;
    if (raw >= 23) return 6.0;
    if (raw >= 19) return 5.5;
    if (raw >= 15) return 5.0;
    if (raw >= 13) return 4.5;
    if (raw >= 10) return 4.0;
    if (raw >= 8) return 3.5;
    if (raw >= 6) return 3.0;
    if (raw >= 4) return 2.5;
    if (raw >= 2) return 2.0;
    if (raw === 1) return 1.0;
    return 0.0;
  }

  function roundOverallBand(mean) {
    // Official IELTS 4-skill rounding: .25 -> .5, .75 -> next whole band
    return Math.floor(mean * 2 + 0.5) / 2;
  }

  function computeOverallBand() {
    const c = state.calc;
    const mean = (c.listeningBand + c.readingBand + c.writingBand + c.speakingBand) / 4;
    return roundOverallBand(mean);
  }

  function getCefrDescription(band) {
    if (band >= 8.5) return "CEFR C2 — Mastery / Near-Native Precision";
    if (band >= 7.0) return "CEFR C1 — Effective Operational Proficiency";
    if (band >= 5.5) return "CEFR B2 — Vantage / Independent Academic User";
    if (band >= 4.0) return "CEFR B1 — Threshold / Intermediate User";
    return "CEFR A2 — Waystage / Foundation User";
  }

  function populateBandSelect(selectEl, includeHalf, initialVal) {
    selectEl.innerHTML = "";
    const step = includeHalf ? 0.5 : 1.0;
    for (let b = 9.0; b >= 0.0; b -= step) {
      const opt = document.createElement("option");
      opt.value = b.toFixed(1);
      opt.textContent = b.toFixed(1);
      selectEl.appendChild(opt);
    }
    selectEl.value = Number(initialVal).toFixed(1);
  }

  function updateCalculatorResults() {
    const c = state.calc;
    const mean = (c.listeningBand + c.readingBand + c.writingBand + c.speakingBand) / 4;
    const overall = roundOverallBand(mean);

    document.getElementById("calc-overall-display").textContent = overall.toFixed(1);
    document.getElementById("calc-raw-average").textContent =
      "Exact 4-skill mean: " + mean.toFixed(3).replace(/0+$/, "").replace(/\.$/, ".0") + " → Official Band " + overall.toFixed(1);
    document.getElementById("calc-cefr-badge").textContent = getCefrDescription(overall);

    const skills = [
      { name: "Listening", score: c.listeningBand },
      { name: "Reading", score: c.readingBand },
      { name: "Writing", score: c.writingBand },
      { name: "Speaking", score: c.speakingBand }
    ].sort((a, b) => a.score - b.score);

    const weakest = skills[0];
    const gap = +(state.targetBand - overall).toFixed(1);
    const adviceEl = document.getElementById("calc-target-feedback");

    if (gap <= 0) {
      adviceEl.textContent =
        "You meet or exceed your Target Band " +
        state.targetBand.toFixed(1) +
        "! Maintain consistency across " +
        weakest.name +
        " (" +
        weakest.score.toFixed(1) +
        ") under timed conditions.";
    } else {
      const sumNeededForTarget = (state.targetBand - 0.25) * 4;
      const currentSum = c.listeningBand + c.readingBand + c.writingBand + c.speakingBand;
      const extraPoints = Math.max(0.5, Math.ceil((sumNeededForTarget - currentSum) * 2) / 2);
      adviceEl.textContent =
        "You need +" +
        extraPoints.toFixed(1) +
        " cumulative sub-band points across the four papers to reach Overall " +
        state.targetBand.toFixed(1) +
        ". Highest leverage focus: " +
        weakest.name +
        " (currently " +
        weakest.score.toFixed(1) +
        ").";
    }
  }

  function renderScoreHistory() {
    const listEl = document.getElementById("score-history-list");
    listEl.innerHTML = "";
    if (!state.scoreLog.length) {
      const empty = document.createElement("li");
      empty.className = "skill-caption";
      empty.textContent = "No saved mock scores yet. Click 'Save Mock Score to Log' to track progress.";
      listEl.appendChild(empty);
      return;
    }

    state.scoreLog.slice(0, 8).forEach((entry) => {
      const li = document.createElement("li");
      li.className = "history-item";
      const left = document.createElement("span");
      left.textContent = entry.date + " • " + (entry.module === "general" ? "GT" : "Acad");
      const right = document.createElement("strong");
      right.className = "mono";
      right.textContent =
        "L" + entry.L + " R" + entry.R + " W" + entry.W + " S" + entry.S + " → " + entry.overall;
      li.appendChild(left);
      li.appendChild(right);
      listEl.appendChild(li);
    });
  }

  function initCalculator() {
    const lSelect = document.getElementById("calc-listening-band");
    const rSelect = document.getElementById("calc-reading-band");
    const wSelect = document.getElementById("calc-writing-band");
    const sSelect = document.getElementById("calc-speaking-band");

    populateBandSelect(lSelect, true, state.calc.listeningBand);
    populateBandSelect(rSelect, true, state.calc.readingBand);
    populateBandSelect(wSelect, true, state.calc.writingBand);
    populateBandSelect(sSelect, true, state.calc.speakingBand);

    // Rubric sub-criteria dropdowns (integer bands 0-9 per official IELTS criterion descriptors)
    ["wr-ta", "wr-cc", "wr-lr", "wr-gra"].forEach((id) => {
      const el = document.getElementById(id);
      populateBandSelect(el, false, Math.round(state.calc.writingBand));
      el.addEventListener("change", () => {
        const vals = ["wr-ta", "wr-cc", "wr-lr", "wr-gra"].map((k) =>
          parseFloat(document.getElementById(k).value)
        );
        // Individual Writing/Speaking criteria mean rounds down on .25/.75 in official IELTS
        const rounded = Math.floor(((vals[0] + vals[1] + vals[2] + vals[3]) / 4) * 2) / 2;
        state.calc.writingBand = rounded;
        wSelect.value = rounded.toFixed(1);
        saveState();
        updateCalculatorResults();
      });
    });

    ["sp-fc", "sp-lr", "sp-gra", "sp-p"].forEach((id) => {
      const el = document.getElementById(id);
      populateBandSelect(el, false, Math.round(state.calc.speakingBand));
      el.addEventListener("change", () => {
        const vals = ["sp-fc", "sp-lr", "sp-gra", "sp-p"].map((k) =>
          parseFloat(document.getElementById(k).value)
        );
        const rounded = Math.floor(((vals[0] + vals[1] + vals[2] + vals[3]) / 4) * 2) / 2;
        state.calc.speakingBand = rounded;
        sSelect.value = rounded.toFixed(1);
        saveState();
        updateCalculatorResults();
      });
    });

    const lRaw = document.getElementById("calc-listening-raw");
    const lRawVal = document.getElementById("calc-listening-raw-val");
    const rRaw = document.getElementById("calc-reading-raw");
    const rRawVal = document.getElementById("calc-reading-raw-val");

    lRaw.value = state.calc.listeningRaw;
    lRawVal.textContent = state.calc.listeningRaw;
    rRaw.value = state.calc.readingRaw;
    rRawVal.textContent = state.calc.readingRaw;

    function syncModuleButtons() {
      document.querySelectorAll(".calc-module-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.module === state.calc.module);
      });
      document.getElementById("calc-reading-table-label").textContent =
        state.calc.module === "general" ? "General Training Table" : "Academic Table";
    }
    syncModuleButtons();

    document.querySelectorAll(".calc-module-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.calc.module = btn.dataset.module;
        state.calc.readingBand = rawToReadingBand(state.calc.readingRaw, state.calc.module);
        rSelect.value = state.calc.readingBand.toFixed(1);
        syncModuleButtons();
        saveState();
        updateCalculatorResults();
      });
    });

    lRaw.addEventListener("input", () => {
      const raw = parseInt(lRaw.value, 10);
      state.calc.listeningRaw = raw;
      lRawVal.textContent = String(raw);
      state.calc.listeningBand = rawToListeningBand(raw);
      lSelect.value = state.calc.listeningBand.toFixed(1);
      saveState();
      updateCalculatorResults();
    });

    rRaw.addEventListener("input", () => {
      const raw = parseInt(rRaw.value, 10);
      state.calc.readingRaw = raw;
      rRawVal.textContent = String(raw);
      state.calc.readingBand = rawToReadingBand(raw, state.calc.module);
      rSelect.value = state.calc.readingBand.toFixed(1);
      saveState();
      updateCalculatorResults();
    });

    lSelect.addEventListener("change", () => {
      state.calc.listeningBand = parseFloat(lSelect.value);
      saveState();
      updateCalculatorResults();
    });

    rSelect.addEventListener("change", () => {
      state.calc.readingBand = parseFloat(rSelect.value);
      saveState();
      updateCalculatorResults();
    });

    wSelect.addEventListener("change", () => {
      state.calc.writingBand = parseFloat(wSelect.value);
      saveState();
      updateCalculatorResults();
    });

    sSelect.addEventListener("change", () => {
      state.calc.speakingBand = parseFloat(sSelect.value);
      saveState();
      updateCalculatorResults();
    });

    // Rubric collapsible toggles
    document.getElementById("writing-rubric-toggle").addEventListener("click", (e) => {
      const box = document.getElementById("writing-rubric-box");
      const hidden = box.classList.toggle("hidden");
      e.currentTarget.setAttribute("aria-expanded", String(!hidden));
    });

    document.getElementById("speaking-rubric-toggle").addEventListener("click", (e) => {
      const box = document.getElementById("speaking-rubric-box");
      const hidden = box.classList.toggle("hidden");
      e.currentTarget.setAttribute("aria-expanded", String(!hidden));
    });

    document.getElementById("save-score-log-btn").addEventListener("click", () => {
      const overall = computeOverallBand();
      const now = new Date();
      const dateLabel = now.toLocaleDateString(undefined, { month: "short", day: "numeric" });
      state.scoreLog.unshift({
        date: dateLabel,
        module: state.calc.module,
        L: state.calc.listeningBand.toFixed(1),
        R: state.calc.readingBand.toFixed(1),
        W: state.calc.writingBand.toFixed(1),
        S: state.calc.speakingBand.toFixed(1),
        overall: overall.toFixed(1)
      });
      saveState();
      renderScoreHistory();
      showToast("Saved Overall Band " + overall.toFixed(1) + " to log");
    });

    document.getElementById("clear-score-log-btn").addEventListener("click", () => {
      state.scoreLog = [];
      saveState();
      renderScoreHistory();
    });

    updateCalculatorResults();
    renderScoreHistory();
  }

  // ==================== 3. WRITING STUDIO ====================
  let writingTimerInterval = null;
  let writingRemainingSec = 40 * 60;

  function getFilteredWritingPrompts() {
    return DATA.writingPrompts.filter((p) => p.task === state.writing.activeTask);
  }

  function getCurrentWritingPrompt() {
    return (
      DATA.writingPrompts.find((p) => p.id === state.writing.promptId) ||
      getFilteredWritingPrompts()[0]
    );
  }

  function updateWritingTimerDisplay() {
    const el = document.getElementById("writing-timer-display");
    el.textContent = formatMMSS(writingRemainingSec);
    el.classList.toggle("warning", writingRemainingSec <= 300 && writingRemainingSec > 60);
    el.classList.toggle("danger", writingRemainingSec <= 60);
  }

  function resetWritingTimerForPrompt(promptObj) {
    clearInterval(writingTimerInterval);
    writingTimerInterval = null;
    writingRemainingSec = (promptObj.minutes || 40) * 60;
    updateWritingTimerDisplay();
  }

  function analyzeEssay() {
    const promptObj = getCurrentWritingPrompt();
    const text = document.getElementById("writing-editor").value;
    state.writing.drafts[promptObj.id] = text;
    saveState();

    const trimmed = text.trim();
    const words = trimmed ? trimmed.split(/\s+/) : [];
    const wordCount = words.length;

    const paragraphs = trimmed
      ? trimmed.split(/\n\s*\n/).filter((p) => p.trim().length > 0).length
      : 0;

    const sentences = trimmed
      ? trimmed.split(/[.!?]+/).filter((s) => s.trim().length > 2).length
      : 0;

    const lowerText = text.toLowerCase();
    let linkerHits = 0;
    const detectedLinkers = [];
    ACADEMIC_LINKERS.forEach((phrase) => {
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp("\\b" + escaped + "\\b", "gi");
      const matches = lowerText.match(regex);
      if (matches) {
        linkerHits += matches.length;
        detectedLinkers.push(phrase);
      }
    });

    const cleanedTokens = words
      .map((w) => w.toLowerCase().replace(/[^a-z'-]/g, ""))
      .filter((w) => w.length > 2);
    const uniqueSet = new Set(cleanedTokens);
    const varietyPct = cleanedTokens.length
      ? Math.round((uniqueSet.size / cleanedTokens.length) * 100)
      : 0;

    // Detect repeated content words (length >= 5, not stopwords, count >= 5)
    const freq = {};
    cleanedTokens.forEach((tok) => {
      if (tok.length >= 5 && !STOPWORDS.has(tok)) {
        freq[tok] = (freq[tok] || 0) + 1;
      }
    });
    const overused = Object.entries(freq)
      .filter(([, count]) => count >= 5)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);

    // Update DOM metrics
    document.getElementById("writing-word-count").textContent = String(wordCount);
    document.getElementById("writing-min-label").textContent = "/ " + promptObj.minWords;
    document.getElementById("writing-para-count").textContent = String(paragraphs);
    document.getElementById("writing-sentence-count").textContent = String(sentences);
    document.getElementById("writing-linker-count").textContent = String(linkerHits);
    document.getElementById("writing-vocab-variety").textContent = varietyPct + "%";

    const fill = document.getElementById("writing-word-progress");
    const pct = Math.min(100, Math.round((wordCount / promptObj.minWords) * 100));
    fill.style.width = pct + "%";
    fill.classList.toggle("reached", wordCount >= promptObj.minWords);

    // Build live coaching pills
    const pillsBox = document.getElementById("writing-feedback-pills");
    pillsBox.innerHTML = "";

    function addPill(msg, cls) {
      const span = document.createElement("span");
      span.className = "feedback-pill" + (cls ? " " + cls : "");
      span.textContent = msg;
      pillsBox.appendChild(span);
    }

    if (wordCount === 0) {
      addPill("Tip: Click any collocation in the Blueprint panel to insert it directly into your essay.");
    } else {
      if (wordCount >= promptObj.minWords) {
        addPill("✓ Word target met (" + wordCount + "/" + promptObj.minWords + "w)", "good");
      } else {
        addPill(promptObj.minWords - wordCount + " more words needed to reach minimum length", "warn");
      }

      if (paragraphs >= 4 && paragraphs <= 5) {
        addPill("✓ Ideal 4–5 paragraph essay structure", "good");
      } else if (wordCount > 80 && paragraphs < 3) {
        addPill("Separate paragraphs with a blank line for clear Coherence & Cohesion", "warn");
      }

      if (detectedLinkers.length >= 3) {
        addPill("✓ Cohesive devices: " + detectedLinkers.slice(0, 4).join(", "), "good");
      } else if (wordCount > 100) {
        addPill("Add formal discourse markers (e.g., conversly, furthermore, notwithstanding)", "warn");
      }

      if (overused.length) {
        addPill(
          "Repetition check: " +
            overused.map(([w, c]) => "“" + w + "” (" + c + "×)").join(", ") +
            " — consider synonyms",
          "warn"
        );
      }
    }
  }

  function renderWritingPrompt() {
    const filtered = getFilteredWritingPrompts();
    if (!filtered.some((p) => p.id === state.writing.promptId)) {
      state.writing.promptId = filtered[0].id;
    }
    const promptObj = getCurrentWritingPrompt();

    const select = document.getElementById("writing-prompt-select");
    select.innerHTML = "";
    filtered.forEach((p) => {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.category + " — " + p.type;
      select.appendChild(opt);
    });
    select.value = promptObj.id;

    document.getElementById("writing-category-badge").textContent = promptObj.category;
    document.getElementById("writing-type-badge").textContent = promptObj.type;
    document.getElementById("writing-target-badge").textContent =
      promptObj.minutes + " mins • Min " + promptObj.minWords + " words";
    document.getElementById("writing-prompt-text").textContent = promptObj.prompt;

    const outlineList = document.getElementById("writing-outline-list");
    outlineList.innerHTML = "";
    promptObj.outline.forEach((step) => {
      const li = document.createElement("li");
      li.textContent = step;
      outlineList.appendChild(li);
    });

    const chipsWrap = document.getElementById("writing-collocations-chips");
    chipsWrap.innerHTML = "";
    promptObj.collocations.forEach((phrase) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip";
      btn.textContent = "+ " + phrase;
      btn.addEventListener("click", () => {
        const editor = document.getElementById("writing-editor");
        const start = editor.selectionStart || editor.value.length;
        const end = editor.selectionEnd || editor.value.length;
        const before = editor.value.slice(0, start);
        const after = editor.value.slice(end);
        const spacer = before.length && !/\s$/.test(before) ? " " : "";
        editor.value = before + spacer + phrase + after;
        editor.focus();
        const cursor = (before + spacer + phrase).length;
        editor.setSelectionRange(cursor, cursor);
        analyzeEssay();
      });
      chipsWrap.appendChild(btn);
    });

    document.getElementById("writing-editor").value = state.writing.drafts[promptObj.id] || "";
    resetWritingTimerForPrompt(promptObj);
    analyzeEssay();
  }

  function initWritingStudio() {
    document.querySelectorAll(".writing-task-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.task === state.writing.activeTask);
      btn.addEventListener("click", () => {
        state.writing.activeTask = btn.dataset.task;
        document.querySelectorAll(".writing-task-btn").forEach((b) =>
          b.classList.toggle("active", b.dataset.task === state.writing.activeTask)
        );
        saveState();
        renderWritingPrompt();
      });
    });

    document.getElementById("writing-prompt-select").addEventListener("change", (e) => {
      state.writing.promptId = e.target.value;
      saveState();
      renderWritingPrompt();
    });

    document.getElementById("random-prompt-btn").addEventListener("click", () => {
      const pool = getFilteredWritingPrompts().filter((p) => p.id !== state.writing.promptId);
      if (!pool.length) return;
      state.writing.promptId = pool[Math.floor(Math.random() * pool.length)].id;
      saveState();
      renderWritingPrompt();
    });

    document.getElementById("toggle-outline-btn").addEventListener("click", (e) => {
      const panel = document.getElementById("writing-outline-panel");
      const hidden = panel.classList.toggle("hidden");
      e.currentTarget.setAttribute("aria-expanded", String(!hidden));
    });

    document.getElementById("writing-editor").addEventListener("input", analyzeEssay);

    document.getElementById("writing-timer-start").addEventListener("click", () => {
      if (writingTimerInterval) return;
      if (writingRemainingSec <= 0) {
        writingRemainingSec = getCurrentWritingPrompt().minutes * 60;
      }
      writingTimerInterval = setInterval(() => {
        writingRemainingSec -= 1;
        updateWritingTimerDisplay();
        if (writingRemainingSec <= 0) {
          clearInterval(writingTimerInterval);
          writingTimerInterval = null;
          playExamChime();
          showToast("Time is up! Put your pen down and review your word count.");
        }
      }, 1000);
    });

    document.getElementById("writing-timer-pause").addEventListener("click", () => {
      clearInterval(writingTimerInterval);
      writingTimerInterval = null;
    });

    document.getElementById("writing-timer-reset").addEventListener("click", () => {
      resetWritingTimerForPrompt(getCurrentWritingPrompt());
    });

    document.getElementById("writing-copy-btn").addEventListener("click", async () => {
      const text = document.getElementById("writing-editor").value;
      if (!text.trim()) {
        showToast("Write something first before copying.");
        return;
      }
      try {
        await navigator.clipboard.writeText(text);
        showToast("Copied response to clipboard");
      } catch (_) {
        showToast("Unable to access clipboard");
      }
    });

    document.getElementById("writing-download-btn").addEventListener("click", () => {
      const promptObj = getCurrentWritingPrompt();
      const text = document.getElementById("writing-editor").value;
      const wc = countWords(text);
      const content =
        "BandNine IELTS Writing Export\n" +
        "Task: " + promptObj.category + " (" + promptObj.type + ")\n" +
        "Word Count: " + wc + " words\n" +
        "----------------------------------------\n" +
        "PROMPT:\n" + promptObj.prompt + "\n" +
        "----------------------------------------\n\n" +
        "RESPONSE:\n" + text + "\n";

      const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "ielts-" + promptObj.id + ".txt";
      a.click();
      URL.revokeObjectURL(url);
      showToast("Exported response as .txt");
    });

    document.getElementById("writing-clear-btn").addEventListener("click", () => {
      const editor = document.getElementById("writing-editor");
      if (!editor.value.trim()) return;
      if (!window.confirm("Clear your current draft for this prompt?")) return;
      editor.value = "";
      analyzeEssay();
    });

    renderWritingPrompt();
  }

  // ==================== 4. SPEAKING SIMULATOR & RECORDER ====================
  const RING_CIRCUMFERENCE = 2 * Math.PI * 72; // r=72 => ~452.39
  let spStage = "prep"; // 'prep' (60s) | 'speak' (120s)
  let spTotalSec = 60;
  let spRemainingSec = 60;
  let spInterval = null;

  let mediaRecorder = null;
  let recordedChunks = [];

  function getFilteredSpeakingCards() {
    if (state.speaking.partFilter === "all") return DATA.speakingCards;
    return DATA.speakingCards.filter((c) => c.part === state.speaking.partFilter);
  }

  function getCurrentSpeakingCard() {
    return (
      DATA.speakingCards.find((c) => c.id === state.speaking.cardId) ||
      getFilteredSpeakingCards()[0]
    );
  }

  function updateSpeakingRingUI() {
    document.getElementById("sp-timer-display").textContent = formatMMSS(spRemainingSec);
    document.getElementById("sp-timer-stage-label").textContent =
      spStage === "prep" ? "PREPARE" : "SPEAK NOW";

    const ring = document.getElementById("sp-timer-ring-progress");
    const fraction = spTotalSec > 0 ? spRemainingSec / spTotalSec : 0;
    const offset = RING_CIRCUMFERENCE * (1 - fraction);
    ring.style.strokeDasharray = String(RING_CIRCUMFERENCE);
    ring.style.strokeDashoffset = String(offset);
    ring.classList.toggle("speak-stage", spStage === "speak");

    document.getElementById("sp-timer-prep-btn").classList.toggle("active", spStage === "prep");
    document.getElementById("sp-timer-speak-btn").classList.toggle("active", spStage === "speak");
    document.getElementById("sp-timer-start").textContent = spInterval ? "Pause" : "Start Timer";
  }

  function setSpeakingTimerStage(stage, autoStart) {
    clearInterval(spInterval);
    spInterval = null;
    spStage = stage;
    spTotalSec = stage === "prep" ? 60 : 120;
    spRemainingSec = spTotalSec;
    updateSpeakingRingUI();
    if (autoStart) toggleSpeakingTimer();
  }

  function toggleSpeakingTimer() {
    if (spInterval) {
      clearInterval(spInterval);
      spInterval = null;
      updateSpeakingRingUI();
      return;
    }
    if (spRemainingSec <= 0) {
      spRemainingSec = spTotalSec;
    }
    spInterval = setInterval(() => {
      spRemainingSec -= 1;
      updateSpeakingRingUI();
      if (spRemainingSec <= 0) {
        clearInterval(spInterval);
        spInterval = null;
        playExamChime();
        const autoNext = document.getElementById("sp-auto-transition-chk").checked;
        if (spStage === "prep" && autoNext) {
          showToast("1-minute prep complete — starting 2-minute speaking turn!");
          setSpeakingTimerStage("speak", true);
        } else {
          updateSpeakingRingUI();
          showToast(spStage === "prep" ? "Preparation minute finished!" : "2-minute speaking turn complete!");
        }
      }
    }, 1000);
    updateSpeakingRingUI();
  }

  function renderSpeakingCard() {
    const filtered = getFilteredSpeakingCards();
    if (!filtered.some((c) => c.id === state.speaking.cardId)) {
      state.speaking.cardId = filtered[0].id;
    }
    const card = getCurrentSpeakingCard();

    const select = document.getElementById("speaking-card-select");
    select.innerHTML = "";
    filtered.forEach((c) => {
      const opt = document.createElement("option");
      opt.value = c.id;
      opt.textContent = c.part + " • " + c.topic;
      select.appendChild(opt);
    });
    select.value = card.id;

    document.getElementById("speaking-part-badge").textContent = card.part;
    document.getElementById("speaking-topic-badge").textContent = card.topic;
    document.getElementById("speaking-card-title").textContent = card.title;

    const isPracticed = state.speaking.practicedIds.includes(card.id);
    document.getElementById("speaking-practiced-badge").classList.toggle("hidden", !isPracticed);
    document.getElementById("speaking-mark-practiced-btn").textContent = isPracticed
      ? "Unmark Practiced"
      : "Mark Practiced";

    const promptsEl = document.getElementById("speaking-prompts-list");
    promptsEl.innerHTML = "";
    card.prompts.forEach((item) => {
      const li = document.createElement("li");
      li.textContent = item;
      promptsEl.appendChild(li);
    });

    const tipsEl = document.getElementById("sp-tips-list");
    tipsEl.innerHTML = "";
    card.band8Tips.forEach((tip) => {
      const li = document.createElement("li");
      li.textContent = tip;
      tipsEl.appendChild(li);
    });

    const followEl = document.getElementById("sp-followup-list");
    followEl.innerHTML = "";
    card.followUpPart3.forEach((q) => {
      const li = document.createElement("li");
      li.textContent = q;
      followEl.appendChild(li);
    });

    document.getElementById("sp-notes-input").value = state.speaking.notes[card.id] || "";
  }

  function initSpeakingSimulator() {
    document.querySelectorAll(".speaking-part-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.part === state.speaking.partFilter);
      btn.addEventListener("click", () => {
        state.speaking.partFilter = btn.dataset.part;
        document.querySelectorAll(".speaking-part-btn").forEach((b) =>
          b.classList.toggle("active", b.dataset.part === state.speaking.partFilter)
        );
        saveState();
        renderSpeakingCard();
      });
    });

    document.getElementById("speaking-card-select").addEventListener("change", (e) => {
      state.speaking.cardId = e.target.value;
      saveState();
      renderSpeakingCard();
    });

    document.getElementById("speaking-random-btn").addEventListener("click", () => {
      const pool = getFilteredSpeakingCards().filter((c) => c.id !== state.speaking.cardId);
      if (!pool.length) return;
      state.speaking.cardId = pool[Math.floor(Math.random() * pool.length)].id;
      saveState();
      renderSpeakingCard();
    });

    document.getElementById("speaking-mark-practiced-btn").addEventListener("click", () => {
      const card = getCurrentSpeakingCard();
      const idx = state.speaking.practicedIds.indexOf(card.id);
      if (idx >= 0) {
        state.speaking.practicedIds.splice(idx, 1);
      } else {
        state.speaking.practicedIds.push(card.id);
        showToast("Marked cue card as practiced ✓");
      }
      saveState();
      renderSpeakingCard();
    });

    document.getElementById("sp-tips-toggle").addEventListener("click", (e) => {
      const panel = document.getElementById("sp-tips-panel");
      const hidden = panel.classList.toggle("hidden");
      e.currentTarget.setAttribute("aria-expanded", String(!hidden));
    });

    document.getElementById("sp-notes-input").addEventListener("input", (e) => {
      const card = getCurrentSpeakingCard();
      state.speaking.notes[card.id] = e.target.value;
      saveState();
    });

    document.getElementById("sp-timer-prep-btn").addEventListener("click", () =>
      setSpeakingTimerStage("prep", false)
    );
    document.getElementById("sp-timer-speak-btn").addEventListener("click", () =>
      setSpeakingTimerStage("speak", false)
    );
    document.getElementById("sp-timer-start").addEventListener("click", toggleSpeakingTimer);
    document.getElementById("sp-timer-reset").addEventListener("click", () =>
      setSpeakingTimerStage(spStage, false)
    );

    // Optional Microphone Voice Recorder
    const recBtn = document.getElementById("sp-record-btn");
    const stopBtn = document.getElementById("sp-stop-record-btn");
    const statusEl = document.getElementById("sp-record-status");
    const playerEl = document.getElementById("sp-audio-player");

    recBtn.addEventListener("click", async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
        statusEl.textContent = "Mic unsupported in this browser";
        showToast("Audio recording is not supported in this browser.");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        recordedChunks = [];
        mediaRecorder = new MediaRecorder(stream);
        mediaRecorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) recordedChunks.push(ev.data);
        };
        mediaRecorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(recordedChunks, { type: "audio/webm" });
          playerEl.src = URL.createObjectURL(blob);
          playerEl.classList.remove("hidden");
          statusEl.textContent = "Playback ready";
          statusEl.classList.remove("recording");
        };
        mediaRecorder.start();
        recBtn.disabled = true;
        stopBtn.disabled = false;
        statusEl.textContent = "● Recording...";
        statusEl.classList.add("recording");
      } catch (_) {
        statusEl.textContent = "Mic permission declined";
        showToast("Allow microphone access to record your speaking practice.");
      }
    });

    stopBtn.addEventListener("click", () => {
      if (mediaRecorder && mediaRecorder.state !== "inactive") {
        mediaRecorder.stop();
      }
      recBtn.disabled = false;
      stopBtn.disabled = true;
    });

    updateSpeakingRingUI();
    renderSpeakingCard();
  }

  // ==================== 5. VOCABULARY FLASHCARDS & QUIZ ====================
  let filteredVocab = [];
  let quizScore = 0;
  let quizTotal = 0;
  let quizStreak = 0;
  let currentQuizTarget = null;

  function applyVocabFilters() {
    const q = (state.vocab.searchQuery || "").trim().toLowerCase();
    filteredVocab = DATA.vocabulary.filter((item) => {
      if (state.vocab.topicFilter !== "All" && item.topic !== state.vocab.topicFilter) {
        return false;
      }
      const isMastered = state.vocab.masteredIds.includes(item.id);
      if (state.vocab.statusFilter === "mastered" && !isMastered) return false;
      if (state.vocab.statusFilter === "unmastered" && isMastered) return false;
      if (q) {
        const haystack = (
          item.word + " " + item.definition + " " + item.collocations.join(" ")
        ).toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    if (state.vocab.currentIndex >= filteredVocab.length) {
      state.vocab.currentIndex = 0;
    }
    renderCurrentFlashcard();
  }

  function renderCurrentFlashcard() {
    const card3d = document.getElementById("vocab-card-3d");
    card3d.classList.remove("is-flipped");

    const counterEl = document.getElementById("vocab-counter-label");
    if (!filteredVocab.length) {
      counterEl.textContent = "0 matching cards";
      document.getElementById("vc-word").textContent = "No matching cards";
      document.getElementById("vc-ipa").textContent = "Try clearing filters";
      document.getElementById("vc-pos").textContent = "";
      document.getElementById("vc-definition").textContent = "Adjust your topic or mastery filter above.";
      document.getElementById("vc-example").textContent = "";
      document.getElementById("vc-collocations").innerHTML = "";
      document.getElementById("vc-synonyms").innerHTML = "";
      return;
    }

    const item = filteredVocab[state.vocab.currentIndex];
    const isMastered = state.vocab.masteredIds.includes(item.id);

    counterEl.textContent =
      "Card " + (state.vocab.currentIndex + 1) + " of " + filteredVocab.length +
      " • Mastered: " + state.vocab.masteredIds.length + "/" + DATA.vocabulary.length;

    document.getElementById("vc-topic").textContent = item.topic;
    document.getElementById("vc-band").textContent = item.band;
    document.getElementById("vc-mastered-indicator").classList.toggle("hidden", !isMastered);
    document.getElementById("vc-word").textContent = item.word;
    document.getElementById("vc-ipa").textContent = item.ipa;
    document.getElementById("vc-pos").textContent = item.pos;

    document.getElementById("vc-back-word").textContent = item.word + " (" + item.pos + ")";
    document.getElementById("vc-definition").textContent = item.definition;
    document.getElementById("vc-example").textContent = "“" + item.example + "”";

    const colWrap = document.getElementById("vc-collocations");
    colWrap.innerHTML = "";
    item.collocations.forEach((c) => {
      const span = document.createElement("span");
      span.className = "chip chip-navy";
      span.textContent = c;
      colWrap.appendChild(span);
    });

    const synWrap = document.getElementById("vc-synonyms");
    synWrap.innerHTML = "";
    item.synonyms.forEach((s) => {
      const span = document.createElement("span");
      span.className = "chip chip-subtle";
      span.textContent = s;
      synWrap.appendChild(span);
    });

    document.getElementById("vc-master-btn").textContent = isMastered
      ? "↺ Move to Review"
      : "✓ Mark Mastered";
  }

  function generateNextQuizQuestion() {
    const deck = DATA.vocabulary;
    currentQuizTarget = deck[Math.floor(Math.random() * deck.length)];

    document.getElementById("vq-question-prompt").textContent = currentQuizTarget.definition;

    // Mask word in example sentence as contextual clue
    const stem = currentQuizTarget.word.split(" ")[0].slice(0, 5);
    const maskRegex = new RegExp(stem + "[a-zA-Z-]*", "gi");
    const maskedExample = currentQuizTarget.example.replace(maskRegex, "________");
    document.getElementById("vq-example-clue").textContent = "Context clue: “" + maskedExample + "”";

    const distractors = deck
      .filter((w) => w.id !== currentQuizTarget.id)
      .sort(() => Math.random() - 0.5)
      .slice(0, 3);

    const choices = [currentQuizTarget, ...distractors].sort(() => Math.random() - 0.5);
    const grid = document.getElementById("vq-options-grid");
    grid.innerHTML = "";
    document.getElementById("vq-feedback-text").textContent = "";

    choices.forEach((choice) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "quiz-option-btn";
      btn.textContent = choice.word + " (" + choice.pos + ")";
      btn.addEventListener("click", () => handleQuizAnswer(btn, choice, grid));
      grid.appendChild(btn);
    });
  }

  function handleQuizAnswer(clickedBtn, choice, grid) {
    grid.querySelectorAll("button").forEach((b) => {
      b.disabled = true;
      if (b.textContent.startsWith(currentQuizTarget.word + " (")) {
        b.classList.add("correct");
      }
    });

    quizTotal += 1;
    const feedback = document.getElementById("vq-feedback-text");
    if (choice.id === currentQuizTarget.id) {
      quizScore += 1;
      quizStreak += 1;
      feedback.textContent = "Correct! Collocation: “" + currentQuizTarget.collocations[0] + "”";
    } else {
      clickedBtn.classList.add("wrong");
      quizStreak = 0;
      feedback.textContent =
        "Answer: " + currentQuizTarget.word + " — " + currentQuizTarget.collocations[0];
    }

    document.getElementById("vq-score-badge").textContent =
      "Score: " + quizScore + " / " + quizTotal;
    document.getElementById("vq-streak-badge").textContent = "Streak: " + quizStreak;
  }

  function initVocabulary() {
    const topics = ["All", ...Array.from(new Set(DATA.vocabulary.map((v) => v.topic)))];
    const chipContainer = document.getElementById("vocab-topic-filters");
    chipContainer.innerHTML = "";
    topics.forEach((topic) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "vocab-filter-chip" + (state.vocab.topicFilter === topic ? " active" : "");
      btn.textContent = topic;
      btn.addEventListener("click", () => {
        state.vocab.topicFilter = topic;
        state.vocab.currentIndex = 0;
        chipContainer.querySelectorAll(".vocab-filter-chip").forEach((c) =>
          c.classList.toggle("active", c.textContent === topic)
        );
        saveState();
        applyVocabFilters();
      });
      chipContainer.appendChild(btn);
    });

    const searchInput = document.getElementById("vocab-search-input");
    searchInput.value = state.vocab.searchQuery || "";
    searchInput.addEventListener("input", () => {
      state.vocab.searchQuery = searchInput.value;
      state.vocab.currentIndex = 0;
      applyVocabFilters();
    });

    const statusSelect = document.getElementById("vocab-status-filter");
    statusSelect.value = state.vocab.statusFilter;
    statusSelect.addEventListener("change", () => {
      state.vocab.statusFilter = statusSelect.value;
      state.vocab.currentIndex = 0;
      saveState();
      applyVocabFilters();
    });

    const card3d = document.getElementById("vocab-card-3d");
    card3d.addEventListener("click", (e) => {
      if (e.target.closest("#vc-speak-btn")) return;
      card3d.classList.toggle("is-flipped");
    });

    document.getElementById("vc-speak-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      if (!filteredVocab.length) return;
      speakText(filteredVocab[state.vocab.currentIndex].word);
    });

    document.getElementById("vc-flip-btn").addEventListener("click", () => {
      card3d.classList.toggle("is-flipped");
    });

    document.getElementById("vc-prev-btn").addEventListener("click", () => {
      if (!filteredVocab.length) return;
      state.vocab.currentIndex =
        (state.vocab.currentIndex - 1 + filteredVocab.length) % filteredVocab.length;
      renderCurrentFlashcard();
    });

    document.getElementById("vc-next-btn").addEventListener("click", () => {
      if (!filteredVocab.length) return;
      state.vocab.currentIndex = (state.vocab.currentIndex + 1) % filteredVocab.length;
      renderCurrentFlashcard();
    });

    document.getElementById("vc-shuffle-btn").addEventListener("click", () => {
      if (filteredVocab.length <= 1) return;
      filteredVocab.sort(() => Math.random() - 0.5);
      state.vocab.currentIndex = 0;
      renderCurrentFlashcard();
      showToast("Shuffled flashcard deck");
    });

    function toggleCurrentMastery() {
      if (!filteredVocab.length) return;
      const item = filteredVocab[state.vocab.currentIndex];
      const idx = state.vocab.masteredIds.indexOf(item.id);
      if (idx >= 0) {
        state.vocab.masteredIds.splice(idx, 1);
      } else {
        state.vocab.masteredIds.push(item.id);
      }
      saveState();
      applyVocabFilters();
    }

    document.getElementById("vc-master-btn").addEventListener("click", toggleCurrentMastery);

    // Keyboard shortcuts while on Vocabulary Flashcard tab
    document.addEventListener("keydown", (e) => {
      if (state.activeTab !== "vocab") return;
      if (document.getElementById("vocab-flashcard-view").classList.contains("hidden")) return;
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.code === "Space") {
        e.preventDefault();
        card3d.classList.toggle("is-flipped");
      } else if (e.code === "ArrowRight") {
        document.getElementById("vc-next-btn").click();
      } else if (e.code === "ArrowLeft") {
        document.getElementById("vc-prev-btn").click();
      } else if (e.code === "KeyM") {
        toggleCurrentMastery();
      }
    });

    // Mode switch: Flashcards vs Quiz
    const modeCardsBtn = document.getElementById("vocab-mode-cards");
    const modeQuizBtn = document.getElementById("vocab-mode-quiz");
    modeCardsBtn.addEventListener("click", () => {
      modeCardsBtn.classList.add("active");
      modeQuizBtn.classList.remove("active");
      document.getElementById("vocab-toolbar").classList.remove("hidden");
      document.getElementById("vocab-flashcard-view").classList.remove("hidden");
      document.getElementById("vocab-quiz-view").classList.add("hidden");
    });

    modeQuizBtn.addEventListener("click", () => {
      modeQuizBtn.classList.add("active");
      modeCardsBtn.classList.remove("active");
      document.getElementById("vocab-toolbar").classList.add("hidden");
      document.getElementById("vocab-flashcard-view").classList.add("hidden");
      document.getElementById("vocab-quiz-view").classList.remove("hidden");
      if (!currentQuizTarget) generateNextQuizQuestion();
    });

    document.getElementById("vq-next-btn").addEventListener("click", generateNextQuizQuestion);

    applyVocabFilters();
  }

  // ==================== 6. ACADEMIC READING MINI-TEST ====================
  let readingTimerInterval = null;
  let readingRemainingSec = DATA.readingMiniTest.recommendedMinutes * 60;

  function initReadingMiniTest() {
    const test = DATA.readingMiniTest;
    document.getElementById("reading-passage-meta").textContent = test.level;
    document.getElementById("reading-passage-title").textContent = test.title;

    const bodyEl = document.getElementById("reading-passage-body");
    bodyEl.innerHTML = "";
    test.paragraphs.forEach((p) => {
      const para = document.createElement("p");
      para.className = "passage-para";
      const badge = document.createElement("span");
      badge.className = "para-badge";
      badge.textContent = p.label;
      para.appendChild(badge);
      para.appendChild(document.createTextNode(p.text));
      bodyEl.appendChild(para);
    });

    const qStack = document.getElementById("reading-questions-list");
    function renderQuestions() {
      qStack.innerHTML = "";
      test.questions.forEach((q) => {
        const card = document.createElement("div");
        card.className = "reading-q-card";
        card.id = "card-" + q.id;

        const prompt = document.createElement("p");
        prompt.className = "reading-q-prompt";
        prompt.textContent = q.prompt;
        card.appendChild(prompt);

        const optsWrap = document.createElement("div");
        optsWrap.className =
          "reading-options-list" + (q.type === "tfng" ? " tfng-inline" : "");

        q.options.forEach((optText) => {
          const label = document.createElement("label");
          label.className = "reading-opt-label";
          const radio = document.createElement("input");
          radio.type = "radio";
          radio.name = q.id;
          radio.value = optText;
          label.appendChild(radio);
          label.appendChild(document.createTextNode(optText));
          optsWrap.appendChild(label);
        });

        card.appendChild(optsWrap);

        const exp = document.createElement("div");
        exp.className = "reading-explanation hidden";
        exp.id = "exp-" + q.id;
        card.appendChild(exp);

        qStack.appendChild(card);
      });
    }
    renderQuestions();

    document.getElementById("reading-check-btn").addEventListener("click", () => {
      let correct = 0;
      test.questions.forEach((q) => {
        const selected = document.querySelector('input[name="' + q.id + '"]:checked');
        const userVal = selected ? selected.value : null;
        const card = document.getElementById("card-" + q.id);
        const exp = document.getElementById("exp-" + q.id);

        card.classList.remove("graded-correct", "graded-wrong");
        if (userVal === q.answer) {
          correct += 1;
          card.classList.add("graded-correct");
          exp.innerHTML = "<strong>✓ Correct (" + q.answer + "):</strong> " + q.explanation;
        } else {
          card.classList.add("graded-wrong");
          exp.innerHTML =
            "<strong>✗ Answer: " +
            q.answer +
            "</strong> (You chose: " +
            (userVal || "None") +
            ") — " +
            q.explanation;
        }
        exp.classList.remove("hidden");
      });

      if (state.reading.bestScore === null || correct > state.reading.bestScore) {
        state.reading.bestScore = correct;
        saveState();
      }

      const banner = document.getElementById("reading-score-banner");
      banner.textContent =
        "Reading Result: " +
        correct +
        " / " +
        test.questions.length +
        " correct (" +
        Math.round((correct / test.questions.length) * 100) +
        "%) — Review the paragraph citations below.";
      banner.classList.remove("hidden");
      showToast("Scored " + correct + "/" + test.questions.length + " on Mini Reading");
    });

    document.getElementById("reading-reset-btn").addEventListener("click", () => {
      document.getElementById("reading-score-banner").classList.add("hidden");
      renderQuestions();
    });

    // Font size controls
    document.documentElement.style.setProperty(
      "--reading-font-size",
      state.reading.fontSizeRem + "rem"
    );
    document.getElementById("reading-font-inc").addEventListener("click", () => {
      state.reading.fontSizeRem = Math.min(1.4, +(state.reading.fontSizeRem + 0.08).toFixed(2));
      document.documentElement.style.setProperty(
        "--reading-font-size",
        state.reading.fontSizeRem + "rem"
      );
      saveState();
    });
    document.getElementById("reading-font-dec").addEventListener("click", () => {
      state.reading.fontSizeRem = Math.max(0.92, +(state.reading.fontSizeRem - 0.08).toFixed(2));
      document.documentElement.style.setProperty(
        "--reading-font-size",
        state.reading.fontSizeRem + "rem"
      );
      saveState();
    });

    // 15-minute Reading Timer
    const timerDisplay = document.getElementById("reading-timer-display");
    const timerToggle = document.getElementById("reading-timer-toggle");
    timerToggle.addEventListener("click", () => {
      if (readingTimerInterval) {
        clearInterval(readingTimerInterval);
        readingTimerInterval = null;
        timerToggle.textContent = "Resume";
        return;
      }
      if (readingRemainingSec <= 0) readingRemainingSec = test.recommendedMinutes * 60;
      timerToggle.textContent = "Pause";
      readingTimerInterval = setInterval(() => {
        readingRemainingSec -= 1;
        timerDisplay.textContent = formatMMSS(readingRemainingSec);
        if (readingRemainingSec <= 0) {
          clearInterval(readingTimerInterval);
          readingTimerInterval = null;
          timerToggle.textContent = "Start";
          playExamChime();
          showToast("15-minute Reading timer finished!");
        }
      }, 1000);
    });

    document.getElementById("reading-timer-reset").addEventListener("click", () => {
      clearInterval(readingTimerInterval);
      readingTimerInterval = null;
      readingRemainingSec = test.recommendedMinutes * 60;
      timerDisplay.textContent = formatMMSS(readingRemainingSec);
      timerToggle.textContent = "Start";
    });
  }

  // ==================== BOOTSTRAP ====================
  document.addEventListener("DOMContentLoaded", () => {
    initHeaderAndNav();
    initOverview();
    initCalculator();
    initWritingStudio();
    initSpeakingSimulator();
    initVocabulary();
    initReadingMiniTest();
    refreshOverviewStats();
    switchTab(state.activeTab || "overview");
  });
})();
