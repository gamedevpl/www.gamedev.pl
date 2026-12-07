const frame = document.querySelector('iframe');
const form = document.querySelector('form');
const text = form.querySelector('input');
const submit = form.querySelector('button');
const opt = document.querySelector('#opt');
const speak = document.querySelector('#speak');
const status = document.querySelector('[role=status]');
const progress = document.querySelector('#progress');
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let blueprint;
let turn;
let acknowledgement;

function controls() {
  const ready = blueprint?.available && !turn && !acknowledgement;
  submit.disabled = !ready;
  speak.disabled = !ready || !opt.checked || !Recognition;
}
function cancel() {
  if (turn) {
    const old = turn;
    turn = undefined;
    clearTimeout(old.listenTimer);
    old.abort.abort();
    old.recognition?.abort();
  }
  clearTimeout(acknowledgement?.timer);
  acknowledgement = undefined;
  controls();
}
function begin() {
  if (!blueprint?.available || turn || acknowledgement) return;
  turn = { revision: blueprint.revision, abort: new AbortController() };
  controls();
  return turn;
}
addEventListener('message', (event) => {
  const next = event.data;
  if (event.source !== frame.contentWindow || event.origin !== 'null' || next?.type !== 'blueprint') return;
  if (typeof next.revision !== 'string' || typeof next.available !== 'boolean') return;
  if (acknowledgement && next.revision !== blueprint?.revision) {
    if (acknowledgement.action === 'buildStructure' && next.attempts === acknowledgement.attempts + 1) {
      status.textContent =
        next.completed === acknowledgement.completed + 1
          ? 'Budowa gotowa! Liczba klocków: ' + (next.placed - acknowledgement.placed)
          : 'Projekt nie zmieścił się w tym miejscu.';
    } else {
      status.textContent =
        acknowledgement.action === 'buildNextBlock' && next.left === acknowledgement.left - 1
          ? 'Tata dołożył jeden klocek.'
          : 'Projekt się zmienił.';
    }
    cancel();
  } else if (turn && next.revision !== turn.revision) {
    cancel();
    status.textContent = 'Projekt się zmienił. Powtórz polecenie.';
  }
  blueprint = next;
  progress.textContent = Number.isInteger(next.left) ? 'Klocki pozostałe w projekcie: ' + next.left : '';
  controls();
});
async function interpret(current, words) {
  if (turn !== current) return;
  status.textContent = 'Przygotowuję plan…';
  try {
    const response = await fetch('/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: words }),
      signal: current.abort.signal,
    });
    if (!response.ok) throw Error();
    const { action, blocks } = await response.json();
    if (turn !== current || current.revision !== blueprint?.revision) return;
    if (action !== 'buildNextBlock' && action !== 'buildStructure') {
      status.textContent = 'Powiedz, co chcesz zbudować, albo poproś o dołożenie klocka.';
      return;
    }
    if (action === 'buildStructure' && !blueprint.canBuildStructure) {
      status.textContent = 'Ta wersja gry obsługuje tylko dokładanie klocka.';
      return;
    }
    if (action === 'buildNextBlock' && !blueprint.canAdd) {
      status.textContent = 'Ten projekt jest już gotowy.';
      return;
    }
    acknowledgement = {
      action,
      attempts: blueprint.attempts,
      completed: blueprint.completed,
      placed: blueprint.placed,
      left: blueprint.left,
      timer: setTimeout(() => {
        acknowledgement = undefined;
        status.textContent = 'Gra nie potwierdziła wykonania polecenia.';
        controls();
      }, 2500),
    };
    frame.contentWindow.postMessage({ type: action, blocks, revision: current.revision }, '*');
  } catch {
    if (turn === current) status.textContent = 'Nie udało się sprawdzić polecenia. Spróbuj ponownie.';
  } finally {
    if (turn === current) turn = undefined;
    controls();
  }
}
form.onsubmit = (event) => {
  event.preventDefault();
  const words = text.value.trim();
  if (!words) return;
  const current = begin();
  if (current) void interpret(current, words);
};
opt.onchange = () => {
  cancel();
  status.textContent = opt.checked ? 'Naciśnij „Mów”, żeby podać jedno polecenie.' : 'Mikrofon wyłączony.';
};
if (!Recognition) {
  opt.disabled = true;
  status.textContent = 'Ta przeglądarka obsługuje tutaj tylko wpisywanie poleceń.';
}
speak.onclick = () => {
  if (!opt.checked || !Recognition) return;
  const current = begin();
  if (!current) return;
  let received = false;
  try {
    const recognition = new Recognition();
    current.recognition = recognition;
    recognition.lang = 'pl-PL';
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.onresult = (event) => {
      const result = event.results[event.resultIndex];
      if (turn !== current || received || !result?.isFinal) return;
      received = true;
      clearTimeout(current.listenTimer);
      recognition.stop();
      void interpret(current, result[0].transcript);
    };
    recognition.onerror = (event) => {
      if (turn === current && !received) {
        cancel();
        status.textContent = ['not-allowed', 'audio-capture'].includes(event.error)
          ? 'Mikrofon niedostępny. Możesz wpisać polecenie.'
          : 'Rozpoznawanie mowy niedostępne. Możesz wpisać polecenie.';
      }
    };
    recognition.onend = () => {
      if (turn === current && !received) {
        cancel();
        status.textContent = 'Nie rozpoznano polecenia.';
      }
    };
    current.listenTimer = setTimeout(() => {
      if (turn !== current || received) return;
      cancel();
      status.textContent = 'Czas na polecenie minął. Naciśnij „Mów”, żeby spróbować ponownie.';
    }, 12000);
    recognition.start();
    status.textContent = 'Słucham…';
  } catch {
    cancel();
    status.textContent = 'Nie udało się włączyć mikrofonu.';
  }
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden && turn) {
    cancel();
    status.textContent = 'Anulowano polecenie.';
  }
});
controls();
const response = await fetch('/game-document');
frame.srcdoc = (await response.json()).html;
