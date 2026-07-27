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
let aiDifficulty = 'medium';
let toastTimer;

const els = {
  lobby: $('#lobby'), game: $('#game'), name: $('#player-name'), code: $('#room-code'),
  create: $('#create-btn'), ai: $('#ai-btn'), join: $('#join-btn'), leave: $('#leave-btn'), copy: $('#copy-btn'),
  displayCode: $('#display-code'), board: $('#board'), round: $('#round-number'),
  heading: $('#status-heading'), detail: $('#status-detail'), rematch: $('#rematch-btn'), toast: $('#toast')
};

els.name.value = myName;

for (let i = 0; i < 9; i++) {
  const cell = document.createElement('button');
  cell.className = 'cell';
  cell.dataset.index = i;
  cell.setAttribute('role', 'gridcell');
  cell.setAttribute('aria-label', `Square ${i + 1}`);
  cell.addEventListener('click', () => move(i));
  els.board.appendChild(cell);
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
    state = await api('/api/rooms', { id: playerId, name });
    enterRoom(state.code);
  } catch (error) { showToast(error.message); }
  finally { setBusy(els.create, false); }
}

async function playAi() {
  const name = getName();
  if (!name) return;
  setBusy(els.ai, true);
  try {
    const created = await api('/api/rooms', { id: playerId, name });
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
  previousBoard = Array(9).fill(null);
  els.displayCode.textContent = code;
  els.lobby.classList.remove('active');
  els.game.classList.add('active');
  history.replaceState(null, '', `#${code}`);
  render();
}

async function move(index) {
  if (!state || state.board[index]) return;
  try { await api(`/api/rooms/${roomCode}/move`, { id: playerId, index }); }
  catch (error) { showToast(error.message); }
}

function render() {
  if (!state) return;
  const me = state.players.find(p => p.id === playerId);
  const current = state.players.find(p => p.symbol === state.turn);
  const gameOver = Boolean(state.winner || state.draw);
  els.round.textContent = state.round;

  document.querySelectorAll('.cell').forEach((cell, index) => {
    const value = state.board[index];
    cell.textContent = value === 'X' ? '×' : value === 'O' ? '○' : '';
    cell.className = `cell ${value ? value.toLowerCase() : ''}`;
    if (value && !previousBoard[index]) cell.classList.add('pop');
    if (value && state.oldestMarks?.[value] === index) cell.classList.add('oldest');
    if (state.winningLine.includes(index)) cell.classList.add('win');
    cell.disabled = !me || state.players.length < 2 || gameOver || me.symbol !== state.turn || Boolean(value);
  });
  previousBoard = [...state.board];

  ['X', 'O'].forEach(symbol => {
    const player = state.players.find(p => p.symbol === symbol);
    const card = $(`#player-${symbol.toLowerCase()}`);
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
  roomCode = null; state = null;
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
