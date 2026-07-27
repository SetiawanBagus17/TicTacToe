const $ = selector => document.querySelector(selector);
const roomChip = $('.room-chip');
const roomLabel = document.createElement('span');
roomLabel.textContent = 'ROOM';
const roomCodeDisplay = document.createElement('strong');
roomCodeDisplay.id = 'display-code';
roomCodeDisplay.textContent = '-----';
const copyCodeButton = document.createElement('button');
copyCodeButton.id = 'copy-btn';
copyCodeButton.type = 'button';
copyCodeButton.textContent = 'Copy code';
copyCodeButton.title = 'Copy room code';
copyCodeButton.setAttribute('aria-label', 'Copy room code');
roomChip.replaceChildren(roomLabel, roomCodeDisplay, copyCodeButton);

const playerId = localStorage.getItem('gridline-player-id') || crypto.randomUUID();
localStorage.setItem('gridline-player-id', playerId);

let state = null;
let roomCode = null;
let myName = localStorage.getItem('gridline-player-name') || '';
let previousBoard = Array(9).fill(null);
let previousOwnBoard = [];
let aiDifficulty = 'medium';
let selectedGameType = 'tic-tac-toe';
let selectedPiece = null;
let toastTimer;

const CHESS_GLYPHS = {
  X: { K: '\u265A', Q: '\u265B', R: '\u265C', B: '\u265D', N: '\u265E', P: '\u265F' },
  O: { K: '\u265A', Q: '\u265B', R: '\u265C', B: '\u265D', N: '\u265E', P: '\u265F' }
};

const els = {
  lobby: $('#lobby'), game: $('#game'), name: $('#player-name'), code: $('#room-code'),
  create: $('#create-btn'), ai: $('#ai-btn'), join: $('#join-btn'), leave: $('#leave-btn'), copy: $('#copy-btn'),
  displayCode: $('#display-code'), board: $('#board'), round: $('#round-number'),
  gameLabel: $('#game-label'), heading: $('#status-heading'), detail: $('#status-detail'),
  rematch: $('#rematch-btn'), toast: $('#toast'), targetLabel: $('#target-label'),
  fleetPanel: $('#fleet-panel'), ownBoard: $('#own-board'), fleetStatus: $('#fleet-status'), fleetCount: $('#fleet-count')
};

els.name.value = myName;

function ensureBoard() {
  if (els.board.children.length !== state.board.length) {
    els.board.replaceChildren();
    for (let index = 0; index < state.board.length; index++) {
      const cell = document.createElement('button');
      cell.className = 'cell';
      cell.dataset.index = index;
      cell.setAttribute('role', 'gridcell');
      const piece = document.createElement('span');
      piece.className = 'piece';
      cell.appendChild(piece);
      cell.addEventListener('click', () => move(index));
      els.board.appendChild(cell);
    }
  }
  els.board.className = `board ${state.gameType}`;
  els.board.style.gridTemplateColumns = `repeat(${state.cols}, 1fr)`;
  els.board.style.gridTemplateRows = `repeat(${state.rows}, 1fr)`;
  els.board.setAttribute('aria-label', `${state.gameName} board`);
}

function ensureFleetBoard() {
  if (state.gameType !== 'battleship' || !state.ownBoard) return;
  if (els.ownBoard.children.length === state.ownBoard.length) return;
  els.ownBoard.replaceChildren();
  state.ownBoard.forEach((_, index) => {
    const cell = document.createElement('div');
    cell.className = 'fleet-cell';
    cell.setAttribute('role', 'gridcell');
    cell.setAttribute('aria-label', `Fleet square ${index + 1}`);
    const piece = document.createElement('span');
    piece.className = 'piece';
    cell.appendChild(piece);
    els.ownBoard.appendChild(cell);
  });
}

const stream = new EventSource(`/api/events?id=${encodeURIComponent(playerId)}`);
stream.addEventListener('state', event => {
  const next = JSON.parse(event.data);
  if (roomCode && next.code === roomCode) {
    state = next;
    render();
  }
});
stream.onerror = () => showToast('Reconnecting…');

async function api(path, body) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}

