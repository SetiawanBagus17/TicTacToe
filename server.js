const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const connectFour = require('./games/connectFour');
const gomoku = require('./games/gomoku');
const battleship = require('./games/battleship');
const checkers = require('./games/checkers');
const chess = require('./games/chess');

const gameModules = new Map([
  [connectFour.id, connectFour],
  [gomoku.id, gomoku],
  [battleship.id, battleship],
  [checkers.id, checkers],
  [chess.id, chess]
]);

function gameModuleFor(gameType) {
  return gameModules.get(gameType) || null;
}

function createGameFields(gameType) {
  const game = gameModuleFor(gameType);
  return game ? game.createFields() : {
    board: Array(9).fill(null),
    moveHistory: { X: [], O: [] },
    turn: 'X',
    winner: null,
    winningLine: [],
    draw: false
  };
}

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const rooms = new Map();
const clients = new Map();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8'
};

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => {
      data += chunk;
      if (data.length > 20_000) reject(new Error('Request is too large'));
    });
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); }
      catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

function makeCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from(crypto.randomBytes(5), b => alphabet[b % alphabet.length]).join('');
  } while (rooms.has(code));
  return code;
}

function cleanName(value) {
  const name = String(value || '').trim().replace(/\s+/g, ' ').slice(0, 18);
  return name || 'Player';
}

function newRoom(code, requestedGameType) {
  const gameType = gameModuleFor(requestedGameType) ? requestedGameType : 'tic-tac-toe';
  const gameFields = createGameFields(gameType);
  return {
    code,
    gameType,
    ...gameFields,
    players: [],
    spectators: new Set(),
    round: 1,
    scores: { X: 0, O: 0 },
    lastMove: null,
    createdAt: Date.now(),
    emptySince: null
  };
}

function publicState(room, viewerId = null) {
  const game = gameModuleFor(room.gameType);
  const gameState = game?.publicState ? game.publicState(room, viewerId) : {};
  return {
    code: room.code,
    gameType: room.gameType,
    gameName: game?.name || 'Tic-Tac-Toe',
    rows: game?.rows || 3,
    cols: game?.cols || 3,
    connectLength: game ? game.connectLength : 3,
    board: room.board,
    players: room.players.map(p => ({ id: p.id, name: p.name, symbol: p.symbol, connected: p.connected })),
    turn: room.turn,
    winner: room.winner,
    winningLine: room.winningLine,
    draw: room.draw,
    round: room.round,
    scores: room.scores,
    lastMove: room.lastMove,
    oldestMarks: game ? { X: null, O: null } : {
      X: room.moveHistory.X.length === 3 ? room.moveHistory.X[0] : null,
      O: room.moveHistory.O.length === 3 ? room.moveHistory.O[0] : null
    },
    ...gameState
  };
}

function push(res, event, data) {
  if (!res || res.destroyed) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function broadcast(room) {
  room.players.forEach(player => push(clients.get(player.id), 'state', publicState(room, player.id)));
  room.spectators.forEach(id => push(clients.get(id), 'state', publicState(room, id)));
}

function findWinner(board) {
  const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  for (const line of lines) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return { symbol: board[a], line };
  }
  return null;
}

function recordLastMove(room, requestedMove, symbol, previousBoard) {
  const changed = room.board
    .map((value, position) => value !== previousBoard[position] ? position : null)
    .filter(position => position !== null);
  const from = Number.isInteger(requestedMove?.from) ? requestedMove.from : null;
  let to = Number.isInteger(requestedMove?.to) ? requestedMove.to : requestedMove;
  if (room.gameType === 'connect-four') {
    to = changed.find(position => !previousBoard[position] && room.board[position] === symbol);
  }
  room.lastMove = {
    from,
    to: Number.isInteger(to) ? to : null,
    symbol,
    changed,
    sequence: (room.lastMove?.sequence || 0) + 1
  };
}

function applyMove(room, index, symbol) {
  const previousBoard = [...room.board];
  const game = gameModuleFor(room.gameType);
  if (game) {
    game.applyMove(room, index, symbol);
    recordLastMove(room, index, symbol, previousBoard);
    if (room.winner) room.scores[room.winner] += 1;
    return;
  }
  const history = room.moveHistory[symbol];
  if (history.length === 3) {
    const oldestIndex = history.shift();
    room.board[oldestIndex] = null;
  }
  room.board[index] = symbol;
  history.push(index);
  const result = findWinner(room.board);
  if (result) {
    room.winner = result.symbol;
    room.winningLine = result.line;
    room.scores[result.symbol] += 1;
  } else {
    room.turn = room.turn === 'X' ? 'O' : 'X';
  }
  recordLastMove(room, index, symbol, previousBoard);
}

