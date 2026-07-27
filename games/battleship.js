const SIZE = 10;
const FLEET = [
  { name: 'Carrier', length: 5 },
  { name: 'Battleship', length: 4 },
  { name: 'Cruiser', length: 3 },
  { name: 'Submarine', length: 3 },
  { name: 'Destroyer', length: 2 }
];

function placeFleet() {
  const occupancy = Array(SIZE * SIZE).fill(null);
  const ships = [];
  FLEET.forEach(({ name, length }, shipIndex) => {
    let positions;
    do {
      const horizontal = Math.random() < 0.5;
      const row = Math.floor(Math.random() * (horizontal ? SIZE : SIZE - length + 1));
      const column = Math.floor(Math.random() * (horizontal ? SIZE - length + 1 : SIZE));
      positions = Array.from({ length }, (_, offset) =>
        (row + (horizontal ? 0 : offset)) * SIZE + column + (horizontal ? offset : 0));
    } while (positions.some(index => occupancy[index] !== null));
    positions.forEach(index => { occupancy[index] = shipIndex; });
    ships.push({ name, length, positions, hits: [] });
  });
  return { occupancy, ships, shots: Array(SIZE * SIZE).fill(null) };
}

function createFields() {
  return {
    board: Array(SIZE * SIZE).fill(null),
    battleBoards: { X: placeFleet(), O: placeFleet() },
    battleLastShot: null,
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

function isSunk(ship) {
  return ship.hits.length === ship.length;
}

function applyMove(room, index, symbol) {
  const targetSymbol = other(symbol);
  const target = room.battleBoards[targetSymbol];
  if (!Number.isInteger(index) || index < 0 || index >= SIZE * SIZE || target.shots[index]) return null;

  const shipIndex = target.occupancy[index];
  const hit = shipIndex !== null;
  let sunkShip = null;
  target.shots[index] = hit ? 'hit' : 'miss';
  if (hit) {
    const ship = target.ships[shipIndex];
    ship.hits.push(index);
    if (isSunk(ship)) sunkShip = ship.name;
  }
  room.battleLastShot = { by: symbol, index, result: hit ? 'hit' : 'miss', sunkShip };

  if (target.ships.every(isSunk)) room.winner = symbol;
  else room.turn = targetSymbol;
  return index;
}

function isValidMove(room, index) {
  if (!Number.isInteger(index) || index < 0 || index >= SIZE * SIZE) return false;
  return !room.battleBoards[other(room.turn)].shots[index];
}

function availableShots(board) {
  return board.shots.map((shot, index) => shot ? null : index).filter(index => index !== null);
}

function huntTargets(board) {
  const candidates = new Set();
  board.ships.filter(ship => ship.hits.length && !isSunk(ship)).forEach(ship => {
    ship.hits.forEach(index => {
      const row = Math.floor(index / SIZE);
      const column = index % SIZE;
      [[-1,0],[1,0],[0,-1],[0,1]].forEach(([rowStep, columnStep]) => {
        const nextRow = row + rowStep;
        const nextColumn = column + columnStep;
        if (nextRow < 0 || nextRow >= SIZE || nextColumn < 0 || nextColumn >= SIZE) return;
        const next = nextRow * SIZE + nextColumn;
        if (!board.shots[next]) candidates.add(next);
      });
    });
  });
  return [...candidates];
}

function chooseAiMove(room) {
  const target = room.battleBoards.X;
  const available = availableShots(target);
  const random = choices => choices[Math.floor(Math.random() * choices.length)];
  if (room.aiDifficulty === 'easy') return random(available);

  const targets = huntTargets(target);
  if (targets.length && (room.aiDifficulty === 'hard' || Math.random() < 0.82)) return random(targets);
  if (room.aiDifficulty === 'medium') return random(available);

  const parity = available.filter(index => (Math.floor(index / SIZE) + index % SIZE) % 2 === 0);
  return random(parity.length ? parity : available);
}

function targetView(board) {
  return board.shots.map((shot, index) => {
    if (!shot) return null;
    if (shot === 'miss') return 'miss';
    const ship = board.ships[board.occupancy[index]];
    return isSunk(ship) ? 'sunk' : 'hit';
  });
}

function ownView(board) {
  return board.occupancy.map((shipIndex, index) => {
    if (board.shots[index] === 'miss') return 'miss';
    if (shipIndex === null) return null;
    if (isSunk(board.ships[shipIndex])) return 'sunk';
    return board.shots[index] === 'hit' ? 'hit' : 'ship';
  });
}

function fleetStatus(board, concealDamage = false) {
  return board.ships.map(ship => ({
    name: ship.name,
    length: ship.length,
    hits: concealDamage && !isSunk(ship) ? null : ship.hits.length,
    sunk: isSunk(ship)
  }));
}

function publicState(room, viewerId) {
  const viewer = room.players.find(player => player.id === viewerId);
  if (!viewer) {
    return {
      board: Array(SIZE * SIZE).fill(null),
      ownBoard: Array(SIZE * SIZE).fill(null),
      ownShips: [],
      legalMoves: [],
      ownFleet: [],
      opponentFleet: [],
      battleLastShot: room.battleLastShot
    };
  }
  const own = room.battleBoards[viewer.symbol];
  const opponent = room.battleBoards[other(viewer.symbol)];
  return {
    board: targetView(opponent),
    ownBoard: ownView(own),
    ownShips: own.ships.map(ship => ({ name: ship.name, length: ship.length, positions: ship.positions })),
    legalMoves: room.winner || room.draw || room.turn !== viewer.symbol ? [] : availableShots(opponent),
    ownFleet: fleetStatus(own),
    opponentFleet: fleetStatus(opponent, true),
    battleLastShot: room.battleLastShot
  };
}

module.exports = {
  id: 'battleship',
  name: 'Battleship',
  rows: SIZE,
  cols: SIZE,
  connectLength: null,
  createFields,
  applyMove,
  isValidMove,
  chooseAiMove,
  publicState
};
