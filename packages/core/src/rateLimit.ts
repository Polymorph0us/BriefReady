const RATE_LIMIT_WINDOW_SEC = 60;
const RATE_LIMIT_MAX_REQUESTS = 20;
const DEFAULT_DAILY_TOKEN_BUDGET = 250_000;

const ipBuckets = new Map<string, number[]>();
const dailyTokenUsage = new Map<string, number>();

function getDailyBudgetLimit(): number {
  const parsed = Number(process.env.DAILY_TOKEN_BUDGET);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : DEFAULT_DAILY_TOKEN_BUDGET;
}

function getTodayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

async function runRedisPipeline(commands: Array<Array<string | number>>): Promise<unknown[] | null> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;

  try {
    const res = await fetch(`${url.replace(/\/+$/, '')}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(commands),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Array<{ result?: unknown }>;
    return data.map((entry) => entry.result);
  } catch {
    return null;
  }
}

export async function checkRateLimit(ip: string, now = Date.now()): Promise<{ limited: boolean }> {
  const minuteBucket = Math.floor(now / (RATE_LIMIT_WINDOW_SEC * 1000));
  const redisKey = `briefready:rl:${ip}:${minuteBucket}`;
  const redisResults = await runRedisPipeline([
    ['INCR', redisKey],
    ['EXPIRE', redisKey, RATE_LIMIT_WINDOW_SEC],
  ]);

  if (redisResults && typeof redisResults[0] === 'number') {
    return { limited: redisResults[0] > RATE_LIMIT_MAX_REQUESTS };
  }

  const windowStart = now - RATE_LIMIT_WINDOW_SEC * 1000;
  if (ipBuckets.size > 100) {
    for (const [key, entries] of ipBuckets.entries()) {
      const fresh = entries.filter((ts) => ts > windowStart);
      if (fresh.length === 0) ipBuckets.delete(key);
      else ipBuckets.set(key, fresh);
    }
  }
  const timestamps = (ipBuckets.get(ip) ?? []).filter((ts) => ts > windowStart);
  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    ipBuckets.set(ip, timestamps);
    return { limited: true };
  }
  timestamps.push(now);
  ipBuckets.set(ip, timestamps);
  return { limited: false };
}

export function estimateRequestTokens(rawText: string): number {
  // Conservative estimate: ~1 token per 4 chars + ~1200 prompt/completion overhead
  return Math.ceil(rawText.length / 4) + 1200;
}

export async function consumeDailyTokenBudget(
  estimatedTokens: number
): Promise<{ allowed: boolean; used: number; limit: number }> {
  const limit = getDailyBudgetLimit();
  const dayKey = getTodayKey();
  const redisKey = `briefready:budget:${dayKey}`;

  const redisResults = await runRedisPipeline([
    ['INCRBY', redisKey, estimatedTokens],
    ['EXPIRE', redisKey, 86_400],
  ]);

  if (redisResults && typeof redisResults[0] === 'number') {
    return {
      allowed: redisResults[0] <= limit,
      used: redisResults[0],
      limit,
    };
  }

  const current = dailyTokenUsage.get(dayKey) ?? 0;
  const next = current + estimatedTokens;
  dailyTokenUsage.set(dayKey, next);
  return {
    allowed: next <= limit,
    used: next,
    limit,
  };
}
