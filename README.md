# Pirate Life

Three pirate mini-games for the Bitcoin Shipshow. Lose a game and you're out; the last one standing is champion.

1. **Grow the Pirate's Toenail** (45 s, 2 teams): type words from the Bitcoin whitepaper. A word is worth as many points as times it appears in the whitepaper (little words don't count). Longest toenail wins; the other team is out. The nails snap off and become…
2. **Toenail Canoes** (60 s, survivors in 2 new teams): everyone steers their team's canoe with a slider (the boat follows the team's average). Grab rum (1), treasure (3), bitcoin (5). Losers sink.
3. **Get the Pirate Drunk** (everyone for themselves): stop your drinks wheel; big drinks have thin slices. One double per game. First to throw up (40 drinks) is champion: prize sats + the Championship Belt badge.

## Pages
- `/play` players · `/board` broadcast (1920×1080, OBS) · `/host` host console (password printed at startup) · `/lab` board + host + 4 phones in one window

## Run
    npm install
    DATA_DIR=data-dev PORT=8091 npm start

The server doesn't reload itself: restart it after changing `src/server` or `src/shared`. `node build.mjs` rebuilds the pages.

## Tests
    npm test                                   # game rules
    HOST_TOKEN=… CHROME=… node test/shots.mjs  # plays a whole show against a running server, saves screenshots

## Word list
`scripts/make-words.py` builds `src/server/whitepaper-words.json` from `data-src/whitepaper.txt` (text of bitcoin.org/bitcoin.pdf).
