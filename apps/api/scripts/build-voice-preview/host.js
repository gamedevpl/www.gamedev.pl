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
const confirmBar = document.querySelector('#confirm-edit');
const materialNames = {
  stone: 'kamień',
  planks: 'deski',
  log: 'drewno',
  leaves: 'liście',
  glass: 'szkło',
  brick: 'cegła',
  red: 'czerwony',
  yellow: 'żółty',
  blue: 'niebieski',
  pink: 'różowy',
  white: 'biały',
};

function confirmRemoval(current, action, target) {
  const name = blueprint.objects.find((o) => String(o.id) === target)?.name ?? materialNames[target];
  status.textContent =
    action === 'clearBoard'
      ? 'Wyrównać teren i usunąć budowle, przedmioty i projekt z tej mapy? Postacie i pojazdy zostaną.'
      : 'Usunąć z tej mapy: ' + name + '?';
  const editing = action === 'editStructure';
  if (editing) status.textContent = 'Zastosować przebudowę obiektu „' + name + '” zgodnie z poleceniem?';
  document.querySelector('#accept-edit').textContent = editing ? 'Zastosuj przebudowę' : 'Potwierdź usunięcie';
  confirmBar.hidden = false;
  return new Promise((resolve) => {
    const finish = (answer) => {
      confirmBar.hidden = true;
      document.querySelector('#accept-edit').onclick = null;
      document.querySelector('#cancel-edit').onclick = null;
      current.abort.signal.removeEventListener('abort', abort);
      resolve(answer);
    };
    const abort = () => finish(false);
    current.abort.signal.addEventListener('abort', abort, { once: true });
    document.querySelector('#accept-edit').onclick = () => finish(true);
    document.querySelector('#cancel-edit').onclick = abort;
  });
}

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
  acknowledgement?.resolve(false);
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
    const ack = acknowledgement;
    const oneBlock = ack.action === 'buildNextBlock' && next.left === ack.left - 1;
    const processed = ack.action !== 'buildNextBlock' && next.attempts === ack.attempts + 1;
    const applied = processed && next.completed === ack.completed + 1;
    const result = {
      editStructure: 'Przebudowa gotowa.',
      growStructure:
        next.growth &&
        'Powiększono budowlę z ' +
          next.growth.before.join(' × ') +
          ' do ' +
          next.growth.after.join(' × ') +
          ' klocków.',
      clearBoard: 'Plansza wyczyszczona. Możesz budować od nowa.',
      removeBlocks: 'Usunięto wskazane klocki.',
      paintBlocks: 'Zmieniono materiał wskazanych klocków.',
      setWorld: 'Zmieniono ustawienia świata.',
      buildStructure: 'Budowa gotowa! Liczba klocków: ' + (next.placed - ack.placed),
    };
    status.textContent = oneBlock
      ? 'Tata dołożył jeden klocek.'
      : applied
        ? result[ack.action]
        : !processed
          ? 'Projekt się zmienił.'
          : ack.action === 'editStructure'
            ? 'Przebudowa nie mieści się na wolnym terenie. Budowla pozostała na miejscu.'
            : ack.action === 'growStructure'
              ? 'Za mało miejsca na powiększenie tej budowli. Została w poprzednim rozmiarze.'
              : ack.action === 'buildStructure'
                ? 'Projekt nie zmieścił się w tym miejscu.'
                : 'Nie udało się zastosować zmiany na tej mapie.';
    clearTimeout(ack.timer);
    acknowledgement = undefined;
    if (turn) turn.revision = next.revision;
    ack.resolve(applied || oneBlock);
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
      body: JSON.stringify({ text: words, objects: blueprint.objects }),
      signal: current.abort.signal,
    });
    if (!response.ok) throw Error();
    const decision = await response.json();
    const steps = decision.action === 'sequence' ? decision.steps : [decision];
    let completed = 0;
    for (const step of steps) {
      if (!(await applyStep(current, step))) {
        if (completed && turn === current)
          status.textContent += ' Wykonane kroki: ' + completed + ' z ' + steps.length + '.';
        return;
      }
      completed++;
    }
    if (completed > 1) status.textContent = 'Wykonano wszystkie kroki: ' + completed + '.';
  } catch {
    if (turn === current) status.textContent = 'Nie udało się sprawdzić polecenia. Spróbuj ponownie.';
  } finally {
    if (turn === current) turn = undefined;
    controls();
  }
}
async function applyStep(current, { action, blocks, name, value, target }) {
  if (turn !== current || current.revision !== blueprint?.revision) return false;
  const edit = ['clearBoard', 'paintBlocks', 'removeBlocks', 'setWorld', 'growStructure', 'editStructure'].includes(
    action,
  );
  if (action === 'growStructure' && (!blueprint.canGrow || !blueprint.objects.some((o) => String(o.id) === target))) {
    status.textContent = 'Tej budowli nie można powiększyć w bieżącym podglądzie.';
    return false;
  }
  if (edit && !blueprint.editor) {
    status.textContent = 'Ta wersja gry obsługuje tylko budowanie.';
    return false;
  }
  if (!edit && action !== 'buildNextBlock' && action !== 'buildStructure') {
    status.textContent =
      'Możesz zbudować obiekt, przemalować lub usunąć klocki, wyczyścić teren albo zmienić pogodę i porę dnia.';
    return false;
  }
  if (action === 'buildStructure' && !blueprint.canBuildStructure) {
    status.textContent = 'Ta wersja gry obsługuje tylko dokładanie klocka.';
    return false;
  }
  if (action === 'buildNextBlock' && !blueprint.canAdd) {
    status.textContent = 'Ten projekt jest już gotowy.';
    return false;
  }
  if (
    (action === 'removeBlocks' || action === 'paintBlocks') &&
    !Object.hasOwn(materialNames, target) &&
    !blueprint.objects.some((o) => String(o.id) === target)
  ) {
    status.textContent = 'Tej budowli nie ma już na mapie.';
    return false;
  }
  let confirmed = false;
  if (action === 'clearBoard' || action === 'removeBlocks' || action === 'editStructure') {
    confirmed = await confirmRemoval(current, action, target);
    if (turn !== current || current.revision !== blueprint?.revision) return false;
    if (!confirmed) {
      status.textContent = action === 'editStructure' ? 'Anulowano przebudowę.' : 'Anulowano usuwanie.';
      return false;
    }
  }
  return new Promise((resolve) => {
    acknowledgement = {
      action,
      attempts: blueprint.attempts,
      completed: blueprint.completed,
      placed: blueprint.placed,
      left: blueprint.left,
      resolve,
      timer: setTimeout(() => {
        acknowledgement = undefined;
        status.textContent = 'Gra nie potwierdziła wykonania polecenia.';
        resolve(false);
      }, 2500),
    };
    frame.contentWindow.postMessage(
      { type: action, blocks, name, target, value, confirmed, revision: current.revision },
      '*',
    );
  });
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
