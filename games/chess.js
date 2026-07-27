const SIZE = 8;
const BACK_RANK = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
const VALUES = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 20000 };

function createFields() {
  const board = Array(64).fill(null);
  const chessPieces = Array(64).fill(null);
  for (let column = 0; column < SIZE; column++) {
    board[column] = 'O';
    chessPieces[column] = BACK_RANK[column];
    board[8 + column] = 'O';
    chessPieces[8 + column] = 'P';
    board[48 + column] = 'X';
    chessPieces[48 + column] = 'P';
    board[56 + column] = 'X';
    chessPieces[56 + column] = BACK_RANK[column];
  }
  return {
    board,
    chessPieces,
    castling: { X: { king: true, queen: true }, O: { king: true, queen: true } },
    enPassant: null,
    halfmoveClock: 0,
    moveHistory: null,
    turn: 'X',
    winner: null,
    winningLine: [],
    draw: false
  };
}

function other(symbol) {
  return symbol === 'X' ? 'O' : 'X';
}

function coordinates(index) {
  return [Math.floor(index / SIZE), index % SIZE];
}

function indexAt(row, column) {
  return row >= 0 && row < SIZE && column >= 0 && column < SIZE ? row * SIZE + column : -1;
}

function cloneRoom(room) {
  return {
    ...room,
    board: [...room.board],
    chessPieces: [...room.chessPieces],
    castling: {
      X: { ...room.castling.X },
      O: { ...room.castling.O }
    },
    winningLine: []
  };
}

function slidingMoves(room, from, symbol, directions) {
  const [row, column] = coordinates(from);
  const moves = [];
  for (const [rowStep, columnStep] of directions) {
    for (let distance = 1; distance < SIZE; distance++) {
      const to = indexAt(row + rowStep * distance, column + columnStep * distance);
      if (to < 0) break;
      if (!room.board[to]) moves.push({ from, to });
      else {
        if (room.board[to] !== symbol) moves.push({ from, to, capture: to });
        break;
      }
    }
  }
  return moves;
}

function pawnMoves(room, from, symbol, attacksOnly) {
  const [row, column] = coordinates(from);
  const step = symbol === 'X' ? -1 : 1;
  const startRow = symbol === 'X' ? 6 : 1;
  const promotionRow = symbol === 'X' ? 0 : 7;
  const moves = [];
  for (const columnStep of [-1, 1]) {
    const to = indexAt(row + step, column + columnStep);
    if (to < 0) continue;
    if (attacksOnly) moves.push({ from, to });
    else if (room.board[to] === other(symbol)) moves.push({ from, to, capture: to, promotion: row + step === promotionRow });
    else if (to === room.enPassant) moves.push({ from, to, capture: to - step * SIZE, enPassant: true });
  }
  if (attacksOnly) return moves;
  const one = indexAt(row + step, column);
  if (one >= 0 && !room.board[one]) {
    moves.push({ from, to: one, promotion: row + step === promotionRow });
    const two = indexAt(row + step * 2, column);
    if (row === startRow && !room.board[two]) moves.push({ from, to: two, doublePawn: true });
  }
  return moves;
}