function getName() {
  const value = els.name.value.trim();
  if (!value) {
    els.name.focus();
    showToast('Enter your name first');
    return null;
  }
  myName = value.slice(0, 18);
  localStorage.setItem('gridline-player-name', myName);
  return myName;
}

async function createRoom() {
  const name = getName();
  if (!name) return;
  setBusy(els.create, true);
  try {
    state = await api('/api/rooms', { id: playerId, name, gameType: selectedGameType });
    enterRoom(state.code);
  } catch (error) { showToast(error.message); }
  finally { setBusy(els.create, false); }
}

async function playAi() {
  const name = getName();
  if (!name) return;
  setBusy(els.ai, true);
  try {
    const created = await api('/api/rooms', { id: playerId, name, gameType: selectedGameType });
    state = await api(`/api/rooms/${created.code}/ai`, { id: playerId, difficulty: aiDifficulty });
    enterRoom(created.code);
  } catch (error) { showToast(error.message); }
  finally { setBusy(els.ai, false); }
}

async function joinRoom() {
  const name = getName();
  if (!name) return;
  const code = els.code.value.trim().toUpperCase();
  if (code.length !== 5) return showToast('Enter the 5-character room code');
  setBusy(els.join, true);
  try {
    state = await api(`/api/rooms/${code}/join`, { id: playerId, name });
    enterRoom(code);
  } catch (error) { showToast(error.message); }
  finally { setBusy(els.join, false); }
}

function enterRoom(code) {
  roomCode = code;
  previousBoard = state?.board ? [...state.board] : Array(9).fill(null);
  previousOwnBoard = state?.ownBoard ? [...state.ownBoard] : [];
  els.displayCode.textContent = code;
  els.lobby.classList.remove('active');
  els.game.classList.add('active');
  history.replaceState(null, '', `#${code}`);
  render();
}

async function move(index) {
  if (['checkers', 'chess'].includes(state?.gameType)) {
    const destinations = state.legalMoves
      .filter(option => option.from === selectedPiece)
      .map(option => option.to);
    if (selectedPiece !== null && destinations.includes(index)) {
      const from = selectedPiece;
      selectedPiece = null;
      try { await api(`/api/rooms/${roomCode}/move`, { id: playerId, index, from }); }
      catch (error) { showToast(error.message); }
    } else if (state.movablePieces.includes(index)) {
      selectedPiece = index;
      render();
    }
    return;
  }
  if (state?.gameType === 'battleship' && !state.legalMoves.includes(index)) return;
  if (!state || (state.gameType !== 'connect-four' && state.board[index])) return;
  try { await api(`/api/rooms/${roomCode}/move`, { id: playerId, index }); }
  catch (error) { showToast(error.message); }
}

