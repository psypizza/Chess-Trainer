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

## Openings

`js/openings.js` teaches lines with spaced repetition. Moves come from `data/book.json`, counted from Lichess tournament
broadcasts (2200+) and online games (1600 to 2200); past the end of the book Stockfish continues the line.
`tools/build-book.mjs` rebuilds the book (steps at the top of the file). `data/book.json` is CC BY-SA 4.0, see
`data/BOOK-LICENSE.txt`. Plans for the main openings are in `js/guides.js`.

## Chess.com games

`js/games.js` reads a player's finished games from chess.com's public data (username only) straight into the browser. It
reports how each opening is really played, finds repeated opening errors, and searches games for missed and played tactics.
