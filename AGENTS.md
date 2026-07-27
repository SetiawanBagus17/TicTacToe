# Repository Guidelines

## Project Structure & Module Organization

This is a dependency-free Node.js web application. `server.js` owns HTTP routing, shared room state, and Server-Sent Events. Game-specific logic lives in `games/` (for example, `connectFour.js`). Browser code lives in `public/`: `index.html` defines the interface, `style.css` contains responsive styling, and `app.js` manages the lobby, adaptive board, clipboard, and live-state interactions. There is currently no dedicated test or build directory.

## Architecture Overview

The server is authoritative: clients submit moves with `POST /api/rooms/:code/move` and receive state through `/api/events`. Each room has a `gameType`; joining by code loads its rules automatically. Rooms are stored in memory, so server restarts clear active games and scores. Keep multiplayer and VS AI behavior aligned when changing game rules.

## Build, Test, and Development Commands

- `npm start` - run the application on `http://localhost:3000`.
- `PORT=3100 npm start` - run on another port (PowerShell: `$env:PORT=3100; npm start`).
- `node --check server.js` - validate server syntax.
- `node --check public/app.js` - validate client JavaScript syntax.

There is no compilation step or third-party runtime dependency.

## Coding Style & Naming Conventions

Use two-space indentation, semicolons, single quotes in JavaScript, and `camelCase` for variables/functions. Use `UPPER_SNAKE_CASE` only for constants such as `PUBLIC_DIR`. Keep API errors short and user-readable. CSS uses kebab-case classes (for example, `.ai-difficulty`). Prefer small helpers for shared rules rather than duplicating game logic.

## Testing Guidelines

No automated framework is configured yet. Before submitting changes, run syntax checks for `server.js`, `public/app.js`, and files in `games/`. Manually verify room creation, joining, turns, wins, rematches, game-specific invalid moves, and all AI difficulties for every game. Test multiplayer with two browser windows. Add future tests under `tests/` using names such as `connectFour.moves.test.js`.

## Commit & Pull Request Guidelines

History uses short imperative commits such as `add VS AI`. Keep commits focused and use clear subjects, for example `add room code copy feedback`. Pull requests should describe behavior changes, list manual checks, link related issues, and include screenshots for interface changes. Do not commit generated logs, secrets, or local environment files.

## Security & Configuration

Respect the host-provided `PORT` and continue binding to `0.0.0.0` for deployment. Validate all client input on the server. Never trust browser turn or winner calculations.
