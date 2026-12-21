# Chess-Trainer

Helps increase ELO: a path from 1600 to 2000.

Runs entirely in the browser with Stockfish 19 (lite, single-threaded). No build step and no dependencies.

    npm start      # http://localhost:8080
    npm test

- `js/engine.js` UCI client, win probability and accuracy
- `js/tactics.js` finds forks, pins, sacrifices and so on; `js/coach.js` turns them into explanations
- `js/bots.js` the eight bots; `js/course.js` stages, exit tests, endgame drills
- `js/store.js` ratings, spaced repetition, saving
- `tools/build-*.mjs` rebuild the opening and puzzle files from Lichess data

Licence: GPL-3.0-or-later, because it ships Stockfish (`engine/COPYING.txt`, source: https://github.com/nmrugg/stockfish.js). chess.js is BSD-2-Clause. CBurnett pieces are CC BY-SA 3.0. Lichess openings and puzzles are CC0.
