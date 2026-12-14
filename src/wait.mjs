// Polling: ruft check() wiederholt auf, bis ein Wert ungleich null kommt
// oder die Zeit abgelaufen ist (dann null). sleep und now kommen von aussen,
// damit Tests ohne echte Wartezeit laufen.
export async function waitFor(check, { intervalMs, timeoutMs, sleep, now }) {
  const start = now();
  for (;;) {
    const value = await check();
    if (value != null) return value;
    if (now() - start >= timeoutMs) return null;
    await sleep(intervalMs);
  }
}
