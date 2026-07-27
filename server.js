const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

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

function newRoom(code) {
  return {
    code,
    board: Array(9).fill(null),
    moveHistory: { X: [], O: [] },
    players: [],
    spectators: new Set(),
    turn: 'X',
    winner: null,
    winningLine: [],
    draw: false,
    round: 1,
    scores: { X: 0, O: 0 },
    createdAt: Date.now(),
    emptySince: null
  };
}

function publicState(room) {
  return {
    code: room.code,
    board: room.board,
    players: room.players.map(p => ({ id: p.id, name: p.name, symbol: p.symbol, connected: p.connected })),
    turn: room.turn,
    winner: room.winner,
    winningLine: room.winningLine,
    draw: room.draw,
    round: room.round,
    scores: room.scores,
    oldestMarks: {
      X: room.moveHistory.X.length === 3 ? room.moveHistory.X[0] : null,
      O: room.moveHistory.O.length === 3 ? room.moveHistory.O[0] : null
    }
  };
}

function push(res, event, data) {
  if (!res || res.destroyed) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function broadcast(room) {
  const state = publicState(room);
  room.players.forEach(player => push(clients.get(player.id), 'state', state));
  room.spectators.forEach(id => push(clients.get(id), 'state', state));
}

function findWinner(board) {
  const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  for (const line of lines) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return { symbol: board[a], line };
  }
  return null;
}

function applyMove(room, index, symbol) {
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
    const index = bestAiMove(room);
    if (Number.isInteger(index)) applyMove(room, index, ai.symbol);
    broadcast(room);
  }, 550);
}

function resetRound(room) {
  room.board = Array(9).fill(null);
  room.moveHistory = { X: [], O: [] };
  room.winner = null;
  room.winningLine = [];
  room.draw = false;
  room.round += 1;
  room.turn = room.round % 2 === 0 ? 'O' : 'X';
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
    const room = newRoom(code);
    room.players.push({ id: body.id, name: cleanName(body.name), symbol: 'X', connected: clients.has(body.id) });
    rooms.set(code, room);
    broadcast(room);
    return sendJson(res, 201, publicState(room));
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
    return sendJson(res, 200, publicState(room));
  }

  if (action === 'ai') {
    if (!room.players.some(player => player.id === body.id)) return sendJson(res, 403, { error: 'You are not a player in this room.' });
    if (room.players.length >= 2) return sendJson(res, 409, { error: 'This room already has an opponent.' });
    room.aiDifficulty = ['easy', 'medium', 'hard'].includes(body.difficulty) ? body.difficulty : 'medium';
    const difficultyName = room.aiDifficulty[0].toUpperCase() + room.aiDifficulty.slice(1);
    room.players.push({ id: `ai:${code}`, name: `Gridline AI - ${difficultyName}`, symbol: 'O', connected: true, isAi: true });
    broadcast(room);
    return sendJson(res, 200, publicState(room));
  }

  const player = room.players.find(p => p.id === body.id);
  if (!player) return sendJson(res, 403, { error: 'You are not a player in this room.' });

  if (action === 'move') {
    const index = Number(body.index);
    if (room.players.length < 2) return sendJson(res, 409, { error: 'Wait for another player to join.' });
    if (room.winner || room.draw) return sendJson(res, 409, { error: 'This round is over.' });
    if (player.symbol !== room.turn) return sendJson(res, 409, { error: 'It is not your turn.' });
    if (!Number.isInteger(index) || index < 0 || index > 8 || room.board[index]) return sendJson(res, 400, { error: 'That square is unavailable.' });
    applyMove(room, index, player.symbol);
    broadcast(room);
    sendJson(res, 200, publicState(room));
    scheduleAiMove(room);
    return;
  }

  if (action === 'rematch') {
    if (!room.winner && !room.draw) return sendJson(res, 409, { error: 'Finish this round first.' });
    resetRound(room);
    broadcast(room);
    sendJson(res, 200, publicState(room));
    scheduleAiMove(room);
    return;
  }

  if (action === 'leave') {
    room.players = room.players.filter(p => p.id !== body.id);
    if (!room.players.length || room.players.every(p => p.isAi)) rooms.delete(code);
    else {
      room.players.forEach((p, i) => p.symbol = i === 0 ? 'X' : 'O');
      room.board = Array(9).fill(null);
      room.moveHistory = { X: [], O: [] };
      room.turn = 'X';
      room.winner = null;
      room.draw = false;
      room.winningLine = [];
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

server.listen(PORT, '0.0.0.0', () => console.log(`Tic-Tac-Toe is live at http://localhost:${PORT}`));