function animateToken(piece, type, movement = {}) {
  if (typeof piece.animate !== 'function') return;
  piece.getAnimations().forEach(animation => animation.cancel());
  const animations = {
    mark: {
      frames: [
        { opacity: 0, transform: 'scale(.15) rotate(-20deg)' },
        { opacity: 1, transform: 'scale(1.18) rotate(4deg)', offset: .7 },
        { opacity: 1, transform: 'scale(1) rotate(0)' }
      ],
      duration: 560,
      easing: 'cubic-bezier(.2,1.35,.35,1)'
    },
    drop: {
      frames: [
        { opacity: .35, transform: `translateY(${movement.y}) scale(.82)` },
        { opacity: 1, transform: 'translateY(6%) scale(1.06,.92)', offset: .74 },
        { transform: 'translateY(-3%) scale(.98,1.02)', offset: .88 },
        { opacity: 1, transform: 'translateY(0) scale(1)' }
      ],
      duration: 760,
      easing: 'cubic-bezier(.24,.8,.32,1.08)'
    },
    stone: {
      frames: [
        { opacity: 0, transform: 'translateY(-45%) scale(1.5)', filter: 'blur(2px)' },
        { opacity: 1, transform: 'translateY(6%) scale(.9)', filter: 'blur(0)', offset: .68 },
        { transform: 'translateY(0) scale(1)', filter: 'blur(0)' }
      ],
      duration: 540,
      easing: 'cubic-bezier(.18,1.28,.4,1)'
    },
    place: {
      frames: [
        { opacity: 0, transform: 'scale(.2)' },
        { opacity: 1, transform: 'scale(1.16)', offset: .72 },
        { transform: 'scale(1)' }
      ],
      duration: 500,
      easing: 'cubic-bezier(.2,1.25,.4,1)'
    },
    flip: {
      frames: [
        { transform: 'perspective(300px) rotateY(0) scale(1)' },
        { transform: 'perspective(300px) rotateY(90deg) scale(.78)', filter: 'brightness(1.5)', offset: .48 },
        { transform: 'perspective(300px) rotateY(180deg) scale(1)', filter: 'brightness(1)' }
      ],
      duration: 720,
      easing: 'ease-in-out'
    },
    splash: {
      frames: [
        { opacity: 0, transform: 'scale(.2)', filter: 'blur(3px)' },
        { opacity: 1, transform: 'scale(1.45)', filter: 'blur(0)', offset: .55 },
        { opacity: 1, transform: 'scale(1)' }
      ],
      duration: 620,
      easing: 'cubic-bezier(.2,1.2,.35,1)'
    },
    blast: {
      frames: [
        { opacity: 0, transform: 'scale(.15) rotate(-25deg)', filter: 'brightness(2)' },
        { opacity: 1, transform: 'scale(1.5) rotate(8deg)', filter: 'brightness(1.7)', offset: .5 },
        { transform: 'scale(.9) rotate(-3deg)', offset: .78 },
        { transform: 'scale(1) rotate(0)', filter: 'brightness(1)' }
      ],
      duration: 720,
      easing: 'cubic-bezier(.18,1.3,.32,1)'
    },
    jump: {
      frames: [
        { transform: `translate(${movement.x}, ${movement.y}) scale(1)`, filter: 'drop-shadow(0 2px 1px rgba(0,0,0,.25))' },
        { transform: 'translate(0, 0) scale(1.24)', filter: 'drop-shadow(0 15px 6px rgba(0,0,0,.3))', offset: .68 },
        { transform: 'translate(0, 0) scale(1)', filter: 'drop-shadow(0 2px 1px rgba(0,0,0,.2))' }
      ],
      duration: 720,
      easing: 'cubic-bezier(.2,.75,.28,1)'
    },
    slide: {
      frames: [
        { opacity: .72, transform: `translate(${movement.x}, ${movement.y}) scale(.92)`, filter: 'drop-shadow(0 2px 1px rgba(0,0,0,.3))' },
        { opacity: 1, transform: 'translate(0, 0) scale(1.1)', filter: 'drop-shadow(0 12px 5px rgba(0,0,0,.34))', offset: .78 },
        { transform: 'translate(0, 0) scale(1)', filter: 'drop-shadow(0 2px 1px rgba(0,0,0,.2))' }
      ],
      duration: 620,
      easing: 'cubic-bezier(.2,.82,.3,1)'
    }
  };
  const settings = animations[type];
  if (!settings) return;
  piece.animate(settings.frames, {
    duration: settings.duration,
    easing: settings.easing,
    fill: 'both'
  });
}

function renderFleet() {
  const active = state.gameType === 'battleship' && Array.isArray(state.ownBoard);
  els.targetLabel.classList.toggle('hidden', !active);
  els.fleetPanel.classList.toggle('hidden', !active);
  if (!active) {
    previousOwnBoard = [];
    return;
  }

  els.ownBoard.style.gridTemplateColumns = 'repeat(10, 1fr)';
  const shipParts = new Map();
  state.ownShips.forEach(ship => {
    const horizontal = ship.positions.length < 2 || ship.positions[1] - ship.positions[0] === 1;
    ship.positions.forEach((position, partIndex) => {
      const part = partIndex === 0 ? 'bow' : partIndex === ship.positions.length - 1 ? 'stern' : 'body';
      shipParts.set(position, {
        name: ship.name,
        orientation: horizontal ? 'horizontal' : 'vertical',
        part,
        deck: partIndex === Math.floor(ship.positions.length / 2)
      });
    });
  });
  els.ownBoard.querySelectorAll('.fleet-cell').forEach((cell, index) => {
    const value = state.ownBoard[index];
    const previousValue = previousOwnBoard[index];
    const piece = cell.querySelector('.piece');
    cell.className = `fleet-cell ${value || ''}`;
    const shipPart = shipParts.get(index);
    if (shipPart) {
      cell.classList.add('has-ship', `ship-${shipPart.orientation}`, `ship-${shipPart.part}`);
      if (shipPart.deck) cell.classList.add('ship-deck');
      cell.title = shipPart.name;
    } else {
      cell.removeAttribute('title');
    }
    piece.textContent = value === 'miss' ? '\u2022' : ['hit', 'sunk'].includes(value) ? '\u00D7' : '';
    if (previousValue !== value && state.lastMove?.to === index && value) {
      cell.classList.add(value === 'miss' ? 'shot-miss' : 'shot-hit');
      animateToken(piece, value === 'miss' ? 'splash' : 'blast');
    }
  });

  const afloat = state.ownFleet.filter(ship => !ship.sunk).length;
  els.fleetCount.textContent = `${afloat} ${afloat === 1 ? 'ship' : 'ships'} afloat`;
  els.fleetStatus.innerHTML = state.ownFleet.map(ship =>
    `<span class="${ship.sunk ? 'sunk' : ''}">${escapeHtml(ship.name)} <b>${ship.length}</b></span>`).join('');
  previousOwnBoard = [...state.ownBoard];
}

