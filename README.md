# BridgeAnt

BridgeAnt is a browser-based duplicate bridge scorer for clubs that want a quick alternative to electronic table units. It takes a session from movement preparation and player assignment through traveller entry, final results and CSV export.

The project is separate from the macOS FireAnt application. BridgeAnt is designed for desktop browsers and uses a landscape workspace suited to scoring from paper travellers.

## Current features

- Named duplicate bridge sessions with a browser-based session library
- Howell movements for 2–6 tables
- Mitchell movements for 6–11 tables
- Phantom-pair support and Mitchell movement options
- Matchpoint and Cross-IMP scoring
- Howell table cards (tCards) and individual cards (iCards)
- Fast board-by-board traveller entry
- Automatic board progression after the final result on a board
- Australian green or red masterpoint presentation
- Final standings and traveller CSV exports
- Printable tCards, iCards and final results
- Full session and player-list backup and restoration

## Data storage

BridgeAnt currently stores sessions and player names in the browser's local storage. No club or player data is sent to an external database.

Because browser data can be cleared, scorers should periodically use **Library → Download Backup**. A downloaded BridgeAnt backup can restore the session library and player list in another compatible browser.

## Running locally

BridgeAnt is a buildless static web application. From the repository directory, start any simple HTTP server that serves the `dist` folder:

```sh
python3 -m http.server 8000 --directory dist
```

Then open [http://localhost:8000](http://localhost:8000) in a desktop browser.

## Project structure

```text
dist/
  index.html    Application interface
  styles.css    Screen and print presentation
  app.js        Movements, scoring, storage and exports
.openai/
  hosting.json  Current hosted-site configuration
```

There is no package installation or compilation step.

## Browser support

Safari on macOS is the currently confirmed browser. The implementation is written against current browser standards for Chrome, Edge and Firefox, but wider real-world browser testing is ongoing.

## Deployment

BridgeAnt is configured for Cloudflare Workers Static Assets in `wrangler.jsonc`. Cloudflare Workers Builds can connect directly to this GitHub repository and deploy automatically whenever `main` changes.

- Build command: none
- Deploy command: `npx wrangler deploy`
- Static assets directory: `./dist`

## Project status

BridgeAnt is usable but remains under active development and club testing. Back up important session data before clearing browser storage or changing computers.
