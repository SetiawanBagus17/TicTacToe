const ROWS = 15;
const COLS = 15;
const DIRECTIONS = [[0, 1], [1, 0], [1, 1], [1, -1]];

function createFields() {
  return {
    board: Array(ROWS * COLS).fill(null),
    moveHistory: null,
    turn: 'X',
    winner: null,
    winningLine: [],
    draw: false
  };
}

function isValidMove(room, index) {
  return Number.isInteger(index) && index >= 0 && index < ROWS * COLS && !room.board[index];
}

function lineThrough(board, index, symbol, rowStep, columnStep) {
  const originRow = Math.floor(index / COLS);
  const originColumn = index % COLS;
  const before = [];
  const after = [];

  for (let distance = 1; distance < 5; distance++) {
    const row = originRow - rowStep * distance;
    const column = originColumn - columnStep * distance;
    if (row < 0 || row >= ROWS || column < 0 || column >= COLS) break;
    const next = row * COLS + column;
    if (board[next] !== symbol) break;
    before.unshift(next);
  }

  for (let distance = 1; distance < 5; distance++) {
    const row = originRow + rowStep * distance;
    const column = originColumn + columnStep * distance;
    if (row < 0 || row >= ROWS || column < 0 || column >= COLS) break;
    const next = row * COLS + column;
    if (board[next] !== symbol) break;
    after.push(next);
  }

  return [...before, index, ...after];
}

function findWinner(board, lastIndex, symbol) {
  for (const [rowStep, columnStep] of DIRECTIONS) {
    const line = lineThrough(board, lastIndex, symbol, rowStep, columnStep);
    if (line.length >= 5) {
      const position = line.indexOf(lastIndex);
      const start = Math.max(0, Math.min(position - 4, line.length - 5));
      return { symbol, line: line.slice(start, start + 5) };
    }
  }
  return null;
}

function applyMove(room, index, symbol) {
  if (!isValidMove(room, index)) return null;
  room.board[index] = symbol;
  const result = findWinner(room.board, index, symbol);
  if (result) {
    room.winner = result.symbol;
    room.winningLine = result.line;
  } else if (room.board.every(Boolean)) {
    room.draw = true;
  } else {
    room.turn = room.turn === 'X' ? 'O' : 'X';
  }
  return index;
}

function candidateMoves(board) {
  const occupied = board.some(Boolean);
  if (!occupied) return [Math.floor(ROWS / 2) * COLS + Math.floor(COLS / 2)];
  const candidates = new Set();
  board.forEach((value, index) => {
    if (!value) return;
    const row = Math.floor(index / COLS);
    const column = index % COLS;
    for (let rowOffset = -2; rowOffset <= 2; rowOffset++) {
      for (let columnOffset = -2; columnOffset <= 2; columnOffset++) {
        const nextRow = row + rowOffset;
        const nextColumn = column + columnOffset;
        if (nextRow < 0 || nextRow >= ROWS || nextColumn < 0 || nextColumn >= COLS) continue;
        const next = nextRow * COLS + nextColumn;
        if (!board[next]) candidates.add(next);
      }
    }
  });
  return [...candidates];
}

function winningMove(board, symbol, candidates) {
  for (const index of candidates) {
    board[index] = symbol;
    const wins = Boolean(findWinner(board, index, symbol));
    board[index] = null;
    if (wins) return index;
  }
  return null;
}

function directionalStrength(board, index, symbol) {
  let total = 0;
  for (const [rowStep, columnStep] of DIRECTIONS) {
    const line = lineThrough(board, index, symbol, rowStep, columnStep);
    const length = line.length;
    total += [0, 2, 12, 70, 500, 10000][Math.min(length, 5)];
  }
  return total;
}

function scoreMove(board, index) {
  board[index] = 'O';
  const attack = directionalStrength(board, index, 'O');
  board[index] = 'X';
  const defense = directionalStrength(board, index, 'X');
  board[index] = null;
  const row = Math.floor(index / COLS);
  const column = index % COLS;
  const centerDistance = Math.abs(row - 7) + Math.abs(column - 7);
  return attack * 1.2 + defense - centerDistance * 0.2;
}

function chooseAiMove(room) {
  const candidates = candidateMoves(room.board);
  const randomMove = () => candidates[Math.floor(Math.random() * candidates.length)];
  const win = winningMove(room.board, 'O', candidates);
  if (win !== null) return win;
  if (room.aiDifficulty === 'easy') return randomMove();

  const block = winningMove(room.board, 'X', candidates);
  if (room.aiDifficulty === 'medium') {
    if (block !== null && Math.random() < 0.85) return block;
    if (Math.random() < 0.45) return randomMove();
  } else if (block !== null) {
    return block;
  }

  let bestScore = -Infinity;
  let bestMoves = [];
  for (const index of candidates) {
    const score = scoreMove(room.board, index);
    if (score > bestScore) {
      bestScore = score;
      bestMoves = [index];
    } else if (score === bestScore) {
      bestMoves.push(index);
    }
  }
  return bestMoves[Math.floor(Math.random() * bestMoves.length)];
}

module.exports = {
  id: 'gomoku',
  name: 'Gomoku',
  rows: ROWS,
  cols: COLS,
  connectLength: 5,
  createFields,
  applyMove,
  isValidMove,
  chooseAiMove
};

