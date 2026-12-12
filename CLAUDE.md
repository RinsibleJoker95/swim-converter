# Swim Time Converter

PROJECT: Swim time converter web app (one page, hosted free on GitHub Pages)

## Old project
- `old-replit/` is the old Replit app. It contains the full time standards charts (men/women, SCY/LCM, every event, every cut level).
- Use it only as a source for the standards data. Don't copy its database or server setup. The new app needs no backend.

## Design
- Install and use the apple-design skill:
  `npx skills add https://github.com/emilkowalski/skills --skill apple-design -a claude-code`
- Clean, calm, Apple-style. Must work well on a phone.

## Data
- Extract all standards from `old-replit/` into one file: `data/standards.csv`
- One row per gender + course + event (e.g. "M, SCY, 50 Free").
- One column per cut level, slowest to fastest. Blank cell means no cut.
- Times are text like `1:45.32`.
- LCM cuts are already converted from SCY in the charts. Keep them exactly as they are. The app never does any SCY-to-LCM math.
- The CSV may be updated later with 2026 standards.

## Engine (shared by both tabs)
- Place a time between the two cuts it falls between, as a fraction of that gap. Then find the same spot between the same two cuts in any other event, course or gender.
- Faster than the top cut or slower than the bottom cut: keep going past the end, using the gap between the two outermost cuts as the ruler.
- Report the highest cut the time beats, and how far under or over it is (e.g. "0.08 under Futures").

## Tab 1: Converter
- Inputs: gender, event, course, time.
- Output: 4 columns (Men SCY, Men LCM, Women SCY, Women LCM) with the equivalent time for every event.

## Tab 2: Ranker
- Paste a swimmer's unformatted times copied from their SwimCloud page.
- Parse each event and time, convert each to its Men's SCY 50 Free equivalent (for every gender and course), and show its highest cut (measured in its own gender, course and event).
- Sort fastest first.

## How it's built
- Plain static site, no build step: `index.html`, `styles.css`, `engine.js` (all conversion logic), `app.js` (UI). It loads `data/standards.csv` at runtime, so editing the CSV is all a standards update needs (new levels or events are picked up from the header and rows).
- Tests: `node tests/engine.test.js`
- Local preview: `python -m http.server 8765` (the CSV can't load from a `file://` URL).
- Repo: https://github.com/RinsibleJoker95/swim-converter, live at https://rinsiblejoker95.github.io/swim-converter/ (GitHub Pages from `main`, root).
- Ranker: every swim (SCY or LCM) converts to its Men's SCY 50 Free equivalent (for both genders) and ranks in one list; best time per course+event is kept. Filters: Course (SCY/LCM/Both), Events (NCAA/All; NCAA drops 1000 Free SCY, 800 Free LCM, 50 Back/Breast/Fly), Per event (Best course/All; 500 SCY pairs with 400 LCM). "All" options sit on the right and are the default.
- Cut-level colors: `.lvl-0` (no cut) to `.lvl-9` (Top 10) in `styles.css`, assigned by level position in the CSV (not by name). Used as tinted tiles behind the Ranker's 50 Free equivalent, a dot before each cut name, a legend under the Ranker list, and a light tint on the Converter's cut card. Adjusted from the old app's colors (gray → slate → blue → green → yellow → orange → deep orange → red → purple → pink).

## Steps
1. Extract the standards into `data/standards.csv` and show a summary (levels found, events found, any gaps) for review before building.
2. After confirmation, set up a GitHub repo for this project.
3. Build the app.
Ask about anything that's unclear.
