import { RiotRateLimiter } from './rateLimiter';
import { MetaStorage, StoredPlayerEntry } from './storage';
import { RiotMatchDto, ServerRegion } from './types';

interface RegionRouting {
  platformHost: string;
  regionalHost: string;
  label: string;
}

export const REGION_ROUTING: Record<ServerRegion, RegionRouting> = {
  vn2: {
    platformHost: 'https://vn2.api.riotgames.com',
    regionalHost: 'https://sea.api.riotgames.com',
    label: 'Việt Nam (VN2)',
  },
  kr: {
    platformHost: 'https://kr.api.riotgames.com',
    regionalHost: 'https://asia.api.riotgames.com',
    label: 'Hàn Quốc (KR)',
  },
  na1: {
    platformHost: 'https://na1.api.riotgames.com',
    regionalHost: 'https://americas.api.riotgames.com',
    label: 'Bắc Mỹ (NA1)',
  },
  euw1: {
    platformHost: 'https://euw1.api.riotgames.com',
    regionalHost: 'https://europe.api.riotgames.com',
    label: 'Tây Âu (EUW1)',
  },
};

interface LeagueListResponse {
  tier?: string;
  entries?: Array<{
    puuid?: string;
    summonerId?: string;
    leaguePoints?: number;
  }>;
}

interface SummonerDto {
  puuid: string;
}

export interface HarvestCallbacks {
  onStatus?: (msg: string, fetchedCount: number, targetCount: number) => void;
  onBatchSaved?: (savedSoFar: number) => Promise<void> | void;
}

export class RiotHarvester {
  private limiter: RiotRateLimiter;
  private storage: MetaStorage;

  constructor(storage: MetaStorage, limiter = new RiotRateLimiter()) {
    this.storage = storage;
    this.limiter = limiter;
  }

  public async harvestRegion(
    region: ServerRegion,
    apiKey: string,
    targetNewMatches = 45,
    callbacks?: HarvestCallbacks
  ): Promise<number> {
    const routing = REGION_ROUTING[region];
    if (!routing) throw new Error(`Không hỗ trợ máy chủ: ${region}`);

    callbacks?.onStatus?.(
      `Đang tải danh sách Thách Đấu / Đại Cao Thủ ${routing.label}...`,
      0,
      targetNewMatches
    );

    const players = await this.getHighEloPlayers(region, apiKey);
    if (players.length === 0) {
      return 0;
    }

    // Shuffle slightly among top players so repeated 30-min syncs sample fresh lobbies across the ladder
    const topSlice = players.slice(0, 120);
    for (let i = topSlice.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [topSlice[i], topSlice[j]] = [topSlice[j], topSlice[i]];
    }

    let newlySaved = 0;
    let sinceLastBatchCallback = 0;

    for (const player of topSlice) {
      if (newlySaved >= targetNewMatches) break;

      const idsUrl = `${routing.regionalHost}/tft/match/v1/matches/by-puuid/${encodeURIComponent(
        player.puuid
      )}/ids?start=0&count=15`;

      let matchIds: string[] = [];
      try {
        matchIds = await this.limiter.fetchJson<string[]>(idsUrl, apiKey);
      } catch (err: any) {
        // Propagate auth errors immediately; skip single-player transient errors
        if (String(err?.message || '').includes('Riot API Key')) throw err;
        continue;
      }

      const missingIds = this.storage.filterMissingMatchIds(matchIds);
      for (const matchId of missingIds) {
        if (newlySaved >= targetNewMatches) break;

        const matchUrl = `${routing.regionalHost}/tft/match/v1/matches/${encodeURIComponent(
          matchId
        )}`;
        try {
          const matchDto = await this.limiter.fetchJson<RiotMatchDto>(matchUrl, apiKey);
          // Only store standard TFT Ranked (1100) or Normal (1090) with 8 players
          if (
            matchDto?.info?.participants?.length >= 8 &&
            (matchDto.info.queue_id === 1100 || matchDto.info.queue_id === 1090)
          ) {
            this.storage.saveMatch(region, matchDto);
            newlySaved++;
            sinceLastBatchCallback++;

            callbacks?.onStatus?.(
              `[${routing.label}] Đã tải ${newlySaved}/${targetNewMatches} trận mới (${matchId})...`,
              newlySaved,
              targetNewMatches
            );

            if (sinceLastBatchCallback >= 20) {
              sinceLastBatchCallback = 0;
              await callbacks?.onBatchSaved?.(newlySaved);
            }
          }
        } catch (err: any) {
          if (String(err?.message || '').includes('Riot API Key')) throw err;
        }
      }
    }

    return newlySaved;
  }

  private async getHighEloPlayers(
    region: ServerRegion,
    apiKey: string
  ): Promise<StoredPlayerEntry[]> {
    const cached = this.storage.getCachedPlayers(region);
    if (cached.length >= 25) {
      return cached;
    }

    const routing = REGION_ROUTING[region];
    const tiers = ['challenger', 'grandmaster', 'master'] as const;
    const collected: StoredPlayerEntry[] = [];
    const now = Date.now();

    for (const tier of tiers) {
      const url = `${routing.platformHost}/tft/league/v1/${tier}`;
      const league = await this.limiter.fetchJson<LeagueListResponse>(url, apiKey);
      const entries = Array.isArray(league?.entries) ? league.entries : [];
      entries.sort((a, b) => Number(b.leaguePoints || 0) - Number(a.leaguePoints || 0));

      for (const entry of entries.slice(0, 80)) {
        let puuid = entry.puuid;
        if (!puuid && entry.summonerId) {
          // Fallback for older league schemas that only return summonerId
          const sumUrl = `${routing.platformHost}/tft/summoner/v1/summoners/${encodeURIComponent(
            entry.summonerId
          )}`;
          const sum = await this.limiter.fetchJson<SummonerDto>(sumUrl, apiKey);
          puuid = sum?.puuid;
        }
        if (puuid) {
          collected.push({
            puuid,
            region,
            tier: tier.toUpperCase(),
            lp: Number(entry.leaguePoints || 0),
            updatedAt: now,
          });
        }
        if (collected.length >= 100) break;
      }

      if (collected.length >= 50) break;
    }

    // Early-set ladder reset fallback: if Challenger+GM+Master has < 40 players, include Diamond I & Emerald I
    if (collected.length < 40) {
      const seen = new Set(collected.map((p) => p.puuid));
      for (const fallbackEp of ['entries/DIAMOND/I?page=1', 'entries/EMERALD/I?page=1']) {
        if (collected.length >= 80) break;
        try {
          const url = `${routing.platformHost}/tft/league/v1/${fallbackEp}`;
          const rows = await this.limiter.fetchJson<
            Array<{ puuid?: string; summonerId?: string; leaguePoints?: number; tier?: string }>
          >(url, apiKey);
          const sorted = (Array.isArray(rows) ? rows : []).sort(
            (a, b) => Number(b.leaguePoints || 0) - Number(a.leaguePoints || 0)
          );
          for (const entry of sorted.slice(0, 60)) {
            if (entry.puuid && !seen.has(entry.puuid)) {
              seen.add(entry.puuid);
              collected.push({
                puuid: entry.puuid,
                region,
                tier: String(entry.tier || 'DIAMOND').toUpperCase(),
                lp: Number(entry.leaguePoints || 0),
                updatedAt: now,
              });
            }
            if (collected.length >= 80) break;
          }
        } catch {
          // Non-fatal fallback
        }
      }
    }

    if (collected.length > 0) {
      this.storage.upsertPlayers(collected);
    }
    return collected;
  }
}