function simulateMove(board, history, index, symbol) {
  const nextBoard = [...board];
  const nextHistory = [...history];
  if (nextHistory.length === 3) nextBoard[nextHistory.shift()] = null;
  nextBoard[index] = symbol;
  nextHistory.push(index);
  return { board: nextBoard, history: nextHistory };
}

function bestAiMove(room) {
  const game = gameModuleFor(room.gameType);
  if (game) return game.chooseAiMove(room);
  const available = room.board.map((value, index) => value ? null : index).filter(index => index !== null);
  const randomMove = () => available[Math.floor(Math.random() * available.length)];

  for (const index of available) {
    const next = simulateMove(room.board, room.moveHistory.O, index, 'O');
    if (findWinner(next.board)?.symbol === 'O') return index;
  }

  if (room.aiDifficulty === 'easy') return randomMove();

  const immediateThreat = available.find(index => {
    const next = simulateMove(room.board, room.moveHistory.X, index, 'X');
    return findWinner(next.board)?.symbol === 'X';
  });

  if (room.aiDifficulty === 'medium') {
    if (immediateThreat !== undefined && Math.random() < 0.8) return immediateThreat;
    return Math.random() < 0.55 ? randomMove() : [4, 0, 2, 6, 8, 1, 3, 5, 7].find(index => available.includes(index));
  }

  const safeMoves = available.filter(index => {
    const afterAi = simulateMove(room.board, room.moveHistory.O, index, 'O');
    const replies = afterAi.board.map((value, reply) => value ? null : reply).filter(reply => reply !== null);
    return !replies.some(reply => {
      const afterHuman = simulateMove(afterAi.board, room.moveHistory.X, reply, 'X');
      return findWinner(afterHuman.board)?.symbol === 'X';
    });
  });

  const choices = safeMoves.length ? safeMoves : available;
  const preference = [4, 0, 2, 6, 8, 1, 3, 5, 7];
  return preference.find(index => choices.includes(index));
}

function scheduleAiMove(room) {
  const ai = room.players.find(player => player.isAi);
  if (!ai || room.turn !== ai.symbol || room.winner || room.draw) return;
  setTimeout(() => {
    if (!rooms.has(room.code) || room.turn !== ai.symbol || room.winner || room.draw) return;
    const move = bestAiMove(room);
    const validMove = Number.isInteger(move)
      || (move && Number.isInteger(move.from) && Number.isInteger(move.to));
    if (validMove) applyMove(room, move, ai.symbol);
    broadcast(room);
    if (room.turn === ai.symbol && !room.winner && !room.draw) scheduleAiMove(room);
  }, 550);
}

function resetRound(room) {
  room.round += 1;
  const startingSymbol = room.round % 2 === 0 ? 'O' : 'X';
  const fields = createGameFields(room.gameType);
  Object.assign(room, fields, { turn: startingSymbol, lastMove: null });
}

