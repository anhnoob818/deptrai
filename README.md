# BandNine — All-in-One IELTS Study Hub

An interactive, zero-dependency **IELTS Preparation & Practice Web App** built for **GitHub Pages**. Practice all four IELTS skills in one place with official band score conversions, timed writing practice, speaking cue cards with prep/talk timers and optional voice playback, Band 8+ academic flashcards, and a Cambridge-style reading mini-test.

## Key Features

- **Official IELTS Band Score Calculator**
  - Supports both **Academic** and **General Training** reading conversion tables (`0–40` raw scores → `0.0–9.0` bands).
  - Exact IELTS 4-skill rounding rules (`.25` → `.5`, `.75` → next whole band) + CEFR level mapping (`B1`–`C2`).
  - Detailed **Writing & Speaking Criteria Estimator** across all 4 official rubric descriptors.
  - Persistent score history log saved locally in your browser.
- **Writing Studio (Task 1 & Task 2)**
  - Dedicated **20-minute (150+ words)** and **40-minute (250+ words)** exam timers with audio completion alert.
  - Curated prompt bank across major IELTS topics with collapsible **Band 8.5 Structural Outlines & Collocations**.
  - Live word, sentence, and paragraph counters, academic linker detection, lexical diversity stats, auto-save, and `.txt` export.
- **Speaking Simulator & Cue Cards (Parts 1, 2 & 3)**
  - Authentic **1-minute Preparation Timer** (with scratchpad notes) + **2-minute Speaking Timer** ring.
  - Optional in-browser **Voice Recorder & Playback** (`MediaRecorder` API) to self-evaluate fluency and pronunciation.
  - High-scoring idioms, discourse markers, and follow-up Part 3 discussion questions.
- **Band 8+ Academic Vocabulary Deck & Quiz**
  - 36 high-impact academic words & collocations grouped by IELTS themes (*Environment, Technology, Education, Society, Health, Linkers*).
  - 3D flip flashcards with keyboard shortcuts (`Space`, `←`, `→`, `M`), Web Speech pronunciation, mastery tracking, and an active **4-Choice Quiz Mode**.
- **Academic Reading Mini-Test**
  - Timed passage with **True / False / Not Given** & **Multiple Choice** questions, instant grading, and paragraph-referenced explanations.
- **Dark & Light Academic Theme**
  - Comfortable editorial light paper theme and low-glare night mode, with all progress persisted via `localStorage`.

## Project Structure

```text
├── index.html    # Main application layout & accessible UI sections
├── styles.css    # Responsive editorial styling, dark mode & 3D card animations
├── data.js       # Curated IELTS prompts, cue cards, vocabulary & reading test
├── app.js        # Calculators, timers, lexical analyzer, audio & state persistence
├── favicon.svg   # Application icon
└── README.md     # Project documentation
```

## Running Locally

No build step or package installation is needed. Open `index.html` directly in any modern browser, or serve locally with Python:

```bash
python -m http.server 8000
```

Then visit `http://localhost:8000`.

## Deploying on GitHub Pages

1. Push all files to the root of a GitHub repository (`main` branch).
2. Go to **Settings → Pages**.
3. Under **Build and deployment**, select **Deploy from a branch** → Branch: `main` / `(root)` → **Save**.
4. Your IELTS Study Hub will be live at `https://<your-username>.github.io/<repo-name>/`.
