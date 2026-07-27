const ROWS = 6;
const COLS = 7;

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

function availableColumns(board) {
  return Array.from({ length: COLS }, (_, column) => column).filter(column => !board[column]);
}

function dropIndex(board, column) {
  if (!Number.isInteger(column) || column < 0 || column >= COLS || board[column]) return null;
  for (let row = ROWS - 1; row >= 0; row--) {
    const index = row * COLS + column;
    if (!board[index]) return index;
  }
  return null;
}

function findWinner(board) {
  const directions = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < COLS; column++) {
      const start = row * COLS + column;
      const symbol = board[start];
      if (!symbol) continue;
      for (const [rowStep, columnStep] of directions) {
        const line = [];
        for (let offset = 0; offset < 4; offset++) {
          const nextRow = row + rowStep * offset;
          const nextColumn = column + columnStep * offset;
          if (nextRow < 0 || nextRow >= ROWS || nextColumn < 0 || nextColumn >= COLS) break;
          const index = nextRow * COLS + nextColumn;
          if (board[index] !== symbol) break;
          line.push(index);
        }
        if (line.length === 4) return { symbol, line };
      }
    }
  }
  return null;
}

function placeOnBoard(board, column, symbol) {
  const index = dropIndex(board, column);
  if (index === null) return null;
  board[index] = symbol;
  return index;
}

function applyMove(room, requestedIndex, symbol) {
  const column = requestedIndex % COLS;
  const index = placeOnBoard(room.board, column, symbol);
  if (index === null) return null;
  const result = findWinner(room.board);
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

function isValidMove(room, requestedIndex) {
  if (!Number.isInteger(requestedIndex) || requestedIndex < 0 || requestedIndex >= ROWS * COLS) return false;
  return dropIndex(room.board, requestedIndex % COLS) !== null;
}

function winningColumn(board, symbol) {
  for (const column of availableColumns(board)) {
    const next = [...board];
    placeOnBoard(next, column, symbol);
    if (findWinner(next)?.symbol === symbol) return column;
  }
  return null;
}

function scoreBoard(board) {
  const result = findWinner(board);
  if (result?.symbol === 'O') return 100000;
  if (result?.symbol === 'X') return -100000;
  let score = 0;
  for (let row = 0; row < ROWS; row++) {
    if (board[row * COLS + 3] === 'O') score += 5;
    if (board[row * COLS + 3] === 'X') score -= 5;
  }
  return score;
}

function minimax(board, depth, maximizing, alpha, beta) {
  if (depth === 0 || findWinner(board) || board.every(Boolean)) return scoreBoard(board);
  const columns = availableColumns(board);
  if (maximizing) {
    let best = -Infinity;
    for (const column of columns) {
      const next = [...board];
      placeOnBoard(next, column, 'O');
      best = Math.max(best, minimax(next, depth - 1, false, alpha, beta));
      alpha = Math.max(alpha, best);
      if (beta <= alpha) break;
    }
    return best;
  }
  let best = Infinity;
  for (const column of columns) {
    const next = [...board];
    placeOnBoard(next, column, 'X');
    best = Math.min(best, minimax(next, depth - 1, true, alpha, beta));
    beta = Math.min(beta, best);
    if (beta <= alpha) break;
  }
  return best;
}

function chooseAiMove(room) {
  const columns = availableColumns(room.board);
  const randomColumn = () => columns[Math.floor(Math.random() * columns.length)];
  const winning = winningColumn(room.board, 'O');
  if (winning !== null) return winning;
  if (room.aiDifficulty === 'easy') return randomColumn();

  const threat = winningColumn(room.board, 'X');
  if (room.aiDifficulty === 'medium') {
    if (threat !== null && Math.random() < 0.8) return threat;
    return Math.random() < 0.5 ? randomColumn() : [3, 2, 4, 1, 5, 0, 6].find(column => columns.includes(column));
  }

  if (threat !== null) return threat;
  let bestScore = -Infinity;
  let bestColumns = [];
  for (const column of columns) {
    const next = [...room.board];
    placeOnBoard(next, column, 'O');
    const score = minimax(next, 4, false, -Infinity, Infinity);
    if (score > bestScore) {
      bestScore = score;
      bestColumns = [column];
    } else if (score === bestScore) {
      bestColumns.push(column);
    }
  }
  return [3, 2, 4, 1, 5, 0, 6].find(column => bestColumns.includes(column));
}

module.exports = {
  id: 'connect-four',
  name: 'Four in a Row',
  rows: ROWS,
  cols: COLS,
  connectLength: 4,
  createFields,
  applyMove,
  isValidMove,
  chooseAiMove
};

