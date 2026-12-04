// Controllable clock so tests can advance time without sleeping.
export function createClock(initial = Date.now()) {
  let currentMs = initial instanceof Date ? initial.getTime() : new Date(initial).getTime();

  const now = () => new Date(currentMs);
  now.advance = (ms) => {
    currentMs += ms;
    return new Date(currentMs);
  };
  now.set = (next) => {
    currentMs = next instanceof Date ? next.getTime() : new Date(next).getTime();
    return new Date(currentMs);
  };
  return now;
}

export const systemClock = () => new Date();