function render() {
  if (!state) return;
  document.body.dataset.gameTheme = state.gameType;
  ensureBoard();
  ensureFleetBoard();
  const me = state.players.find(p => p.id === playerId);
  const current = state.players.find(p => p.symbol === state.turn);
  const gameOver = Boolean(state.winner || state.draw);
  if (state.gameType === 'checkers') {
    if (state.forcedFrom !== null) selectedPiece = state.forcedFrom;
    else if (!state.movablePieces.includes(selectedPiece)) selectedPiece = null;
  } else if (state.gameType === 'chess') {
    if (!state.movablePieces.includes(selectedPiece)) selectedPiece = null;
  } else {
    selectedPiece = null;
  }
  const selectionDestinations = ['checkers', 'chess'].includes(state.gameType) && selectedPiece !== null
    ? state.legalMoves.filter(option => option.from === selectedPiece).map(option => option.to)
    : [];
  els.round.textContent = state.round;
  els.gameLabel.textContent = state.gameName.toUpperCase();

  document.querySelectorAll('.cell').forEach((cell, index) => {
    const value = state.board[index];
    const piece = cell.querySelector('.piece');
    const previousValue = previousBoard[index];
    const changed = previousValue !== value;
    piece.textContent = value === 'X' ? '×' : value === 'O' ? '○' : '';
    piece.style.removeProperty('--move-x');
    piece.style.removeProperty('--move-y');
    piece.style.removeProperty('--drop-y');
    cell.className = `cell ${value ? value.toLowerCase() : ''}`;
    if (['connect-four', 'gomoku', 'checkers'].includes(state.gameType)) {
      piece.textContent = value ? '\u25CF' : '';
    }
    if (state.gameType === 'checkers') {
      const row = Math.floor(index / state.cols);
      const column = index % state.cols;
      if ((row + column) % 2) cell.classList.add('dark');
      if (state.kings.includes(index)) piece.textContent = '\u265B';
      if (selectedPiece === index) cell.classList.add('selected');
      if (selectionDestinations.includes(index)) cell.classList.add('legal');
    }
    if (state.gameType === 'chess') {
      const row = Math.floor(index / state.cols);
      const column = index % state.cols;
      if ((row + column) % 2) cell.classList.add('dark');
      piece.textContent = value ? CHESS_GLYPHS[value][state.chessPieces[index]] : '';
      if (selectedPiece === index) cell.classList.add('selected');
      if (selectionDestinations.includes(index)) cell.classList.add('legal');
      if (state.checkedKing === index) cell.classList.add('check');
    }
    if (state.gameType === 'battleship') {
      piece.textContent = value === 'miss' ? '\u2022' : value ? '\u00D7' : '';
      if (value) cell.classList.add(value);
    }
    if (changed && state.lastMove) {
      const isDestination = state.lastMove.to === index && Boolean(value);
      if (state.gameType === 'tic-tac-toe') {
        if (isDestination) {
          cell.classList.add('mark-in');
          animateToken(piece, 'mark');
        }
        else if (previousValue && !value) cell.classList.add('mark-removed', `removed-${previousValue.toLowerCase()}`);
      } else if (state.gameType === 'connect-four' && isDestination) {
        const dropY = `${(Math.floor(index / state.cols) + 1) * -108}%`;
        piece.style.setProperty('--drop-y', dropY);
        cell.classList.add('disc-drop');
        animateToken(piece, 'drop', { y: dropY });
      } else if (state.gameType === 'gomoku' && isDestination) {
        cell.classList.add('stone-place');
        animateToken(piece, 'stone');
      } else if (state.gameType === 'battleship' && isDestination) {
        cell.classList.add(value === 'miss' ? 'shot-miss' : 'shot-hit');
        animateToken(piece, value === 'miss' ? 'splash' : 'blast');
      } else if (['checkers', 'chess'].includes(state.gameType) && isDestination) {
        const from = state.lastMove.from;
        if (Number.isInteger(from)) {
          const moveX = `${(from % state.cols) - (index % state.cols)}00%`;
          const moveY = `${Math.floor(from / state.cols) - Math.floor(index / state.cols)}00%`;
          piece.style.setProperty('--move-x', moveX);
          piece.style.setProperty('--move-y', moveY);
          animateToken(piece, state.gameType === 'checkers' ? 'jump' : 'slide', { x: moveX, y: moveY });
        }
        cell.classList.add(state.gameType === 'checkers' ? 'checker-move' : 'chess-move');
      }
    }
    if (value && state.oldestMarks?.[value] === index) cell.classList.add('oldest');
    if (state.winningLine.includes(index)) cell.classList.add('win');
    const columnFull = state.gameType === 'connect-four' && Boolean(state.board[index % state.cols]);
    const battleshipIllegal = state.gameType === 'battleship' && !state.legalMoves?.includes(index);
    const selectionIllegal = ['checkers', 'chess'].includes(state.gameType)
      && !state.movablePieces.includes(index) && !selectionDestinations.includes(index);
    cell.disabled = !me || state.players.length < 2 || gameOver || me.symbol !== state.turn
      || (state.gameType === 'connect-four' ? columnFull
        : state.gameType === 'battleship' ? battleshipIllegal
          : ['checkers', 'chess'].includes(state.gameType) ? selectionIllegal : Boolean(value));
    cell.setAttribute('aria-label', state.gameType === 'connect-four'
      ? `Column ${(index % state.cols) + 1}`
      : `Square ${index + 1}`);
  });
  previousBoard = [...state.board];
  renderFleet();

  ['X', 'O'].forEach(symbol => {
    const player = state.players.find(p => p.symbol === symbol);
    const card = $(`#player-${symbol.toLowerCase()}`);
    card.querySelector('.symbol').textContent = ['connect-four', 'gomoku', 'checkers'].includes(state.gameType)
      ? '\u25CF'
      : symbol === 'X' ? '\u00D7' : '\u25CB';
    if (state.gameType === 'chess') card.querySelector('.symbol').textContent = CHESS_GLYPHS[symbol].K;
    if (state.gameType === 'battleship') card.querySelector('.symbol').textContent = '\u2693';
    card.classList.toggle('active', !gameOver && state.turn === symbol);
    card.querySelector('strong').innerHTML = player ? `${escapeHtml(player.name)}${player.connected ? '<i class="online-dot"></i>' : ''}${player.id === playerId ? ' (you)' : ''}` : 'Waiting…';
    card.querySelector('.score').textContent = state.scores[symbol];
  });

  if (state.players.length < 2) {
    els.heading.innerHTML = 'Waiting for<br><em>your opponent.</em>';
    els.detail.textContent = 'Share your room code to invite a friend.';
  } else if (state.winner) {
    const winner = state.players.find(p => p.symbol === state.winner);
    els.heading.innerHTML = winner.id === playerId ? 'That’s three.<br><em>You won!</em>' : `${escapeHtml(winner.name)} wins<br><em>this round.</em>`;
    els.detail.textContent = `A clean line for ${state.winner}. Ready to go again?`;
  } else if (state.draw) {
    els.heading.innerHTML = 'Perfectly<br><em>matched.</em>';
    els.detail.textContent = 'No empty squares, no winner. One more?';
  } else if (current?.id === playerId) {
    els.heading.innerHTML = 'Your move.<br><em>Make it count.</em>';
    els.detail.textContent = `You’re playing ${me.symbol}. Choose any open square.`;
  } else {
    els.heading.innerHTML = `${escapeHtml(current?.name || 'Opponent')} is<br><em>thinking…</em>`;
    els.detail.textContent = `You’re playing ${me?.symbol || '—'}. Their move now.`;
  }
  if (state.gameType === 'connect-four' && state.winner) {
    const winner = state.players.find(player => player.symbol === state.winner);
    els.heading.innerHTML = winner.id === playerId
      ? 'Four in a row.<br><em>You won!</em>'
      : `${escapeHtml(winner.name)} connects<br><em>four to win.</em>`;
    els.detail.textContent = `Four connected for ${state.winner}. Ready to go again?`;
  } else if (state.gameType === 'connect-four' && current?.id === playerId && !gameOver) {
    els.detail.textContent = `You are playing ${me.symbol}. Choose a column.`;
  } else if (state.gameType === 'gomoku' && state.winner) {
    const winner = state.players.find(player => player.symbol === state.winner);
    els.heading.innerHTML = winner.id === playerId
      ? 'Five in a row.<br><em>You won!</em>'
      : `${escapeHtml(winner.name)} connects<br><em>five to win.</em>`;
    els.detail.textContent = `Five connected for ${state.winner}. Ready to go again?`;
  } else if (state.gameType === 'gomoku' && current?.id === playerId && !gameOver) {
    els.detail.textContent = `You are playing ${me.symbol}. Choose an open intersection.`;
  } else if (state.gameType === 'battleship' && state.winner) {
    const winner = state.players.find(player => player.symbol === state.winner);
    els.heading.innerHTML = winner.id === playerId
      ? 'Fleet destroyed.<br><em>You won!</em>'
      : `${escapeHtml(winner.name)} rules<br><em>the seas.</em>`;
    els.detail.textContent = 'Every enemy ship has been sunk. Ready for another battle?';
  } else if (state.gameType === 'battleship' && !gameOver) {
    const ownAfloat = state.ownFleet.filter(ship => !ship.sunk).length;
    const enemyAfloat = state.opponentFleet.filter(ship => !ship.sunk).length;
    const shot = state.battleLastShot;
    const shotText = shot
      ? ` Last shot: ${shot.result === 'hit' ? 'hit' : 'miss'}${shot.sunkShip ? ` - ${shot.sunkShip} sunk!` : '.'}`
      : '';
    if (current?.id === playerId) {
      els.heading.innerHTML = 'Choose a target.<br><em>Fire when ready.</em>';
      els.detail.textContent = `Enemy ships afloat: ${enemyAfloat}. Your ships afloat: ${ownAfloat}.${shotText}`;
    } else {
      els.heading.innerHTML = `${escapeHtml(current?.name || 'Opponent')} is<br><em>taking aim...</em>`;
      els.detail.textContent = `Your ships afloat: ${ownAfloat}. Enemy ships afloat: ${enemyAfloat}.${shotText}`;
    }
  } else if (state.gameType === 'checkers' && state.winner) {
    const winner = state.players.find(player => player.symbol === state.winner);
    els.heading.innerHTML = winner.id === playerId
      ? 'Last piece standing.<br><em>You won!</em>'
      : `${escapeHtml(winner.name)} rules<br><em>the board.</em>`;
    els.detail.textContent = `Final pieces: X ${state.pieceCounts.X} - O ${state.pieceCounts.O}.`;
  } else if (state.gameType === 'checkers' && state.draw) {
    els.heading.innerHTML = 'No way through.<br><em>It is a draw.</em>';
    els.detail.textContent = `Pieces remaining: X ${state.pieceCounts.X} - O ${state.pieceCounts.O}.`;
  } else if (state.gameType === 'checkers' && !gameOver) {
    const counts = `Pieces: X ${state.pieceCounts.X} - O ${state.pieceCounts.O}.`;
    if (current?.id === playerId && state.forcedFrom !== null) {
      els.detail.textContent = `Continue jumping with the selected piece. ${counts}`;
    } else if (current?.id === playerId) {
      els.detail.textContent = `Select a piece, then a highlighted destination. ${counts}`;
    } else {
      els.detail.textContent = counts;
    }
  } else if (state.gameType === 'chess' && state.winner) {
    const winner = state.players.find(player => player.symbol === state.winner);
    els.heading.innerHTML = winner.id === playerId
      ? 'Checkmate.<br><em>You won!</em>'
      : `${escapeHtml(winner.name)} delivers<br><em>checkmate.</em>`;
    els.detail.textContent = `${state.winner} controls the king. Ready for another game?`;
  } else if (state.gameType === 'chess' && state.draw) {
    els.heading.innerHTML = 'No legal move.<br><em>It is a draw.</em>';
    els.detail.textContent = 'Stalemate or the fifty-move rule ended this game.';
  } else if (state.gameType === 'chess' && !gameOver) {
    if (current?.id === playerId && state.inCheck) {
      els.heading.innerHTML = 'Your king is<br><em>in check.</em>';
      els.detail.textContent = 'Choose a legal move to protect your king.';
    } else if (current?.id === playerId) {
      els.detail.textContent = 'Select a piece, then choose a highlighted destination.';
    } else {
      els.detail.textContent = state.inCheck ? 'Their king is in check.' : 'Your opponent is choosing a move.';
    }
  }
  els.rematch.classList.toggle('hidden', !gameOver);
}