function pieceMoves(room, from, symbol, attacksOnly = false) {
  const piece = room.chessPieces[from];
  const [row, column] = coordinates(from);
  if (piece === 'P') return pawnMoves(room, from, symbol, attacksOnly);
  if (piece === 'B') return slidingMoves(room, from, symbol, [[-1,-1],[-1,1],[1,-1],[1,1]]);
  if (piece === 'R') return slidingMoves(room, from, symbol, [[-1,0],[1,0],[0,-1],[0,1]]);
  if (piece === 'Q') return slidingMoves(room, from, symbol, [[-1,-1],[-1,1],[1,-1],[1,1],[-1,0],[1,0],[0,-1],[0,1]]);
  const steps = piece === 'N'
    ? [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]
    : [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
  const moves = steps.flatMap(([rowStep, columnStep]) => {
    const to = indexAt(row + rowStep, column + columnStep);
    if (to < 0 || room.board[to] === symbol) return [];
    return [{ from, to, ...(room.board[to] ? { capture: to } : {}) }];
  });
  if (piece !== 'K' || attacksOnly) return moves;

  const homeRow = symbol === 'X' ? 7 : 0;
  const opponent = other(symbol);
  if (from !== homeRow * SIZE + 4 || isSquareAttacked(room, from, opponent)) return moves;
  if (room.castling[symbol].king
    && room.chessPieces[homeRow * SIZE + 7] === 'R' && room.board[homeRow * SIZE + 7] === symbol
    && !room.board[homeRow * SIZE + 5] && !room.board[homeRow * SIZE + 6]
    && !isSquareAttacked(room, homeRow * SIZE + 5, opponent)
    && !isSquareAttacked(room, homeRow * SIZE + 6, opponent)) {
    moves.push({ from, to: homeRow * SIZE + 6, castle: 'king' });
  }
  if (room.castling[symbol].queen
    && room.chessPieces[homeRow * SIZE] === 'R' && room.board[homeRow * SIZE] === symbol
    && !room.board[homeRow * SIZE + 1] && !room.board[homeRow * SIZE + 2] && !room.board[homeRow * SIZE + 3]
    && !isSquareAttacked(room, homeRow * SIZE + 3, opponent)
    && !isSquareAttacked(room, homeRow * SIZE + 2, opponent)) {
    moves.push({ from, to: homeRow * SIZE + 2, castle: 'queen' });
  }
  return moves;
}

function isSquareAttacked(room, square, bySymbol) {
  for (let from = 0; from < 64; from++) {
    if (room.board[from] !== bySymbol) continue;
    if (pieceMoves(room, from, bySymbol, true).some(move => move.to === square)) return true;
  }
  return false;
}

function kingIndex(room, symbol) {
  return room.board.findIndex((owner, index) => owner === symbol && room.chessPieces[index] === 'K');
}

function isInCheck(room, symbol) {
  const king = kingIndex(room, symbol);
  return king >= 0 && isSquareAttacked(room, king, other(symbol));
}

function makeMove(room, move, symbol) {
  const piece = room.chessPieces[move.from];
  const capturedPiece = move.capture !== undefined ? room.chessPieces[move.capture] : null;
  room.board[move.from] = null;
  room.chessPieces[move.from] = null;
  if (move.capture !== undefined) {
    room.board[move.capture] = null;
    room.chessPieces[move.capture] = null;
  }
  room.board[move.to] = symbol;
  room.chessPieces[move.to] = move.promotion ? 'Q' : piece;

  if (move.castle) {
    const row = symbol === 'X' ? 7 : 0;
    const rookFrom = row * SIZE + (move.castle === 'king' ? 7 : 0);
    const rookTo = row * SIZE + (move.castle === 'king' ? 5 : 3);
    room.board[rookFrom] = null;
    room.chessPieces[rookFrom] = null;
    room.board[rookTo] = symbol;
    room.chessPieces[rookTo] = 'R';
  }

  if (piece === 'K') room.castling[symbol] = { king: false, queen: false };
  if (piece === 'R') {
    if (move.from === (symbol === 'X' ? 63 : 7)) room.castling[symbol].king = false;
    if (move.from === (symbol === 'X' ? 56 : 0)) room.castling[symbol].queen = false;
  }
  if (capturedPiece === 'R') {
    const opponent = other(symbol);
    if (move.capture === (opponent === 'X' ? 63 : 7)) room.castling[opponent].king = false;
    if (move.capture === (opponent === 'X' ? 56 : 0)) room.castling[opponent].queen = false;
  }
  room.enPassant = move.doublePawn ? (move.from + move.to) / 2 : null;
  room.halfmoveClock = piece === 'P' || move.capture !== undefined ? 0 : room.halfmoveClock + 1;
}

function legalMoves(room, symbol) {
  const moves = [];
  for (let from = 0; from < 64; from++) {
    if (room.board[from] !== symbol) continue;
    for (const move of pieceMoves(room, from, symbol)) {
      const next = cloneRoom(room);
      makeMove(next, move, symbol);
      if (!isInCheck(next, symbol)) moves.push(move);
    }
  }
  return moves;
}

function applyMove(room, requestedMove, symbol) {
  const move = legalMoves(room, symbol).find(option =>
    option.from === requestedMove?.from && option.to === requestedMove?.to);
  if (!move) return null;
  makeMove(room, move, symbol);
  const opponent = other(symbol);
  room.turn = opponent;
  const replies = legalMoves(room, opponent);
  if (!replies.length) {
    if (isInCheck(room, opponent)) room.winner = symbol;
    else room.draw = true;
  } else if (room.halfmoveClock >= 100) {
    room.draw = true;
  }
  return move.to;
}

function isValidMove(room, move) {
  return legalMoves(room, room.turn).some(option => option.from === move?.from && option.to === move?.to);
}

function evaluate(room) {
  let score = 0;
  for (let index = 0; index < 64; index++) {
    if (!room.board[index]) continue;
    const value = VALUES[room.chessPieces[index]];
    score += room.board[index] === 'O' ? value : -value;
  }
  if (room.winner === 'O') return 100000;
  if (room.winner === 'X') return -100000;
  return score;
}

function scoreMove(room, move) {
  const next = cloneRoom(room);
  makeMove(next, move, 'O');
  let score = evaluate(next);
  if (move.capture !== undefined) score += VALUES[room.chessPieces[move.capture]];
  if (move.promotion) score += 800;
  if (isInCheck(next, 'X')) score += 40;
  const replies = legalMoves(next, 'X');
  if (!replies.length) return isInCheck(next, 'X') ? 100000 : 0;
  const strongestReply = replies.reduce((worst, reply) => {
    const afterReply = cloneRoom(next);
    makeMove(afterReply, reply, 'X');
    return Math.min(worst, evaluate(afterReply));
  }, Infinity);
  return score + strongestReply * 0.35;
}

function chooseAiMove(room) {
  const moves = legalMoves(room, 'O');
  const random = () => moves[Math.floor(Math.random() * moves.length)];
  if (!moves.length || room.aiDifficulty === 'easy') return random();
  if (room.aiDifficulty === 'medium' && Math.random() < 0.35) return random();
  return moves.reduce((best, move) => scoreMove(room, move) > scoreMove(room, best) ? move : best, moves[0]);
}

function publicState(room) {
  const moves = room.winner || room.draw ? [] : legalMoves(room, room.turn);
  const checkedKing = isInCheck(room, room.turn) ? kingIndex(room, room.turn) : null;
  return {
    legalMoves: moves,
    movablePieces: [...new Set(moves.map(move => move.from))],
    chessPieces: room.chessPieces,
    inCheck: checkedKing !== null,
    checkedKing,
    halfmoveClock: room.halfmoveClock
  };
}

module.exports = {
  id: 'chess',
  name: 'Chess',
  rows: SIZE,
  cols: SIZE,
  connectLength: null,
  createFields,
  applyMove,
  isValidMove,
  chooseAiMove,
  publicState
};
