const SIZE = 8;

function createFields() {
  const board = Array(64).fill(null);
  for (let row = 0; row < 3; row++) {
    for (let column = 0; column < SIZE; column++) {
      if ((row + column) % 2) board[row * SIZE + column] = 'X';
    }
  }
  for (let row = 5; row < 8; row++) {
    for (let column = 0; column < SIZE; column++) {
      if ((row + column) % 2) board[row * SIZE + column] = 'O';
    }
  }
  return {
    board,
    moveHistory: null,
    kings: [],
    forcedFrom: null,
    noProgress: 0,
    turn: 'X',
    winner: null,
    winningLine: [],
    draw: false
  };
}

function other(symbol) {
  return symbol === 'X' ? 'O' : 'X';
}

function isKing(room, index) {
  return room.kings.includes(index);
}

function directions(room, index, symbol) {
  if (isKing(room, index)) return [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const step = symbol === 'X' ? 1 : -1;
  return [[step, -1], [step, 1]];
}

function capturesFrom(room, from, symbol) {
  if (room.board[from] !== symbol) return [];
  const row = Math.floor(from / SIZE);
  const column = from % SIZE;
  const moves = [];
  for (const [rowStep, columnStep] of directions(room, from, symbol)) {
    const middleRow = row + rowStep;
    const middleColumn = column + columnStep;
    const endRow = row + rowStep * 2;
    const endColumn = column + columnStep * 2;
    if (endRow < 0 || endRow >= SIZE || endColumn < 0 || endColumn >= SIZE) continue;
    const captured = middleRow * SIZE + middleColumn;
    const to = endRow * SIZE + endColumn;
    if (room.board[captured] === other(symbol) && !room.board[to]) moves.push({ from, to, captured });
  }
  return moves;
}

function simpleMovesFrom(room, from, symbol) {
  if (room.board[from] !== symbol) return [];
  const row = Math.floor(from / SIZE);
  const column = from % SIZE;
  return directions(room, from, symbol).flatMap(([rowStep, columnStep]) => {
    const nextRow = row + rowStep;
    const nextColumn = column + columnStep;
    if (nextRow < 0 || nextRow >= SIZE || nextColumn < 0 || nextColumn >= SIZE) return [];
    const to = nextRow * SIZE + nextColumn;
    return room.board[to] ? [] : [{ from, to, captured: null }];
  });
}

function legalMoves(room, symbol) {
  if (room.forcedFrom !== null && room.turn === symbol) return capturesFrom(room, room.forcedFrom, symbol);
  const pieces = room.board.map((value, index) => value === symbol ? index : null).filter(index => index !== null);
  const captures = pieces.flatMap(index => capturesFrom(room, index, symbol));
  return captures.length ? captures : pieces.flatMap(index => simpleMovesFrom(room, index, symbol));
}

function removeKing(room, index) {
  room.kings = room.kings.filter(position => position !== index);
}

function applyMove(room, requestedMove, symbol) {
  const move = legalMoves(room, symbol).find(option =>
    option.from === requestedMove?.from && option.to === requestedMove?.to);
  if (!move) return null;

  const wasKing = isKing(room, move.from);
  room.board[move.from] = null;
  room.board[move.to] = symbol;
  removeKing(room, move.from);
  if (move.captured !== null) {
    room.board[move.captured] = null;
    removeKing(room, move.captured);
  }

  const destinationRow = Math.floor(move.to / SIZE);
  const promoted = !wasKing && ((symbol === 'X' && destinationRow === 7) || (symbol === 'O' && destinationRow === 0));
  if (wasKing || promoted) room.kings.push(move.to);
  room.noProgress = move.captured !== null || promoted ? 0 : room.noProgress + 1;
  room.forcedFrom = null;

  const moreCaptures = move.captured !== null ? capturesFrom(room, move.to, symbol) : [];
  if (moreCaptures.length) {
    room.forcedFrom = move.to;
    room.turn = symbol;
  } else {
    const opponent = other(symbol);
    room.turn = opponent;
    if (!room.board.includes(opponent) || !legalMoves(room, opponent).length) room.winner = symbol;
    else if (room.noProgress >= 80) room.draw = true;
  }
  return move.to;
}

function isValidMove(room, move) {
  return legalMoves(room, room.turn).some(option => option.from === move?.from && option.to === move?.to);
}

function cloneRoom(room) {
  return {
    ...room,
    board: [...room.board],
    kings: [...room.kings],
    winningLine: []
  };
}

function moveScore(room, move, symbol) {
  let score = move.captured !== null ? 100 + (isKing(room, move.captured) ? 60 : 0) : 0;
  const destinationRow = Math.floor(move.to / SIZE);
  if (!isKing(room, move.from) && (destinationRow === 0 || destinationRow === 7)) score += 70;
  const destinationColumn = move.to % SIZE;
  if (destinationRow >= 2 && destinationRow <= 5 && destinationColumn >= 2 && destinationColumn <= 5) score += 8;

  const next = cloneRoom(room);
  applyMove(next, move, symbol);
  if (next.winner === symbol) score += 10000;
  const opponentCaptures = legalMoves(next, other(symbol)).filter(reply => reply.captured === move.to);
  if (opponentCaptures.length) score -= 90;
  if (next.forcedFrom !== null) score += 40;
  return score;
}

function chooseAiMove(room) {
  const moves = legalMoves(room, 'O');
  const random = () => moves[Math.floor(Math.random() * moves.length)];
  if (room.aiDifficulty === 'easy') return random();
  if (room.aiDifficulty === 'medium' && Math.random() < 0.3) return random();
  return moves.reduce((best, move) =>
    moveScore(room, move, 'O') > moveScore(room, best, 'O') ? move : best, moves[0]);
}

function countPieces(room) {
  return {
    X: room.board.filter(value => value === 'X').length,
    O: room.board.filter(value => value === 'O').length
  };
}

function publicState(room) {
  const moves = room.winner || room.draw ? [] : legalMoves(room, room.turn);
  return {
    legalMoves: moves,
    movablePieces: [...new Set(moves.map(move => move.from))],
    kings: room.kings,
    forcedFrom: room.forcedFrom,
    pieceCounts: countPieces(room)
  };
}

module.exports = {
  id: 'checkers',
  name: 'Checkers',
  rows: SIZE,
  cols: SIZE,
  connectLength: null,
  createFields,
  applyMove,
  isValidMove,
  chooseAiMove,
  publicState
};

