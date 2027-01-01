#!/usr/bin/env node
/**
 * Build static/data/hwar_index.json (precomputed hWAR, 2015-present).
 *
 * Uses the same hWAR algorithm as src/lib/warCalculator.js. For each season it
 * pulls MLB Stats API season hitting/pitching/fielding splits (the same source
 * the player page uses) and combines them with the per-season savant JSON
 * (baserunning/fielding/batting run values) that the daily workflow already
 * built. The result is a small B-Ref-shaped index the client can read instead
 * of recomputing hWAR.
 *
 * Output rows: { id, cw, cwr, seasons: [[year, war, rank], ...] }
 *   war  = season hWAR (batting + pitching), rounded to 2 decimals
 *   rank = rank within the season by hWAR desc (1 = best)
 *   cw   = career hWAR total (sum of seasons), rounded to 1 decimal
 *   cwr  = career hWAR rank by cw desc
 *
 * Usage: node .github/scripts/build_hwar_index.mjs [START_YEAR] [END_YEAR]
 * Defaults: 2015 .. current calendar year.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	computePitcherHwar,
	computeHitterHwar,
	computeWobaBattingRuns,
	computeGamesByPosition,
	deriveFieldingPosition,
	inningsToDecimal
} from '../../src/lib/warCalculator.js';
import { getLeagueContext } from '../../src/lib/leagueContext.js';

const API = 'https://statsapi.mlb.com/api/v1/stats';
const DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../static/data');
const START = Number(process.argv[2] || 2015);
const END = Number(process.argv[3] || new Date().getFullYear());

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url, tries = 4) {
	let last;
	for (let i = 0; i < tries; i++) {
		try {
			const res = await fetch(url, { headers: { 'User-Agent': 'headwar-hwar-build/1.0' } });
			if (!res.ok) throw new Error(`${res.status} ${url}`);
			return await res.json();
		} catch (e) {
			last = e;
			await sleep(1000 * (i + 1));
		}
	}
	throw last;
}

async function fetchAllSplits(group, season) {
	const rows = [];
	let offset = 0;
	const limit = 1000;
	for (;;) {
		const url = `${API}?stats=season&group=${group}&season=${season}&gameType=R&playerPool=ALL&sportIds=1&limit=${limit}&offset=${offset}`;
		const data = await fetchJson(url);
		const splits = data?.stats?.[0]?.splits || [];
		rows.push(...splits);
		const total = data?.stats?.[0]?.totalSplits ?? rows.length;
		offset += splits.length;
		if (!splits.length || offset >= total) break;
		await sleep(150);
	}
	return rows;
}

function num(v) {
	if (v == null || v === '') return 0;
	const n = Number(v);
	return Number.isFinite(n) ? n : 0;
}

async function loadSavant(year) {
	try {
		const text = await fs.readFile(path.join(DATA_DIR, `savant_${year}.json`), 'utf8');
		return JSON.parse(text);
	} catch {
		console.warn(`  warning: no savant_${year}.json, baserunning/fielding run values unavailable`);
		return [];
	}
}

function savantMap(rows) {
	const m = new Map();
	for (const r of rows) {
		if (r?.mlb_id == null) continue;
		m.set(String(r.mlb_id), r);
	}
	return m;
}

function toFieldingSplits(fieldGamesByPos) {
	// warCalculator expects MLB-shaped splits: { position: { abbreviation }, stat: { gamesPlayed } }
	const out = [];
	for (const [abbr, games] of fieldGamesByPos.entries()) {
		out.push({ position: { abbreviation: abbr }, stat: { gamesPlayed: games } });
	}
	return out;
}

async function buildSeason(year) {
	console.log(`season ${year}`);
	const [hitSplits, pitchSplits, fieldSplits, savantRows] = await Promise.all([
		fetchAllSplits('hitting', year),
		fetchAllSplits('pitching', year),
		fetchAllSplits('fielding', year),
		loadSavant(year)
	]);

	const sav = savantMap(savantRows);
	const ctx = getLeagueContext(year);

	const fieldByPlayer = new Map();
	for (const sp of fieldSplits) {
		const id = sp?.player?.id;
		if (id == null) continue;
		const abbr = sp?.position?.abbreviation;
		if (!abbr) continue;
		const games = num(sp?.stat?.gamesPlayed);
		if (games <= 0) continue;
		const key = String(id);
		const m = fieldByPlayer.get(key) || new Map();
		m.set(abbr, (m.get(abbr) || 0) + games);
		fieldByPlayer.set(key, m);
	}

	const players = new Map();
	const ensure = (id) => {
		const k = String(id);
		if (!players.has(k)) players.set(k, { id: Number(id), bat: 0, pit: 0, hasBat: false, hasPit: false });
		return players.get(k);
	};

	for (const sp of pitchSplits) {
		const id = sp?.player?.id;
		if (id == null) continue;
		const s = sp.stat || {};
		const ipDec = inningsToDecimal(s.inningsPitched);
		if (ipDec <= 0) continue;
		const res = computePitcherHwar(
			{
				inningsPitched: s.inningsPitched,
				homeRuns: num(s.homeRuns),
				baseOnBalls: num(s.baseOnBalls),
				hitByPitch: num(s.hitByPitch),
				strikeOuts: num(s.strikeOuts),
				gamesPlayed: num(s.gamesPlayed),
				gamesStarted: num(s.gamesStarted),
				saves: num(s.saves)
			},
			ctx
		);
		if (res?.hwar != null) {
			const p = ensure(id);
			p.pit += res.hwar;
			p.hasPit = true;
		}
	}

	for (const sp of hitSplits) {
		const id = sp?.player?.id;
		if (id == null) continue;
		const s = sp.stat || {};
		const pa = num(s.plateAppearances);
		const games = num(s.gamesPlayed);
		if (pa <= 0) continue;

		const fieldMap = fieldByPlayer.get(String(id)) || new Map();
		const fieldingSplits = toFieldingSplits(fieldMap);
		const pos = deriveFieldingPosition(sp?.position?.abbreviation || null, fieldingSplits, {
			season: year,
			isCareerMode: false,
			gamesPlayed: games
		});
		// Skip pure-pitcher batting lines (no positional batting WAR contribution).
		if (pos === 'P') continue;

		const gamesByPosition = {};
		for (const [abbr, g] of fieldMap.entries()) gamesByPosition[abbr] = g;

		const sv = sav.get(String(id));
		const battingRuns =
			computeWobaBattingRuns(
				{
					atBats: num(s.atBats),
					baseOnBalls: num(s.baseOnBalls),
					intentionalWalks: num(s.intentionalWalks),
					hitByPitch: num(s.hitByPitch),
					sacFlies: num(s.sacFlies),
					hits: num(s.hits),
					doubles: num(s.doubles),
					triples: num(s.triples),
					homeRuns: num(s.homeRuns),
					plateAppearances: pa
				},
				ctx
			) ?? (sv?.savant_bat_run_val != null ? Number(sv.savant_bat_run_val) : null);

		const baserunningRuns = sv?.savant_base_run_val != null ? Number(sv.savant_base_run_val) : 0;
		const fieldingRuns = sv?.f_total_runs != null ? Number(sv.f_total_runs) : 0;

		// If we have no batting run signal at all, skip (can't compute meaningful hWAR).
		if (battingRuns == null && baserunningRuns === 0 && fieldingRuns === 0) continue;

		const h = computeHitterHwar(
			{
				battingRuns: battingRuns ?? 0,
				baserunningRuns,
				fieldingRuns,
				plateAppearances: pa,
				gamesPlayed: games,
				position: pos,
				gamesByPosition
			},
			ctx
		);
		if (h != null) {
			const p = ensure(id);
			p.bat += h;
			p.hasBat = true;
		}
	}

	const out = [];
	for (const p of players.values()) {
		const war = (p.hasBat ? p.bat : 0) + (p.hasPit ? p.pit : 0);
		if (!p.hasBat && !p.hasPit) continue;
		out.push({ id: p.id, war: Number(war.toFixed(2)) });
	}
	out.sort((a, b) => b.war - a.war);
	out.forEach((r, i) => {
		r.rank = i + 1;
	});
	console.log(`  players: ${out.length}`);
	return out;
}

async function loadExistingIndex(outPath) {
	try {
		return JSON.parse(await fs.readFile(outPath, 'utf8'));
	} catch {
		return [];
	}
}

async function main() {
	if (!Number.isFinite(START) || !Number.isFinite(END) || START > END) {
		throw new Error(`Invalid year range: ${START}-${END}`);
	}

	const outPath = path.join(DATA_DIR, 'hwar_index.json');
	const merge = process.argv.includes('--merge');
	const existing = merge ? await loadExistingIndex(outPath) : [];

	const seasons = {};
	for (let y = START; y <= END; y++) {
		seasons[y] = await buildSeason(y);
		// small pause to be polite to MLB API
		await sleep(250);
	}

	const byPlayer = new Map();

	// Seed with existing index when merging, then replace the rebuilt years.
	if (merge) {
		for (const p of existing) {
			const kept = (p.seasons || []).filter((s) => {
				const yr = Number(s[0]);
				return yr < START || yr > END;
			});
			if (kept.length) byPlayer.set(String(p.id), { id: Number(p.id), seasons: kept });
		}
	}

	for (const [year, rows] of Object.entries(seasons)) {
		for (const r of rows) {
			const k = String(r.id);
			if (!byPlayer.has(k)) byPlayer.set(k, { id: Number(r.id), seasons: [] });
			byPlayer.get(k).seasons.push([Number(year), r.war, r.rank]);
		}
	}

	const index = [];
	for (const p of byPlayer.values()) {
		p.seasons.sort((a, b) => a[0] - b[0]);
		const cw = Number(p.seasons.reduce((s, x) => s + Number(x[1] || 0), 0).toFixed(1));
		index.push({ id: p.id, cw, seasons: p.seasons.map((s) => [Number(s[0]), Number(s[1]), Number(s[2])]) });
	}
	index.sort((a, b) => b.cw - a.cw || a.id - b.id);
	index.forEach((p, i) => {
		p.cwr = i + 1;
	});

	const tmpPath = outPath + '.tmp';
	await fs.writeFile(tmpPath, JSON.stringify(index));
	await fs.rename(tmpPath, outPath);
	console.log(`wrote ${index.length} players to ${outPath}${merge ? ' (merge mode)' : ''}`);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
