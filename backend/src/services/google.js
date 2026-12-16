// Share only pending work. Parsing the body inside the timeout also bounds slow reads.
const pending = new Map();
export function googleJson(url, options, request = fetch) {
  const key = JSON.stringify([url, options.headers, options.body]);
  if (!pending.has(key)) {
    pending.set(key, readGoogle(url, options, request).finally(() => pending.delete(key)));
  }
  return pending.get(key);
}

async function readGoogle(url, options, request) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await request(url, { ...options, signal: AbortSignal.timeout(3000) });
      const payload = await response.json().catch(() => null);
      if (attempt || (response.status < 500 && (!response.ok || payload))) {
        if (response.ok && !payload) throw new Error('Invalid Google response');
        return { response, payload: payload || {} };
      }
    } catch (error) {
      if (attempt) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
}
