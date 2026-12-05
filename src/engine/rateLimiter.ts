function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class RiotRateLimiter {
  private shortWindowTimestamps: number[] = [];
  private longWindowTimestamps: number[] = [];

  // Safe buffers under Riot Personal/Dev API Key limits (20 req/1s & 100 req/120s)
  private readonly maxShort: number;
  private readonly shortWindowMs = 1050;
  private readonly maxLong: number;
  private readonly longWindowMs = 121_000;

  private queue: Promise<void> = Promise.resolve();

  constructor(maxShort = 18, maxLong = 92) {
    this.maxShort = maxShort;
    this.maxLong = maxLong;
  }

  private async acquireSlot(): Promise<void> {
    while (true) {
      const now = Date.now();
      this.shortWindowTimestamps = this.shortWindowTimestamps.filter(
        (t) => now - t < this.shortWindowMs
      );
      this.longWindowTimestamps = this.longWindowTimestamps.filter(
        (t) => now - t < this.longWindowMs
      );

      if (this.shortWindowTimestamps.length >= this.maxShort) {
        const oldest = this.shortWindowTimestamps[0];
        const waitMs = Math.max(50, this.shortWindowMs - (now - oldest) + 25);
        await sleep(waitMs);
        continue;
      }

      if (this.longWindowTimestamps.length >= this.maxLong) {
        const oldest = this.longWindowTimestamps[0];
        const waitMs = Math.max(200, this.longWindowMs - (now - oldest) + 100);
        await sleep(waitMs);
        continue;
      }

      this.shortWindowTimestamps.push(now);
      this.longWindowTimestamps.push(now);
      return;
    }
  }

  public async fetchJson<T>(
    url: string,
    apiKey: string,
    maxRetries = 3
  ): Promise<T> {
    // Serialize slot acquisition to avoid bursts across concurrent calls
    let release!: () => void;
    const prev = this.queue;
    this.queue = new Promise<void>((r) => {
      release = r;
    });
    await prev;
    try {
      await this.acquireSlot();
    } finally {
      release();
    }

    let attempt = 0;
    while (true) {
      attempt++;
      const res = await fetch(url, {
        headers: {
          'X-Riot-Token': apiKey.trim(),
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(20_000),
      });

      if (res.status === 429) {
        if (attempt > maxRetries + 1) {
          throw new Error('Chạm giới hạn tốc độ Riot API (HTTP 429) quá nhiều lần.');
        }
        const retryAfterSec = Number(res.headers.get('Retry-After') || '5');
        const waitMs = Math.max(1000, retryAfterSec * 1000 + 350);
        await sleep(waitMs);
        await this.acquireSlot();
        continue;
      }

      if (res.status === 401 || res.status === 403) {
        throw new Error(
          `Riot API Key không hợp lệ hoặc đã hết hạn 24h (HTTP ${res.status}). Hãy kiểm tra lại Key trong Cài đặt.`
        );
      }

      if (res.status >= 500 && attempt <= maxRetries) {
        await sleep(800 * attempt);
        continue;
      }

      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Lỗi Riot API HTTP ${res.status}: ${body.slice(0, 180)}`);
      }

      return (await res.json()) as T;
    }
  }
}