async function rematch() {
  try {
    await api(`/api/rooms/${roomCode}/rematch`, { id: playerId });
    showToast('New round started');
  } catch (error) { showToast(error.message); }
}

async function leaveRoom() {
  if (roomCode) api(`/api/rooms/${roomCode}/leave`, { id: playerId }).catch(() => {});
  roomCode = null; state = null; selectedPiece = null;
  previousBoard = Array(9).fill(null);
  previousOwnBoard = [];
  delete document.body.dataset.gameTheme;
  els.game.classList.remove('active');
  els.lobby.classList.add('active');
  history.replaceState(null, '', location.pathname);
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2400);
}

function setBusy(button, busy) {
  button.disabled = busy;
  button.style.opacity = busy ? '.6' : '';
}

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
}

els.create.addEventListener('click', createRoom);
els.ai.addEventListener('click', playAi);
document.querySelectorAll('[data-game]').forEach(button => {
  button.addEventListener('click', () => {
    selectedGameType = button.dataset.game;
    document.querySelectorAll('[data-game]').forEach(option => {
      const selected = option === button;
      option.classList.toggle('active', selected);
      option.setAttribute('aria-pressed', String(selected));
    });
  });
});
document.querySelectorAll('[data-difficulty]').forEach(button => {
  button.addEventListener('click', () => {
    aiDifficulty = button.dataset.difficulty;
    document.querySelectorAll('[data-difficulty]').forEach(option => {
      const selected = option === button;
      option.classList.toggle('active', selected);
      option.setAttribute('aria-pressed', String(selected));
    });
  });
});
els.join.addEventListener('click', joinRoom);
els.leave.addEventListener('click', leaveRoom);
els.rematch.addEventListener('click', rematch);
els.copy.addEventListener('click', async () => {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(roomCode);
    } else {
      const input = document.createElement('textarea');
      input.value = roomCode;
      input.style.position = 'fixed';
      input.style.opacity = '0';
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      input.remove();
    }
    els.copy.textContent = 'Copied!';
    els.copy.classList.add('copied');
    showToast(`Room code ${roomCode} copied`);
    setTimeout(() => {
      els.copy.textContent = 'Copy code';
      els.copy.classList.remove('copied');
    }, 1800);
  } catch {
    showToast(`Copy this code: ${roomCode}`);
  }
});
els.code.addEventListener('input', () => els.code.value = els.code.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
els.code.addEventListener('keydown', event => { if (event.key === 'Enter') joinRoom(); });
els.name.addEventListener('keydown', event => { if (event.key === 'Enter') createRoom(); });

const invitedCode = location.hash.slice(1).toUpperCase();
if (/^[A-Z0-9]{5}$/.test(invitedCode)) {
  els.code.value = invitedCode;
  setTimeout(() => els.name.focus(), 100);
}
