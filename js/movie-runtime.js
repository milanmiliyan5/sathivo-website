// Match the available booking lengths. The calculator never extends a booking.
const durations = [30, 60, 90, 120, 180];

export function cinemaTiming(film, extra) {
  if (![film, extra].every(Number.isInteger) || film < 1 || film > 1440 || extra < 0 || extra > 1440) {
    return 'Use whole minutes. Enter 1–1,440 for the film and 0–1,440 for extra time.';
  }
  const total = film + extra;
  const slot = durations.find(minutes => minutes >= total);
  if (!slot) return total + ' minutes total. This exceeds the longest booking (3 hours). Choose a shorter film or another activity.';
  const left = slot - total;
  const label = slot % 60 ? slot + '-minute' : (slot / 60) + '-hour';
  const buffer = left ? left + (left === 1 ? ' minute' : ' minutes') + ' to spare' : 'no time to spare';
  return total + (total === 1 ? ' minute' : ' minutes') + ' total. The ' + label + ' booking leaves ' + buffer + '.';
}

if (typeof document !== 'undefined') {
  const card = document.getElementById('runtime-check');
  const film = document.getElementById('film-minutes');
  const extra = document.getElementById('extra-minutes');
  const result = document.getElementById('film-result');
  function update() {
    result.textContent = cinemaTiming(film.valueAsNumber, extra.valueAsNumber);
  }
  card.addEventListener('input', update);
  update();
  card.hidden = false;
}