async function handleApi(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/events') {
    const id = url.searchParams.get('id');
    if (!id) return sendJson(res, 400, { error: 'Missing player id' });
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.write(': connected\n\n');
    clients.set(id, res);
    for (const room of rooms.values()) {
      const player = room.players.find(p => p.id === id);
      if (player) {
        player.connected = true;
        room.emptySince = null;
        broadcast(room);
        break;
      }
    }
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 20_000);
    req.on('close', () => {
      clearInterval(heartbeat);
      if (clients.get(id) === res) clients.delete(id);
      for (const room of rooms.values()) {
        const player = room.players.find(p => p.id === id);
        if (player && !clients.has(id)) {
          player.connected = false;
          if (!room.players.some(p => p.connected && !p.isAi)) room.emptySince = Date.now();
          broadcast(room);
          break;
        }
      }
    });
    return;
  }

  let body;
  try { body = await readBody(req); }
  catch (error) { return sendJson(res, 400, { error: error.message }); }

  if (req.method === 'POST' && url.pathname === '/api/rooms') {
    const code = makeCode();
    const room = newRoom(code, body.gameType);
    room.players.push({ id: body.id, name: cleanName(body.name), symbol: 'X', connected: clients.has(body.id) });
    rooms.set(code, room);
    broadcast(room);
    return sendJson(res, 201, publicState(room, body.id));
  }

  const match = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]+)\/(join|ai|move|rematch|leave)$/);
  if (!match) return sendJson(res, 404, { error: 'Not found' });
  const [, code, action] = match;
  const room = rooms.get(code);
  if (!room) return sendJson(res, 404, { error: 'Room not found. Check the code and try again.' });

  if (action === 'join') {
    const existing = room.players.find(p => p.id === body.id);
    if (!existing) {
      if (room.players.length >= 2) return sendJson(res, 409, { error: 'This room is already full.' });
      room.players.push({ id: body.id, name: cleanName(body.name), symbol: 'O', connected: clients.has(body.id) });
    } else {
      existing.name = cleanName(body.name || existing.name);
      existing.connected = clients.has(body.id);
    }
    broadcast(room);
    return sendJson(res, 200, publicState(room, body.id));
  }

  if (action === 'ai') {
    if (!room.players.some(player => player.id === body.id)) return sendJson(res, 403, { error: 'You are not a player in this room.' });
    if (room.players.length >= 2) return sendJson(res, 409, { error: 'This room already has an opponent.' });
    room.aiDifficulty = ['easy', 'medium', 'hard'].includes(body.difficulty) ? body.difficulty : 'medium';
    const difficultyName = room.aiDifficulty[0].toUpperCase() + room.aiDifficulty.slice(1);
    room.players.push({ id: `ai:${code}`, name: `Gridline AI - ${difficultyName}`, symbol: 'O', connected: true, isAi: true });
    broadcast(room);
    return sendJson(res, 200, publicState(room, body.id));
  }

  const player = room.players.find(p => p.id === body.id);
  if (!player) return sendJson(res, 403, { error: 'You are not a player in this room.' });

  if (action === 'move') {
    const index = Number(body.index);
    const requestedMove = body.from === undefined
      ? index
      : { from: Number(body.from), to: index };
    if (room.players.length < 2) return sendJson(res, 409, { error: 'Wait for another player to join.' });
    if (room.winner || room.draw) return sendJson(res, 409, { error: 'This round is over.' });
    if (player.symbol !== room.turn) return sendJson(res, 409, { error: 'It is not your turn.' });
    const game = gameModuleFor(room.gameType);
    const validMove = game
      ? game.isValidMove(room, requestedMove)
      : Number.isInteger(index) && index >= 0 && index < 9 && !room.board[index];
    if (!validMove) return sendJson(res, 400, { error: 'That move is unavailable.' });
    applyMove(room, requestedMove, player.symbol);
    broadcast(room);
    sendJson(res, 200, publicState(room, body.id));
    scheduleAiMove(room);
    return;
  }

  if (action === 'rematch') {
    if (!room.winner && !room.draw) return sendJson(res, 409, { error: 'Finish this round first.' });
    resetRound(room);
    broadcast(room);
    sendJson(res, 200, publicState(room, body.id));
    scheduleAiMove(room);
    return;
  }

  if (action === 'leave') {
    room.players = room.players.filter(p => p.id !== body.id);
    if (!room.players.length || room.players.every(p => p.isAi)) rooms.delete(code);
    else {
      room.players.forEach((p, i) => p.symbol = i === 0 ? 'X' : 'O');
      const fields = createGameFields(room.gameType);
      Object.assign(room, fields);
      room.lastMove = null;
      broadcast(room);
    }
    return sendJson(res, 200, { ok: true });
  }
}

function serveStatic(req, res, url) {
  const requested = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = path.normalize(path.join(PUBLIC_DIR, requested));
  if (!file.startsWith(PUBLIC_DIR)) return sendJson(res, 403, { error: 'Forbidden' });
  fs.readFile(file, (error, content) => {
    if (error) return sendJson(res, 404, { error: 'Not found' });
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(content);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname.startsWith('/api/')) handleApi(req, res, url).catch(() => sendJson(res, 500, { error: 'Something went wrong.' }));
  else if (req.method === 'GET') serveStatic(req, res, url);
  else sendJson(res, 405, { error: 'Method not allowed' });
});

setInterval(() => {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [code, room] of rooms) if (room.emptySince && room.emptySince < cutoff) rooms.delete(code);
}, 10 * 60 * 1000).unref();

server.listen(PORT, '0.0.0.0', () => console.log(`Gridline is live at http://localhost:${PORT}`));
