function isRetryable(error) {
  const status = Number(error?.status ?? error?.statusCode ?? error?.response?.status);
  if (Number.isInteger(status) && status >= 400 && status < 500 && status !== 408 && status !== 429) return false;
  return !Number.isInteger(status) || status === 408 || status === 429 || status >= 500;
}
export async function withRetry(operation, { attempts = 3, delayMs = 1000, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), shouldRetry = isRetryable } = {}) {
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 5) throw new Error('attempts must be a positive integer between 1 and 5');
  if (!Number.isFinite(delayMs) || delayMs < 0 || delayMs > 30000) throw new Error('delayMs must be between 0 and 30000');
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try { return await operation(attempt); }
    catch (error) {
      lastError = error;
      if (attempt >= attempts || !shouldRetry(error)) throw new Error(`Operation failed after ${attempt} attempt(s): ${error?.message ?? error}`, { cause: error });
      await sleep(Math.min(30000, delayMs * 2 ** (attempt - 1)));
    }
  }
  throw new Error(`Operation failed after ${attempts} attempts: ${lastError?.message ?? lastError}`, { cause: lastError });
}
