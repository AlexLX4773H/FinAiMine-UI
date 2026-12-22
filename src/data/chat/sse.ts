/**
 * Minimal Server-Sent Events parser over a `ReadableStream<Uint8Array>`.
 * Handles chunk splits (including split UTF-8 and split CRLF), multi-line `data:` fields,
 * `:` comment / keep-alive lines, and drops any incomplete event when the stream closes.
 */
export async function* parseSse(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncIterable<{ event: string; data: string }> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let eventName = '';
  let dataLines: string[] = [];
  let seenFirstChar = false;
  let lastWasCr = false;
  let finished = false;

  const onAbort = () => {
    void reader.cancel().catch(() => undefined);
  };
  if (signal) {
    if (signal.aborted) {
      onAbort();
      reader.releaseLock();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
  }

  function processLine(line: string): { event: string; data: string } | null {
    if (line === '') {
      if (dataLines.length === 0) {
        eventName = '';
        return null;
      }
      const dispatched = { event: eventName || 'message', data: dataLines.join('\n') };
      eventName = '';
      dataLines = [];
      return dispatched;
    }
    if (line.startsWith(':')) return null;

    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);

    if (field === 'event') {
      eventName = value;
    } else if (field === 'data') {
      dataLines.push(value);
    }
    return null;
  }

  try {
    while (!signal?.aborted) {
      const { value, done } = await reader.read();
      if (done || signal?.aborted) break;

      let chunk = decoder.decode(value, { stream: true });
      if (!seenFirstChar && chunk.length > 0) {
        seenFirstChar = true;
        if (chunk.startsWith('\uFEFF')) chunk = chunk.slice(1);
      }
      if (chunk.length === 0) continue;

      if (lastWasCr) {
        lastWasCr = false;
        if (chunk.startsWith('\n')) chunk = chunk.slice(1);
      }
      if (chunk.length === 0) continue;

      if (chunk.endsWith('\r')) lastWasCr = true;
      buffer += chunk.replace(/\r\n?/g, '\n');

      let nl = buffer.indexOf('\n');
      while (nl !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        const emitted = processLine(line);
        if (emitted) {
          yield emitted;
          if (signal?.aborted) return;
        }
        nl = buffer.indexOf('\n');
      }
    }
    decoder.decode();
    finished = true;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    if (!finished) {
      await reader.cancel().catch(() => undefined);
    }
    reader.releaseLock();
  }
}
