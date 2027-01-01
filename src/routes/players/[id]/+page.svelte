<script>
	import { advancedStats, loadAdvancedMetrics } from '#lib/warStore.svelte.js';
	import { getPlayerStatcastProfile, getPlayerSavantCareer, getPlayerHwarMetrics } from '#lib/advancedData.js';
	import { getRanksForSeason, decodePlayerRanks } from '#lib/mlbRanks.js';
	import { leaderboardHref } from '#lib/leaderboardLinks.js';
	import { teamModalTrigger } from '#lib/teamModalTrigger.svelte.js';
	import {
		computePitcherHwar,
		computeHitterHwar,
		computeWobaBattingRuns,
		computeGamesByPosition,
		deriveFieldingPosition,
		inningsToDecimal
	} from '#lib/warCalculator.js';
	import { getLeagueContext } from '#lib/leagueContext.js';
	import { getPlayerPictureLarge, getPlayerActionPicture } from '../../../api/getPlayerPicture';
	import { getPlayerInfo } from '../../../api/getPlayerInfo';
	import { getPlayerSeasonInjuries, getCachedSeasonInjuries } from '../../../api/getPlayerInjuries';
	import { getPlayerSeasonGames, getCachedSeasonGames } from '../../../api/getPlayerGamesPlayed';
	import { getPlayerGameLogChunk, getPlayerGameLogRange } from '../../../api/getPlayerGameLog';
	import { shapeGameLog } from '../../../formatters/gameLogFormatter';
	import { formatGamesPlayedLabel } from '../../../formatters/gamesFormatter';
	import { getTeamLogo } from '../../../api/getTeamLogo';
	import { getPlayerStory } from '../../../api/getPlayerStory';
	import { getPlayerVideos } from '../../../api/getPlayerVideos';
	import { standardBattingConfig } from '../../../formatters/standardBattingStatsConfig';
	import { battingStatConfig } from '../../../formatters/battingStatsConfig';
	import { processPlayerAwards } from '../../../formatters/playerAwardFormatter';
	import { standardPitchingConfig } from '../../../formatters/standardPitchingStatsConfig';
	import { standardFieldingStatsConfig } from '../../../formatters/fieldingStatsConfig';
	import { pitchingStatsConfig } from '../../../formatters/pitchingStatsConfig';
	import { fieldingStatcastConfig } from '../../../formatters/fieldingStatcastConfig';
	import { getSeasonProgressPercentage } from '../../../formatters/getSeasonProgressPercentage';
	import { page } from '$app/state';
	import { onMount, tick, untrack } from 'svelte';
	import { goto } from '$app/navigation';

	import {
		findStatBlock,
		calculateActiveHittingStats,
		calculateActivePitchingStats,
		calculateActiveFieldingStats,
		getAvailableFieldingPositions
	} from '../../../formatters/playerUtils';

	import WaTabGroup from '@awesome.me/webawesome/dist/components/tab-group/tab-group.js';
	import WaTabPanel from '@awesome.me/webawesome/dist/components/tab-panel/tab-panel.js';
	import WaDivider from '@awesome.me/webawesome/dist/components/divider/divider.js';
	import WaSkeleton from '@awesome.me/webawesome/dist/components/skeleton/skeleton.js';
	import WaBadge from '@awesome.me/webawesome/dist/components/badge/badge.js';
	import WaFormatDate from '@awesome.me/webawesome/dist/components/format-date/format-date.js';
	import WaIcon from '@awesome.me/webawesome/dist/components/icon/icon.js';
	import WaTooltip from '@awesome.me/webawesome/dist/components/tooltip/tooltip.js';
	import WaSelect from '@awesome.me/webawesome/dist/components/select/select.js';
	import WaSpinner from '@awesome.me/webawesome/dist/components/spinner/spinner.js';
	import WaProgressBar from '@awesome.me/webawesome/dist/components/progress-bar/progress-bar.js';
	import WaButton from '@awesome.me/webawesome/dist/components/button/button.js';
	import WaSwitch from '@awesome.me/webawesome/dist/components/switch/switch.js';

	import StatBar from '#lib/components/statBar.svelte';
	import StatPill from '#lib/components/statPill.svelte';
	import StatcastStatBar from '#lib/components/statcastStatBar.svelte';
	import StatcastStatBarSkeleton from '#lib/components/statcastStatBarSkeleton.svelte';
	import StatBox from '#lib/components/statBox.svelte';
	import StatBoxSkeleton from '#lib/components/statBoxSkeleton.svelte';
	import StatBoxStandardDual from '#lib/components/statBoxStandardDual.svelte';
	import StatBoxStandardQuad from '#lib/components/statBoxStandardQuad.svelte';
	import RecentPerformance from '#lib/components/recentPerformance.svelte';
	import VideoModal from '#lib/components/videoModal.svelte';
	import ArrowButton from '#lib/components/arrowButton.svelte';
	import LineChart from '#lib/components/lineChart.svelte';

	const seasonProgress = $derived.by(() => getSeasonProgressPercentage());

	// Game-type scopes for the season filter, sharing the date-range select's
	// option values. NONE keeps the full regular season, P covers every postseason
	// round, and F/D/L/W narrow to a single round.
	const GAME_TYPE_FILTERS = {
		NONE: 'R',
		P: 'P',
		F: 'F',
		D: 'D',
		L: 'L',
		W: 'W'
	};

	// Season awards that are important enough to surface beside the overview
	// heading. Labels come from processPlayerAwards/AWARD_PRESTIGE.
	const OVERVIEW_AWARD_IDS = ['ALMVP', 'NLMVP', 'ALCY', 'NLCY', 'WSMVP'];

	// Mirrors PITCH_GAMES_PER_SEASON in build_savant_careers.py. B-Ref pitching G
	// counts games pitched (~30/season), so using 162 there inflates run value.
	const PITCHER_GAMES_PER_SEASON = 30;

	let playerData = $state(null);
	let loading = $state(true);
	let errorMsg = $state('');
	let imgLoading = $state(true);

	let battingStatcast = $state(null);
	let fieldingStatcast = $state(null);
	let isFieldingPercentileStatsLoading = $state(false);
	let pitchingStatcast = $state(null);
	let isBattingPercentileStatsLoading = $state(false);
	let isPitchingPercentileStatsLoading = $state(false);
	let precomputedHwar = $state(null);

	let seasonInjuries = $state(null);

	let seasonGames = $state(null);

	let gameLogGames = $state(null);
	let isGameLogLoading = $state(false);
	let gamePage = $state(1);

	const GAMES_PER_PAGE = 6;

	const playerMeta = $derived(page.data?.playerMeta ?? null);
	const playerMetaImage = $derived(
		playerMeta?.id
			? `https://img.mlbstatic.com/mlb-photos/image/upload/c_fill,g_auto/w_400,d_people:generic:headshot:67:current.png,q_auto:best/v1/people/${playerMeta.id}/headshot/67/current`
			: null
	);
	const playerMetaTitle = $derived(
		playerMeta?.fullName ?? playerProfile?.fullName ?? 'headwar'
	);
	const playerMetaDescription = $derived.by(() => {
		const name = playerMeta?.fullName ?? playerProfile?.fullName;
		if (!name) return 'Baseball player stats and advanced metrics on headwar.';
		const parts = [playerMeta?.position ?? playerProfile?.primaryPosition?.abbreviation, playerMeta?.team ?? playerProfile?.currentTeam?.name].filter(Boolean);
		return parts.length
			? `${name} (${parts.join(' · ')}) player stats, WAR, and advanced metrics on headwar.`
			: `${name} player stats, WAR, and advanced metrics on headwar.`;
	});

	let hasPitcherPercentiles = $derived(
		pitchingStatcast && hasAnyValue(pitchingStatcast.pitcherPercentiles)
	);

	let hasFieldingStatcast = $derived(
		fieldingStatcast &&
			(hasAnyValue(fieldingStatcast.fieldingRunValues) ||
				hasAnyValue(fieldingStatcast.armStrength) ||
				fieldingStatcast.fiveStarCatches != null ||
				(fieldingStatcast.percentiles?.arm_strength ?? null) != null)
	);

	let hasBattingStatcast = $derived(
		battingStatcast &&
			battingStatConfig.some(
				(conf) => battingStatcast.percentiles?.[conf.percentileKey ?? conf.key] != null
			)
	);

	let statcastNoDataText = $derived(
		isCareerMode
			? 'Career Statcast averages are only available for players who debuted in 2015 or later.'
			: isDateFilterActive
				? 'Statcast data is not available for custom date ranges.'
				: `No statcast data available for ${userSelectedYear}.`
	);

	function hasAnyValue(obj) {
		if (!obj) return false;
		return Object.values(obj).some((v) => v != null && v !== '' && !Number.isNaN(Number(v)));
	}

	let userSelectedYear = $state(new Date().getFullYear().toString());
	let isCareerMode = $state(false);
	let userSelectedTeam = $state('ALL');
	let selectedRangeLabel = $state('NONE');
	let selectedGameType = $state('R');

	let userSelectedFieldingPosition = $state('ALL');
	let hasDefaultedViewMode = $state(false);
	let advancedDisplayMode = $state('season');
	let isDesktop = $state(true);
	let activeSection = $state('overview');

	let startDate = $state('');
	let endDate = $state('');
	let isDateFilterActive = $state(false);

	let hideStatcast = $derived(isDateFilterActive || selectedGameType !== 'R');

	const GAME_TYPE_LABELS = {
		P: 'Postseason',
		F: 'Wild Card',
		D: 'Division Series',
		L: 'Championship Series',
		W: 'World Series'
	};
	let gameTypeLabel = $derived(GAME_TYPE_LABELS[selectedGameType] ?? '');
	let recentPerformancesLabel = $derived(
		isDateFilterActive
			? `Last ${selectedRangeLabel}`
			: `${userSelectedYear} ${selectedGameType === 'R' ? 'Regular Season' : gameTypeLabel}`
	);

	onMount(() => {
		const mql = window.matchMedia('(min-width: 923px)');
		isDesktop = mql.matches;

		const listener = (e) => {
			isDesktop = e.matches;
			activeSection = 'overview';
		};
		mql.addEventListener('change', listener);

		return () => mql.removeEventListener('change', listener);
	});

	function handleTabActivate(event) {
		const name = event.detail?.name;
		if (name) activeSection = name;
	}

	// Highlights are fetched only when the tab is opened (and re-fetched if the
	// season or player changes), so they never slow down the initial page load.
	const HIGHLIGHTS_PAGE_SIZE = 12;
	let highlightsSeason = $derived(isCareerMode ? null : userSelectedYear);
	let highlights = $state([]);
	let highlightsHasMore = $state(false);
	let highlightsLoading = $state(false);
	let highlightsError = $state('');
	let highlightsPage = $state(-1);
	let highlightsLoadedKey = $state('');
	let highlightsRequestId = 0;

	async function fetchHighlights(id, season, key, reset) {
		const requestId = ++highlightsRequestId;
		const page = reset ? 0 : highlightsPage + 1;

		if (reset) {
			highlights = [];
			highlightsHasMore = false;
		}
		highlightsLoading = true;
		highlightsError = '';

		try {
			const result = await getPlayerVideos(id, {
				season,
				limit: HIGHLIGHTS_PAGE_SIZE,
				page
			});
			// Ignore a response that arrived after the player/season changed.
			if (requestId !== highlightsRequestId) return;

			const known = new Set(highlights.map((video) => video.id));
			const next = result.videos.filter((video) => !known.has(video.id));
			// The gateway orders by publish timestamp, which can interleave dates
			// (e.g. an older play re-published later). Show a clean newest-first list.
			highlights = (reset ? next : [...highlights, ...next]).sort((a, b) =>
				(b.date || '').localeCompare(a.date || '')
			);
			highlightsHasMore = result.hasMore;
			highlightsPage = page;
			highlightsLoadedKey = key;
		} catch {
			if (requestId === highlightsRequestId) {
				highlightsError = "Couldn't load highlights right now. Please try again.";
			}
		} finally {
			if (requestId === highlightsRequestId) highlightsLoading = false;
		}
	}

	function loadMoreHighlights() {
		const id = playerProfile?.id;
		if (!id || highlightsLoading || !highlightsHasMore) return;
		const key = `${id}-${highlightsSeason ?? 'all'}`;
		fetchHighlights(id, highlightsSeason, key, false);
	}

	function retryHighlights() {
		const id = playerProfile?.id;
		if (!id || highlightsLoading) return;
		const key = `${id}-${highlightsSeason ?? 'all'}`;
		fetchHighlights(id, highlightsSeason, key, true);
	}

	let activeHighlight = $state(null);
	let highlightTriggerEl = null;

	function openHighlight(video, trigger) {
		activeHighlight = video;
		highlightTriggerEl = trigger;
	}

	function closeHighlight() {
		const trigger = highlightTriggerEl;
		activeHighlight = null;
		tick().then(() => trigger?.focus?.());
	}

	$effect(() => {
		const id = playerProfile?.id;
		const section = activeSection;
		const season = highlightsSeason;
		if (!id || section !== 'highlights') return;

		const key = `${id}-${season ?? 'all'}`;
		untrack(() => {
			if (highlightsLoadedKey === key) return;
			fetchHighlights(id, season, key, true);
		});
	});

	let detailsFiltersEl = $state(null);
	let showFloatingHeadshot = $state(false);

	$effect(() => {
		const target = detailsFiltersEl;
		if (!target || !isDesktop) {
			showFloatingHeadshot = false;
			return;
		}

		// Deep into the page the sticky tab rail is all that's left of the header,
		// so float a mini headshot over it once the details/filters block has
		// scrolled fully past the top of the viewport.
		const observer = new IntersectionObserver(
			([entry]) => {
				showFloatingHeadshot = !entry.isIntersecting && entry.boundingClientRect.bottom <= 0;
			},
			{ threshold: 0 }
		);
		observer.observe(target);
		return () => observer.disconnect();
	});

	$effect(() => {
		const id = page.params.id;
		if (!id) return;

		const filterActive = isDateFilterActive;
		const start = startDate;
		const end = endDate;
		const gameType = selectedGameType;

		async function loadProfile() {
			loading = true;
			errorMsg = '';
			try {
				const info =
					filterActive && start && end
						? await getPlayerInfo(id, { startDate: start, endDate: end })
						: await getPlayerInfo(id, { gameType });

				playerData = info;

				const profile = info?.people?.[0];
				if (profile?.mlbDebutDate) {
					untrack(() => {
						if (availableOverviewSeasons.length > 0) {
							userSelectedYear = availableOverviewSeasons[0];
						} else {
							userSelectedYear = profile.lastPlayedDate
								? new Date(profile.lastPlayedDate).getFullYear().toString()
								: new Date().getFullYear().toString();
						}
					});
				}
			} catch (err) {
				errorMsg = err.message;
			} finally {
				loading = false;
			}
		}

		loadProfile();
	});

	$effect(() => {
		if (startDate && endDate) {
			untrack(() => {
				isCareerMode = false;
				isDateFilterActive = true;
				advancedDisplayMode = 'season';
			});
		} else {
			untrack(() => {
				isDateFilterActive = false;
			});
		}
	});

	$effect(() => {
		isCareerMode;
		isDateFilterActive;

		untrack(() => {
			userSelectedTeam = 'ALL';
			if (isCareerMode) {
				selectedRangeLabel = 'NONE';
				selectedGameType = 'R';
			}
		});
	});

	function clearDateRange() {
		startDate = '';
		endDate = '';
		isDateFilterActive = false;
		selectedRangeLabel = 'NONE';
		selectedGameType = 'R';
		if (availableOverviewSeasons.length > 0) {
			userSelectedYear = availableOverviewSeasons[0];
		}
	}

	$effect(() => {
		const id = page.params.id;
		const targetYear = userSelectedYear || new Date().getFullYear().toString();

		if (id) {
			if (isDateFilterActive && startDate && endDate) {
				loadAdvancedMetrics(id, targetYear, { startDate, endDate });
			} else {
				loadAdvancedMetrics(id, targetYear);
			}
		}
	});

	let playerProfile = $derived(playerData?.people?.[0] || null);

	// League ranks for the standard stats, from the MLB stats API leaderboards.
	// Career mode and custom date ranges have no matching leaderboard, so no
	// rank is shown for those views.
	let mlbRanksData = $state(null);
	// "career" is the all-time leaderboard, which is what career mode shows.
	let rankSeason = $derived(isDateFilterActive ? null : isCareerMode ? 'career' : userSelectedYear);
	// True until the career/season default has been applied to a retired player.
	let pendingViewDefault = $derived(
		!!advancedStats && !advancedStats.loading && advancedStats.isRetired && !hasDefaultedViewMode
	);

	$effect(() => {
		const season = rankSeason;
		// Wait for the view mode to settle. A retired player defaults to career
		// mode, and pulling the ranks file for a season that is about to be
		// replaced is a wasted download.
		const settled = !advancedStats?.loading && !pendingViewDefault;
		if (!season || !settled) {
			mlbRanksData = null;
			return;
		}
		let cancelled = false;
		getRanksForSeason(season).then((data) => {
			if (!cancelled) mlbRanksData = data;
		});
		return () => {
			cancelled = true;
		};
	});

	let battingRanks = $derived(
		mlbRanksData && rankSeason && playerProfile
			? decodePlayerRanks(mlbRanksData, playerProfile.id, 'hitting', rankSeason)
			: {}
	);

	let pitchingRanks = $derived(
		mlbRanksData && rankSeason && playerProfile
			? decodePlayerRanks(mlbRanksData, playerProfile.id, 'pitching', rankSeason)
			: {}
	);

	// A click on a rank badge opens the leaderboard that produced it: same
	// season, same stat. Built with a helper so every badge links the same way.
	function rankLink(namespace, key) {
		if (!rankSeason) return '';
		return leaderboardHref({ namespace, stat: key, season: rankSeason });
	}

	// Statcast run values only exist from 2015 on and have no career board, so
	// their badges link only when a real Statcast season is in view.
	function savantRankLink(namespace, key) {
		if (isCareerMode || isDateFilterActive) return '';
		const year = Number(userSelectedYear);
		if (!Number.isFinite(year) || year < 2015) return '';
		return leaderboardHref({ namespace, stat: key, season: year });
	}

	let teamLogoUrl = $derived.by(() => {
		const teamId = playerProfile?.currentTeam?.id;
		return teamId ? getTeamLogo(teamId) : '';
	});

	let processedAccolades = $derived(processPlayerAwards(playerProfile?.awards || []));

	let hittingStatsBlock = $derived(
		findStatBlock(playerProfile, 'hitting', 'yearbyyear', isDateFilterActive)
	);
	let careerStatsBlock = $derived(
		findStatBlock(playerProfile, 'hitting', 'career', isDateFilterActive)
	);
	let pitchingStatsBlock = $derived(
		findStatBlock(playerProfile, 'pitching', 'yearbyyear', isDateFilterActive)
	);
	let careerPitchingStatsBlock = $derived(
		findStatBlock(playerProfile, 'pitching', 'career', isDateFilterActive)
	);
	let fieldingStatsBlock = $derived(
		findStatBlock(playerProfile, 'fielding', 'yearbyyear', isDateFilterActive)
	);

	let availableOverviewSeasons = $derived.by(() => {
		const getSeasonsForTeam = (block, teamId) => {
			if (!block?.splits) return [];
			return block.splits
				.filter((split) => {
					if (!split.season) return false;
					if (teamId !== 'ALL') {
						return split.team && String(split.team.id) === String(teamId);
					}
					return true;
				})
				.map((split) => split.season);
		};

		const hittingYears = getSeasonsForTeam(hittingStatsBlock, userSelectedTeam);
		const pitchingYears = getSeasonsForTeam(pitchingStatsBlock, userSelectedTeam);
		const fieldingYears = getSeasonsForTeam(fieldingStatsBlock, userSelectedTeam);

		return [...new Set([...hittingYears, ...pitchingYears, ...fieldingYears])].sort(
			(a, b) => parseInt(b) - parseInt(a)
		);
	});

	let availableTeams = $derived.by(() => {
		const teamMap = new Map();

		const blocks = [hittingStatsBlock, pitchingStatsBlock, fieldingStatsBlock];

		blocks.forEach((block) => {
			if (block?.splits) {
				block.splits.forEach((split) => {
					if (split.team?.id && split.team?.name) {
						if (!String(split.team.name).toLowerCase().includes('teams')) {
							teamMap.set(split.team.id, split.team.name);
						}
					}
				});
			}
		});

		return Array.from(teamMap.entries()).map(([id, name]) => ({ id, name }));
	});

	$effect(() => {
		const seasons = availableOverviewSeasons;
		const currentYear = userSelectedYear;

		if (seasons.length > 0 && !seasons.includes(currentYear)) {
			untrack(() => {
				userSelectedYear = seasons[0];
			});
		}
	});

	let activeSeasonStats = $derived(
		calculateActiveHittingStats({
			isCareerMode,
			isDateFilterActive,
			userSelectedYear,
			userSelectedTeam,
			careerStatsBlock,
			hittingStatsBlock,
			startDate,
			endDate
		})
	);

	let activePitchingStats = $derived(
		calculateActivePitchingStats({
			isCareerMode,
			isDateFilterActive,
			userSelectedYear,
			userSelectedTeam,
			careerPitchingStatsBlock,
			pitchingStatsBlock,
			startDate,
			endDate
		})
	);

	let leagueContext = $derived(
		getLeagueContext(Number(userSelectedYear) || new Date().getFullYear())
	);

	let battingPosition = $derived(
		deriveFieldingPosition(
			playerProfile?.primaryPosition?.abbreviation,
			fieldingStatsBlock?.splits,
			{
				season: userSelectedYear,
				isCareerMode,
				gamesPlayed: activeSeasonStats?.gamesPlayed
			}
		)
	);

	let battingGamesByPosition = $derived(
		computeGamesByPosition(fieldingStatsBlock?.splits, {
			season: userSelectedYear,
			isCareerMode
		}).gamesByPosition
	);

	let pitcherAdvanced = $derived.by(() => {
		if (!activePitchingStats?.inningsPitched) return null;
		if (!(inningsToDecimal(activePitchingStats.inningsPitched) > 0)) return null;
		return computePitcherHwar(activePitchingStats, leagueContext);
	});

	let hitterAdvanced = $derived.by(() => {
		if (!activeSeasonStats?.plateAppearances || battingPosition === 'P') return null;
		const battingRuns =
			computeWobaBattingRuns(activeSeasonStats, leagueContext) ??
			battingStatcast?.runValues?.runs_all;
		if (typeof battingRuns !== 'number') return null;
		return computeHitterHwar(
			{
				battingRuns,
				baserunningRuns: battingStatcast?.baserunningRunValues?.runner_runs_tot,
				fieldingRuns: battingStatcast?.fieldingRunValues?.total_runs,
				plateAppearances: activeSeasonStats.plateAppearances,
				gamesPlayed: activeSeasonStats.gamesPlayed,
				position: battingPosition,
				gamesByPosition: battingGamesByPosition
			},
			leagueContext
		);
	});

	let computedSeasonHwar = $derived.by(() => {
		const pitching = pitcherAdvanced?.hwar ?? 0;
		const batting = hitterAdvanced ?? 0;
		if (pitching === 0 && batting === 0) return null;
		return pitching + batting;
	});

	let activeFieldingStats = $derived(
		calculateActiveFieldingStats({
			isCareerMode,
			isDateFilterActive,
			userSelectedYear,
			userSelectedFieldingPosition,
			userSelectedTeam,
			fieldingStatsBlock,
			startDate,
			endDate
		})
	);

	let availableSeasons = $derived.by(() => {
		if (!playerProfile?.mlbDebutDate) return [];
		const rawStartYear = new Date(playerProfile.mlbDebutDate).getFullYear();
		const startYear = Math.max(rawStartYear, 2015);
		const endYear = playerProfile.lastPlayedDate
			? new Date(playerProfile.lastPlayedDate).getFullYear()
			: new Date().getFullYear();
		if (endYear < 2015 || startYear > endYear) return [];

		const years = [];
		for (let y = endYear; y >= startYear; y--) {
			years.push(y.toString());
		}
		return years;
	});

	$effect(() => {
		const id = page.params.id;
		const targetYear = userSelectedYear;

		let cancelled = false;

		if (!id || hideStatcast || availableSeasons.length === 0) {
			battingStatcast = null;
			pitchingStatcast = null;
			fieldingStatcast = null;
			isBattingPercentileStatsLoading = false;
			isPitchingPercentileStatsLoading = false;
			isFieldingPercentileStatsLoading = false;
			return;
		}

		// Career mode shows pre-aggregated 162 game averages instead of a season, and
		// this stays the only writer of the three statcast profiles so the two modes
		// cannot clobber each other. Players who debuted before 2015 are absent from
		// savant_careers.json, which leaves these null and hides the section.
		if (isCareerMode) {
			isBattingPercentileStatsLoading = true;
			isPitchingPercentileStatsLoading = true;
			isFieldingPercentileStatsLoading = true;

			getPlayerSavantCareer(id)
				.then((profile) => {
					if (cancelled) return;
					battingStatcast = profile;
					fieldingStatcast = profile;
					pitchingStatcast = profile;
				})
				.catch((err) => {
					console.error('[Statcast Career Error]:', err);
					if (cancelled) return;
					battingStatcast = null;
					pitchingStatcast = null;
					fieldingStatcast = null;
				})
				.finally(() => {
					if (cancelled) return;
					isBattingPercentileStatsLoading = false;
					isPitchingPercentileStatsLoading = false;
					isFieldingPercentileStatsLoading = false;
				});

			return () => {
				cancelled = true;
			};
		}

		if (!availableSeasons.includes(targetYear)) {
			battingStatcast = null;
			pitchingStatcast = null;
			fieldingStatcast = null;
			isBattingPercentileStatsLoading = false;
			isPitchingPercentileStatsLoading = false;
			isFieldingPercentileStatsLoading = false;
			return;
		}

		async function loadAllStatcastProfiles() {
			isBattingPercentileStatsLoading = true;
			isPitchingPercentileStatsLoading = true;
			isFieldingPercentileStatsLoading = true;

			try {
				const [battingRes] = await Promise.allSettled([getPlayerStatcastProfile(id, targetYear)]);

				const batterProfile = battingRes.status === 'fulfilled' ? battingRes.value : null;

				if (cancelled) return;

				battingStatcast = batterProfile;

				fieldingStatcast = batterProfile;

				pitchingStatcast = batterProfile;
			} catch (err) {
				console.error('[Statcast Effect Error]:', err);
				if (cancelled) return;
				battingStatcast = null;
				pitchingStatcast = null;
				fieldingStatcast = null;
			} finally {
				if (!cancelled) {
					isBattingPercentileStatsLoading = false;
					isPitchingPercentileStatsLoading = false;
					isFieldingPercentileStatsLoading = false;
				}
			}
		}

		loadAllStatcastProfiles();

		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		const id = page.params.id;
		const targetYear = userSelectedYear;
		const gameType = selectedGameType;
		const active = !!(id && targetYear && !isCareerMode && !isDateFilterActive);
		let cancelled = false;

		untrack(() => {
			if (!active) {
				seasonInjuries = null;
				seasonGames = null;
				return;
			}

			const cachedInjuries = getCachedSeasonInjuries(id, targetYear);
			seasonInjuries = cachedInjuries !== undefined ? cachedInjuries : null;
			const cachedGames = getCachedSeasonGames(id, targetYear, gameType);
			seasonGames = cachedGames !== undefined ? cachedGames : null;

			getPlayerSeasonInjuries(id, targetYear)
				.then((summary) => {
					if (cancelled) return;
					seasonInjuries = summary;
				})
				.catch((err) => {
					if (cancelled) return;
					console.error('[Injuries Effect Error]:', err);
					seasonInjuries = null;
				});

			getPlayerSeasonGames(id, targetYear, gameType)
				.then((summary) => {
					if (cancelled) return;
					seasonGames = summary;
				})
				.catch((err) => {
					if (cancelled) return;
					console.error('[Games Effect Error]:', err);
					seasonGames = null;
				});
		});

		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		const id = page.params.id;
		const targetYear = userSelectedYear;
		const gameType = selectedGameType;
		const dateFilterActive = isDateFilterActive;

		if (
			!id ||
			!targetYear ||
			isCareerMode ||
			availableSeasons.length === 0 ||
			!availableSeasons.includes(targetYear)
		) {
			gameLogGames = null;
			isGameLogLoading = false;
			gamePage = 1;
			return;
		}

		let cancelled = false;

		untrack(() => {
			gamePage = 1;
			isGameLogLoading = true;

			const request = dateFilterActive
				? getPlayerGameLogRange(id, targetYear)
				: getPlayerGameLogChunk(id, targetYear, gameType);

			request
				.then((result) => {
					if (cancelled) return;
					gameLogGames = shapeGameLog(result.entries);
				})
				.catch((err) => {
					if (cancelled) return;
					console.error('[Game Log Effect Error]:', err);
					gameLogGames = [];
				})
				.finally(() => {
					if (!cancelled) isGameLogLoading = false;
				});
		});

		return () => {
			cancelled = true;
		};
	});

	function goNextGamePage() {
		if (gamePage < gameLogMaxPage) gamePage += 1;
	}

	function goPrevGamePage() {
		if (gamePage > 1) gamePage -= 1;
	}

	const filteredGameLog = $derived.by(() => {
		const games = gameLogGames || [];
		if (!isDateFilterActive || !startDate || !endDate) return games;
		return games.filter((g) => g.date >= startDate && g.date <= endDate);
	});

	const gameLogMaxPage = $derived(Math.max(1, Math.ceil(filteredGameLog.length / GAMES_PER_PAGE)));

	const effectiveGamePage = $derived(Math.min(gamePage, gameLogMaxPage));

	const pagedGameLog = $derived.by(() => {
		const start = (effectiveGamePage - 1) * GAMES_PER_PAGE;
		return filteredGameLog.slice(start, start + GAMES_PER_PAGE);
	});

	const gameLogPagerLabel = $derived.by(() => {
		const total = filteredGameLog.length;
		if (total === 0) return '';
		const start = (effectiveGamePage - 1) * GAMES_PER_PAGE + 1;
		const end = Math.min(start + GAMES_PER_PAGE - 1, total);
		return `${start}\u2013${end} of ${total}`;
	});

	const gameLogNextDisabled = $derived(isGameLogLoading || gamePage >= gameLogMaxPage);

	const noGameLogText = $derived(
		isDateFilterActive
			? 'No games in the selected date range.'
			: `No game log available for ${userSelectedYear}.`
	);

	let availableFieldingPositions = $derived(
		getAvailableFieldingPositions(fieldingStatsBlock, userSelectedYear, isCareerMode)
	);

	$effect(() => {
		const positions = availableFieldingPositions;
		untrack(() => {
			if (positions.length === 1) {
				userSelectedFieldingPosition = positions[0];
			} else if (!positions.includes(userSelectedFieldingPosition)) {
				userSelectedFieldingPosition = 'ALL';
			}
		});
	});

	$effect(() => {
		if (userSelectedYear && !isDateFilterActive) {
			advancedDisplayMode = isCareerMode ? 'career' : 'season';
		}
	});

	$effect(() => {
		const id = page.params.id;
		untrack(() => {
			id;
			hasDefaultedViewMode = false;
			isCareerMode = false;
			advancedDisplayMode = 'season';
			startDate = '';
			endDate = '';
			isDateFilterActive = false;
			selectedRangeLabel = 'NONE';
			selectedGameType = 'R';
			userSelectedTeam = 'ALL';

			if (availableOverviewSeasons.length > 0) {
				userSelectedYear = availableOverviewSeasons[0];
			} else {
				userSelectedYear = new Date().getFullYear().toString();
			}
		});
	});

	$effect(() => {
		if (
			typeof advancedStats !== 'undefined' &&
			!advancedStats.loading &&
			advancedStats.isRetired &&
			!hasDefaultedViewMode &&
			!isDateFilterActive
		) {
			untrack(() => {
				advancedDisplayMode = 'career';
				isCareerMode = true;
				hasDefaultedViewMode = true;
			});
		}
	});

	function handleRangeChange(e) {
		const val = e.target.value;

		if (val in GAME_TYPE_FILTERS) {
			selectedRangeLabel = val;
			selectedGameType = GAME_TYPE_FILTERS[val];
			if (isDateFilterActive) {
				startDate = '';
				endDate = '';
				isDateFilterActive = false;
			}
			return;
		}

		selectedRangeLabel = val;
		selectedGameType = 'R';

		const today = new Date();
		let calculatedStartDate = new Date();

		if (val === '24 Hours') {
			calculatedStartDate.setDate(today.getDate() - 1);
		} else if (val === '7 Days') {
			calculatedStartDate.setDate(today.getDate() - 7);
		} else if (val === '30 Days') {
			calculatedStartDate.setDate(today.getDate() - 30);
		}

		startDate = formatDate(calculatedStartDate);
		endDate = formatDate(today);
		isDateFilterActive = true;
	}

	function formatDate(date) {
		const yyyy = date.getFullYear();
		const mm = String(date.getMonth() + 1).padStart(2, '0');
		const dd = String(date.getDate()).padStart(2, '0');
		return `${yyyy}-${mm}-${dd}`;
	}

	const battingConfigMap = $derived.by(() =>
		Object.fromEntries(standardBattingConfig.map((c) => [c.key, c]))
	);
	const pitchingConfigMap = $derived.by(() =>
		Object.fromEntries(standardPitchingConfig.map((c) => [c.key, c]))
	);

	function formatBattingStat(key, value) {
		if (value === undefined || value === null || value === 'N/A') return value;
		if (['avg', 'obp', 'slg', 'ops'].includes(key)) {
			return (typeof value === 'number' ? value : parseFloat(value)).toFixed(3).replace(/^0/, '');
		}
		return value;
	}

	function formatPitchingStat(key, value) {
		if (value === undefined || value === null || value === 'N/A') return value;
		if (key === 'era' || key === 'fip') {
			return (typeof value === 'number' ? value : parseFloat(value)).toFixed(2);
		}
		if (['whip', 'ops', 'obp'].includes(key)) {
			return (typeof value === 'number' ? value : parseFloat(value)).toFixed(3).replace(/^0/, '');
		}
		if (['strikeoutsPer9Inn', 'walksPer9Inn'].includes(key)) {
			return (typeof value === 'number' ? value : parseFloat(value)).toFixed(2);
		}
		return value;
	}

	const battingSampleBadges = $derived.by(() => {
		if (!activeSeasonStats) return [];
		return [
			{ value: activeSeasonStats.atBats ?? '—', label: 'At Bats' },
			{
				value: activeSeasonStats.plateAppearances ?? '—',
				label: 'Plate Appearances'
			}
		];
	});

	const pitchingSampleBadges = $derived.by(() => {
		if (!activePitchingStats) return [];
		const badges = [
			{ value: activePitchingStats.gamesPlayed ?? '—', label: 'Games' },
			{
				value: activePitchingStats.inningsPitched ?? '—',
				label: 'Innings Pitched'
			}
		];
		if (activePitchingStats.gamesStarted != null) {
			badges.push({
				value: activePitchingStats.gamesStarted,
				label: 'Games Started'
			});
		}
		return badges;
	});

	function formatShortDate(dateStr) {
		if (!dateStr) return '';
		const d = new Date(`${dateStr}T00:00:00`);
		if (Number.isNaN(d.getTime())) return '';
		return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
	}

	const gamesLabel = $derived.by(() => (seasonGames ? formatGamesPlayedLabel(seasonGames) : ''));

	// Career games basis for the per-season WAR pace. Position players use
	// career games / 162; pitchers use career pitching games / 30 so their totals
	// are not inflated by treating pitching appearances like full-season jobs.
	const isPitcherProfile = $derived(playerProfile?.primaryPosition?.abbreviation === 'P');

	const careerGamesPlayed = $derived.by(() => {
		const hittingGames = Number(careerStatsBlock?.splits?.[0]?.stat?.gamesPlayed) || 0;
		const pitchingGames = Number(careerPitchingStatsBlock?.splits?.[0]?.stat?.gamesPlayed) || 0;
		return isPitcherProfile ? pitchingGames || hittingGames : hittingGames || pitchingGames;
	});

	const careerWarPer162 = $derived.by(() => {
		const war = parseFloat(advancedStats.careerWar);
		const gamesPerSeason = isPitcherProfile ? PITCHER_GAMES_PER_SEASON : 162;
		const seasonEquivalents = careerGamesPlayed / gamesPerSeason;
		return Number.isFinite(war) && seasonEquivalents > 0
			? (war / seasonEquivalents).toFixed(1)
			: '';
	});

	// Career Statcast coverage starts in 2015, so only players who debuted in
	// that era can use the hWAR totals and pace. Older players keep bWAR.
	const isStatcastEraCareer = $derived.by(() => {
		const debut = playerProfile?.mlbDebutDate;
		if (!debut) return false;
		return new Date(debut).getFullYear() >= 2015;
	});

	// Precomputed hWAR index (2015+) — preferred over client recompute.
	$effect(() => {
		const id = page.params.id;
		if (!id) {
			precomputedHwar = null;
			return;
		}
		let cancelled = false;
		getPlayerHwarMetrics(id)
			.then((metrics) => {
				if (!cancelled) precomputedHwar = metrics;
			})
			.catch(() => {
				if (!cancelled) precomputedHwar = null;
			});
		return () => {
			cancelled = true;
		};
	});

	const precomputedSeasonHwar = $derived.by(() => {
		if (isCareerMode || isDateFilterActive) return null;
		const season = precomputedHwar?.seasons?.[String(userSelectedYear)];
		return season && typeof season.value === 'number' ? season : null;
	});

	const seasonHwar = $derived.by(() => {
		if (precomputedSeasonHwar?.value != null) return precomputedSeasonHwar.value;
		// Date ranges / missing index entries fall back to live client calc.
		return computedSeasonHwar;
	});

	const seasonHwarRank = $derived.by(() => {
		if (isCareerMode || isDateFilterActive) return null;
		const rank = precomputedSeasonHwar?.rank;
		return rank != null && rank !== 'N/A' ? rank : null;
	});

	// Career hWAR per 162 for position players. The Statcast career row already
	// projects baserunning and fielding runs to a full season, so only the
	// wOBA-based batting runs, PA, and positional games need the same projection.
	const careerHitterHwarPer162 = $derived.by(() => {
		if (
			!isCareerMode ||
			!isStatcastEraCareer ||
			isPitcherProfile ||
			!activeSeasonStats ||
			!battingStatcast
		) {
			return null;
		}

		const games = Number(activeSeasonStats.gamesPlayed) || 0;
		const battingRuns = computeWobaBattingRuns(activeSeasonStats, leagueContext);
		if (games <= 0 || battingRuns == null) return null;

		const per162 = 162 / games;
		const gamesByPosition = Object.fromEntries(
			Object.entries(battingGamesByPosition || {}).map(([position, positionGames]) => [
				position,
				(Number(positionGames) || 0) * per162
			])
		);

		return computeHitterHwar(
			{
				battingRuns: battingRuns * per162,
				baserunningRuns: battingStatcast?.baserunningRunValues?.runner_runs_tot,
				fieldingRuns: battingStatcast?.fieldingRunValues?.total_runs,
				plateAppearances: (Number(activeSeasonStats.plateAppearances) || 0) * per162,
				gamesPlayed: 162,
				position: battingPosition,
				gamesByPosition
			},
			leagueContext
		);
	});

	// Career pitching hWAR, using the same FIP model as season hWAR. Kept as a
	// total so two-way players can combine it with their hitting value.
	const careerPitcherHwarTotal = $derived.by(() => {
		if (!isCareerMode || !isStatcastEraCareer || !activePitchingStats) return null;
		if (!(inningsToDecimal(activePitchingStats.inningsPitched) > 0)) return null;

		const total = computePitcherHwar(activePitchingStats, leagueContext)?.hwar;
		const games = Number(activePitchingStats.gamesPlayed) || 0;
		if (total == null || games <= 0) return null;
		return total;
	});

	const careerPitcherHwarPer30 = $derived.by(() => {
		if (!isPitcherProfile || careerPitcherHwarTotal == null) return null;
		const games = Number(activePitchingStats?.gamesPlayed) || 0;
		if (games <= 0) return null;
		return careerPitcherHwarTotal / (games / PITCHER_GAMES_PER_SEASON);
	});

	const precomputedCareerHwarTotal = $derived.by(() => {
		if (!isCareerMode || !precomputedHwar || typeof precomputedHwar.careerWar !== 'number') return null;
		return precomputedHwar.careerWar;
	});

	const precomputedCareerHwarRank = $derived.by(() => {
		const rank = precomputedHwar?.careerWarRank;
		return rank != null && rank !== 'N/A' ? rank : null;
	});

	const careerHwarPerSeason = $derived.by(() => {
		if (!isCareerMode || !isStatcastEraCareer) return null;

		// Prefer precomputed career hWAR when available.
		if (precomputedCareerHwarTotal != null) {
			const gamesPerSeason = isPitcherProfile ? PITCHER_GAMES_PER_SEASON : 162;
			const seasonEquivalents = careerGamesPlayed / gamesPerSeason;
			return seasonEquivalents > 0 ? precomputedCareerHwarTotal / seasonEquivalents : null;
		}

		if (isPitcherProfile) return careerPitcherHwarPer30;
		if (careerHitterHwarPer162 == null) return null;

		const pitchingPer162 =
			careerPitcherHwarTotal != null && careerGamesPlayed > 0
				? careerPitcherHwarTotal / (careerGamesPlayed / 162)
				: 0;

		return careerHitterHwarPer162 + pitchingPer162;
	});

	const careerHwarTotal = $derived.by(() => {
		if (!isCareerMode || !isStatcastEraCareer) return null;
		if (precomputedCareerHwarTotal != null) return precomputedCareerHwarTotal;
		if (isPitcherProfile) return careerPitcherHwarTotal;
		if (careerHitterHwarPer162 == null) return null;

		const hittingGames = Number(activeSeasonStats?.gamesPlayed) || 0;
		if (hittingGames <= 0) return null;

		const hittingTotal = careerHitterHwarPer162 * (hittingGames / 162);
		return hittingTotal + (careerPitcherHwarTotal ?? 0);
	});

	const careerWarTotal = $derived.by(() => {
		const seasons = Object.keys(advancedStats.seasons).length;

		if (isCareerMode && isStatcastEraCareer && careerHwarTotal != null) {
			return {
				label: 'Career hWAR',
				abbr: 'hWAR',
				percentile: careerHwarTotal.toFixed(1),
				rank: precomputedCareerHwarRank ? `#${precomputedCareerHwarRank}` : null,
				rankHref: rankLink(isPitcherProfile ? 'pitching' : 'hitting', 'hwar'),
				tooltipText: isPitcherProfile
					? `The total estimated wins ${playerProfile?.fullName ?? 'this pitcher'} added over a replacement-level player across ${seasons} seasons, calculated with the site's FIP-based hWAR formula. Only shown for players who debuted in the Statcast era.`
					: `The total estimated wins ${playerProfile?.fullName ?? 'this player'} added over a replacement-level player across ${seasons} seasons, calculated with the site's hWAR formula from career wOBA batting runs, Statcast baserunning and fielding, and pitching value for two-way players. Only shown for players who debuted in the Statcast era.`
			};
		}

		return {
			label: 'Career bWAR',
			abbr: 'WAR',
			percentile: advancedStats.careerWar,
			rank: null,
			rankHref: '',
			tooltipText: `The total estimated wins a player added to their teams over a baseline replacement-level player. 60+ WAR is the standard benchmark for the Hall of Fame. ${playerProfile?.fullName ?? 'This player'} accumulated this amount over ${seasons} seasons`
		};
	});

	const careerRateWar = $derived.by(() => {
		if (isCareerMode && isStatcastEraCareer && careerHwarPerSeason != null) {
			return {
				label: isPitcherProfile
					? `Career hWAR / ${PITCHER_GAMES_PER_SEASON}`
					: 'Career hWAR / 162',
				abbr: 'hWAR',
				percentile: careerHwarPerSeason.toFixed(1),
				tooltipText: isPitcherProfile
					? `Career hWAR scaled to ${PITCHER_GAMES_PER_SEASON} pitching games, matching the ${PITCHER_GAMES_PER_SEASON}-game basis used for career pitching run value so pitchers are not inflated.`
					: 'Career hWAR scaled to a 162-game season using career wOBA batting runs plus Statcast baserunning and fielding, with pitching value added for two-way players. Only shown for players who debuted in the Statcast era.'
			};
		}

		return {
			label: isPitcherProfile
				? `Career bWAR / ${PITCHER_GAMES_PER_SEASON}`
				: 'Career bWAR / 162',
			abbr: 'WAR',
			percentile: careerWarPer162,
			tooltipText: isPitcherProfile
				? `Career bWAR scaled by ${playerProfile?.fullName ?? 'the pitcher'}'s career pitching games / ${PITCHER_GAMES_PER_SEASON}, matching the same basis used for career pitching run value so pitchers are not inflated.`
				: `Career bWAR divided by career games played / 162, giving average bWAR per 162 games for ${playerProfile?.fullName ?? 'this player'}.`
		};
	});

	const overviewAwardBadges = $derived.by(() => {
		const premierAwards = processedAccolades.filter((honor) =>
			OVERVIEW_AWARD_IDS.includes(honor.id)
		);

		// Career mode collapses each award into one badge with its win count.
		// Most recent award first, with MVP ahead of Cy Young on a tie.
		if (isCareerMode) {
			return premierAwards
				.map((honor) => ({
					id: honor.id,
					label: `${honor.label} x${honor.count}`,
					latestSeason: honor.seasons.length
						? Math.max(...honor.seasons.map((season) => Number(season) || 0))
						: 0,
					rank: honor.rank
				}))
				.sort((a, b) => b.latestSeason - a.latestSeason || a.rank - b.rank)
				.map(({ id, label }) => ({ id, label }));
		}

		if (isDateFilterActive || selectedGameType !== 'R') return [];

		const season = String(userSelectedYear);
		return premierAwards
			.filter((honor) => honor.seasons.some((awardSeason) => String(awardSeason) === season))
			.map((honor) => ({ id: honor.id, label: honor.label }));
	});

	const isInjuryOngoing = $derived.by(() => {
		if (!seasonInjuries || seasonInjuries.count === 0) return false;
		return (
			new Date().getFullYear() === Number(userSelectedYear) &&
			seasonInjuries.injuries.some((injury) => injury.ongoing)
		);
	});

	const injuryBadgeLabel = $derived.by(() => {
		if (!seasonInjuries || seasonInjuries.count === 0) return '';
		const base = seasonInjuries.count === 1 ? '1 injury' : `${seasonInjuries.count} injuries`;
		if (isInjuryOngoing && seasonInjuries.count === 1) {
			return `${base} (ongoing)`;
		}
		if (seasonInjuries.days <= 0) return base;
		const days = seasonInjuries.days === 1 ? '1 day' : `${seasonInjuries.days} days`;
		return `${base} (${days})`;
	});

	const injuryTooltipText = $derived.by(() => {
		if (!seasonInjuries || seasonInjuries.count === 0) return '';
		const lines = seasonInjuries.injuries.map((injury) => {
			const prefix = formatShortDate(injury.date);
			const suffix =
				injury.ongoing && isInjuryOngoing
					? ' (ongoing)'
					: injury.days > 0
						? ` (${injury.days} ${injury.days === 1 ? 'day' : 'days'})`
						: '';
			return prefix ? `${prefix} — ${injury.reason}${suffix}` : `${injury.reason}${suffix}`;
		});
		if (seasonInjuries.count === 1) {
			return `${userSelectedYear}: ${lines[0]}`;
		}
		return `${userSelectedYear} (${seasonInjuries.count} injuries): ${lines.join(', ')}`;
	});
</script>

<svelte:head>
	<title>{playerMetaTitle}</title>
	<meta name="description" content={playerMetaDescription} />
	<meta property="og:site_name" content="headwar" />
	<meta property="og:type" content="profile" />
	<meta property="og:title" content={playerMetaTitle} />
	<meta property="og:description" content={playerMetaDescription} />
	<meta property="og:url" content={page.url.href} />
	{#if playerMetaImage}
		<meta property="og:image" content={playerMetaImage} />
		<meta property="og:image:alt" content={`${playerMetaTitle} headshot`} />
		<meta name="twitter:card" content="summary_large_image" />
		<meta name="twitter:image" content={playerMetaImage} />
	{:else}
		<meta name="twitter:card" content="summary" />
	{/if}
	<meta name="twitter:title" content={playerMetaTitle} />
	<meta name="twitter:description" content={playerMetaDescription} />
</svelte:head>

{#if loading}
	<div class="status-message">
		<wa-spinner style="font-size: 3rem;"></wa-spinner>
	</div>
{:else if errorMsg}
	<div class="wa-heading-m">We couldn't find that player :(</div>
{:else if playerProfile}
	<div class="player-header-area">
		{#if isCareerMode}
			<div class="career-mountains" aria-hidden="true">
				<svg viewBox="0 0 1440 120" preserveAspectRatio="xMinYMax meet" xmlns="http://www.w3.org/2000/svg">
					<g class="mountain-rise" style="--i: 0"><polygon points="0,120 0,92 55,78 110,120" /></g>
					<g class="mountain-rise" style="--i: 1"><polygon points="70,120 140,38 220,120" /></g>
					<g class="mountain-rise" style="--i: 2"><polygon points="180,120 270,72 360,120" /></g>
					<g class="mountain-rise" style="--i: 3"><polygon points="320,120 430,8 540,120" /></g>
					<g class="mountain-rise" style="--i: 4"><polygon points="500,120 575,58 650,120" /></g>
					<g class="mountain-rise" style="--i: 5"><polygon points="610,120 700,84 790,120" /></g>
					<g class="mountain-rise" style="--i: 6"><polygon points="750,120 860,18 970,120" /></g>
					<g class="mountain-rise" style="--i: 7"><polygon points="930,120 1010,66 1090,120" /></g>
					<g class="mountain-rise" style="--i: 8"><polygon points="1050,120 1140,34 1230,120" /></g>
					<g class="mountain-rise" style="--i: 9"><polygon points="1190,120 1275,76 1360,120" /></g>
					<g class="mountain-rise" style="--i: 10"><polygon points="1320,120 1405,28 1440,52 1440,120" /></g>
				</svg>
			</div>
		{/if}
		<div class="player-info-box">
			<wa-tooltip class="player-story-tooltip" for="playerStoryLink"
				>View {playerProfile.fullName}'s latest MLB Story</wa-tooltip
			>
			<wa-tooltip class="player-story-tooltip" for="playerActionStoryLink"
				>View {playerProfile.fullName}'s latest MLB Story</wa-tooltip
			>
			<div class="player-images">
				<div class="image-container">
					{#if imgLoading}
						<div class="img-loading"></div>
					{/if}
					<a
						id="playerStoryLink"
						class="player-story-link"
						href={getPlayerStory(playerProfile.id)}
						target="_blank"
						rel="noopener noreferrer"
						aria-label={`View ${playerProfile.fullName}'s latest MLB Story`}
					>
						<img
							src={getPlayerPictureLarge(page.params.id)}
							alt="playerHeadshot"
							class="player-thumb"
							loading="lazy"
							onload={() => (imgLoading = false)}
							onerror={(e) => {
								imgLoading = false;
								e.target.src =
									'https://img.mlbstatic.com/mlb-photos/image/upload/w_50,d_people:generic:headshot:67:current.png/v1/people/generic/headshot/67/current';
							}}
						/>
					</a>
				</div>
				<a
					id="playerActionStoryLink"
					class="player-action-link"
					href={getPlayerStory(playerProfile.id)}
					target="_blank"
					rel="noopener noreferrer"
					aria-label={`View ${playerProfile.fullName}'s latest MLB Story`}
				>
					<img
						src={getPlayerActionPicture(page.params.id)}
						alt={`${playerProfile.fullName} game photo`}
						class="player-action-thumb"
						width="150"
						height="225"
						loading="lazy"
						onerror={(e) => (e.currentTarget.closest('a').style.display = 'none')}
					/>
				</a>
			</div>
			<div class="player-text-box">
				<div class="player-name-and-team-wrapper">
					<div class="wa-heading-xl">{playerProfile.fullName}</div>
					{#if !playerProfile.deathDate && !playerProfile.lastPlayedDate}
						<wa-divider orientation="vertical" id="verticalDividers"></wa-divider>
						<wa-tooltip for="teamLogoNameButton"
							>{playerProfile.currentTeam?.name} team details</wa-tooltip
						>
						<button
							type="button"
							class="team-logo-name-wrapper"
							id="teamLogoNameButton"
							aria-label="View {playerProfile.currentTeam?.name} roster"
							onclick={() =>
								teamModalTrigger.open({
									id: playerProfile.currentTeam?.id,
									name: playerProfile.currentTeam?.name,
									abbreviation: playerProfile.currentTeam?.abbreviation,
									logo: teamLogoUrl
								})}
						>
							{#if teamLogoUrl}
								<img src={teamLogoUrl} alt="Team Logo" class="team-logo" loading="lazy" />
							{/if}
							<p>{playerProfile.currentTeam?.name}</p>
						</button>
					{/if}
				</div>
			</div>
		</div>
		<div class="details-filters-wrapper" bind:this={detailsFiltersEl}>
		<div class="small-details-wrapper">
			<p>
				{playerProfile.deathDate ? 'Died at ' : ''}{playerProfile.currentAge} years old
			</p>
			<wa-divider orientation="vertical"></wa-divider>

			{#if playerProfile.mlbDebutDate}
				<wa-tooltip for="debut-wrapper">Years active since MLB debut</wa-tooltip>
				<div id="debut-wrapper">
					<wa-badge appearance="outlined" variant="neutral">
						<wa-format-date
							month="long"
							day="numeric"
							year="numeric"
							date={playerProfile.mlbDebutDate}
						></wa-format-date>
					</wa-badge>
					<wa-icon name="arrow-right" label="arrow right" class="debut-arrow"></wa-icon>
					{#if playerProfile.lastPlayedDate}
						<wa-badge appearance="filled" size="l" variant="neutral">
							<wa-format-date
								month="long"
								day="numeric"
								year="numeric"
								date={playerProfile.lastPlayedDate}
							></wa-format-date>
						</wa-badge>
					{:else}
						<wa-badge appearance="accent" variant="brand">Present</wa-badge>
					{/if}
				</div>
			{:else}
				<wa-badge appearance="outlined" variant="neutral">No Major League Debut</wa-badge>
			{/if}
			<wa-divider orientation="vertical"></wa-divider>
			<p>{playerProfile.primaryPosition?.name}</p>
			<wa-divider orientation="vertical"></wa-divider>
			<wa-badge appearance="filled" size="l" variant="neutral"
				>Bats: {playerProfile.batSide?.description || 'N/A'}</wa-badge
			>
			<wa-divider orientation="vertical"></wa-divider>
			<wa-badge appearance="filled" size="l" variant="neutral"
				>Throws: {playerProfile.pitchHand?.description || 'N/A'}</wa-badge
			>
			<wa-divider orientation="vertical"></wa-divider>
			<p>{playerProfile.weight} lbs</p>
			<wa-divider orientation="vertical"></wa-divider>
			<p>{playerProfile.height}</p>
		</div>
		<div class="filter-controls-group">
			{#if !isCareerMode}
				<div class="date-range-inputs">
					<wa-select
						appearance="filled"
						size="s"
						value={selectedRangeLabel}
						placeholder="Select Range"
						onchange={handleRangeChange}
						style="width: 210px;"
					>
						<wa-option value="NONE">Regular Season</wa-option>
						<wa-option value="P">Postseason</wa-option>
						<wa-option value="F">Wild Card</wa-option>
						<wa-option value="D">Division Series</wa-option>
						<wa-option value="L">Championship Series</wa-option>
						<wa-option value="W">World Series</wa-option>
						<wa-option value="24 Hours">Last 24 Hours</wa-option>
						<wa-option value="7 Days">Last 7 Days</wa-option>
						<wa-option value="30 Days">Last 30 Days</wa-option>
					</wa-select>

					{#if isDateFilterActive}
						<wa-button size="s" variant="neutral" onclick={clearDateRange}>Clear Range</wa-button>
					{/if}
				</div>
			{/if}

			{#if !isDateFilterActive}
				{#if !isCareerMode && availableOverviewSeasons.length > 0}
					<wa-select
						appearance="filled"
						size="s"
						value={userSelectedYear}
						onchange={(e) => (userSelectedYear = e.target.value)}
						style="width: 110px;"
					>
						{#each availableOverviewSeasons as season}
							<wa-option value={season}>{season}</wa-option>
						{/each}
					</wa-select>
				{/if}

				{#if availableTeams && availableTeams.length > 0 && !isCareerMode}
					<wa-select
						appearance="filled"
						size="s"
						value={userSelectedTeam}
						onchange={(e) => (userSelectedTeam = e.target.value)}
						style="width: 216px;"
					>
						<wa-option value="ALL">All Teams</wa-option>
						{#each availableTeams as team}
							<wa-option value={String(team.id)}>{team.name}</wa-option>
						{/each}
					</wa-select>
				{/if}

				<wa-switch
					size="s"
					style="height: 38px; display: flex; align-items: center; justify-content: center;"
					checked={isCareerMode}
					onchange={(e) => (isCareerMode = e.target.checked)}
				>
					Career Stats
				</wa-switch>
			{/if}
		</div>
		</div>
		<wa-divider class="header-bottom-divider"></wa-divider>
	</div>

	{#snippet statcastSkeletonGrid(config, categories, pulsing)}
		{#each categories as category, i (category)}
			{#if i > 0}
				<wa-divider></wa-divider>
			{/if}
			<div class="statcast-grid">
				{#each config.filter((c) => c.category === category) as conf (conf.key)}
					<StatcastStatBarSkeleton label={conf.label} tooltipText={conf.description} {pulsing} />
				{/each}
			</div>
		{/each}
	{/snippet}

	<div class="tab-nav-layout">
		<div class="tab-nav-sticky">
			<div class="floating-headshot-slot" class:visible={isDesktop && showFloatingHeadshot}>
				<div class="floating-headshot">
					<img
						src="https://img.mlbstatic.com/mlb-photos/image/upload/d_default_profile.png/w_60,q_auto:best/v1/people/{page
							.params.id}/headshot/67/current"
						alt=""
						onerror={(e) => {
							e.target.src =
								'https://img.mlbstatic.com/mlb-photos/image/upload/w_60,d_people:generic:headshot:67:current.png/v1/people/generic/headshot/67/current';
						}}
					/>
				</div>
			</div>
			{#key isDesktop}
				<wa-tab-group placement={isDesktop ? 'start' : 'top'} onwa-tab-show={handleTabActivate}>
					<wa-tab panel="overview">Overview</wa-tab>
					<wa-tab panel="highlights">Videos</wa-tab>
					{#if activeSeasonStats && activeSeasonStats.atBats > 0}
						<wa-tab panel="batting">Batting</wa-tab>
					{/if}
					{#if activePitchingStats?.gamesPlayed > 0}
						<wa-tab panel="pitching">Pitching</wa-tab>
					{/if}
					<wa-tab panel="fielding">Fielding</wa-tab>
					<wa-tab panel="awards">Awards</wa-tab>
				</wa-tab-group>
			{/key}
		</div>

		<div class="tab-panel-sections">
			<wa-tab-panel name="overview" active={activeSection === 'overview'}>
				<div class="advanced-tab-panel">
					{#if !hideStatcast}
						<div class="horizontal-wrapper overview-header-row">
							{#if !isCareerMode}
								<h3>{userSelectedYear} Overview</h3>
							{:else}
								<h3>Career Overview</h3>
							{/if}
							{#if gamesLabel || overviewAwardBadges.length > 0 || (seasonInjuries && seasonInjuries.count > 0)}
								<wa-divider orientation="vertical" id="verticalDividers"></wa-divider>
							{/if}
							{#if gamesLabel}
								<wa-badge variant="neutral" appearance="outlined">{gamesLabel}</wa-badge>
							{/if}
							{#each overviewAwardBadges as award (award.id)}
								<wa-badge appearance="accent" variant="brand">{award.label}</wa-badge>
							{/each}
							{#if seasonInjuries && seasonInjuries.count > 0}
								<wa-tooltip for="injuryCountBadge">{injuryTooltipText}</wa-tooltip>
								<wa-badge
									id="injuryCountBadge"
									appearance="filled"
									size="l"
									variant={isInjuryOngoing ? 'danger' : 'neutral'}
								>
									{injuryBadgeLabel}
								</wa-badge>
							{/if}
						</div>
						<div class="overview-boxes-wrapper">
							{#if advancedStats.loading}
								{#if isCareerMode}
									<StatBoxSkeleton abbr="WAR" careerSeasonLength={1} />
									<StatBoxSkeleton abbr="WAR" progressContext={careerGamesPlayed || 'x'} />
									<StatBoxSkeleton abbr="OPS+" progressContext="x" />
									<StatBoxSkeleton abbr="ERA+" progressContext="x" />
								{:else}
									<StatBoxSkeleton abbr="WAR" careerSeasonLength={1} />
									<StatBoxSkeleton abbr="WAR" progressContext="x" rank={1} />
									<StatBoxSkeleton abbr="OPS+" progressContext="x" rank={1} />
									<StatBoxSkeleton abbr="ERA+" progressContext="x" rank={1} />
								{/if}
							{:else if isCareerMode}
								{@const careerBwarSeries = Object.entries(advancedStats.seasons || {})
									.map(([season, data]) => ({ season: Number(season), war: Number(data?.war?.value ?? data?.war) }))
									.filter((d) => Number.isFinite(d.season) && Number.isFinite(d.war))
									.sort((a, b) => a.season - b.season)}
								{@const careerSeasonKeys = careerBwarSeries.length
									? careerBwarSeries
									: [...new Set([...(hittingStatsBlock?.splits || []), ...(pitchingStatsBlock?.splits || [])]
										.map((s) => Number(s?.season))
										.filter((y) => Number.isFinite(y) && y > 0))]
										.sort((a, b) => a - b)
										.map((season) => ({ season, war: null }))}
								{@const precomputedCareerHwarSeries = precomputedHwar?.seasons
									? Object.entries(precomputedHwar.seasons)
										.map(([season, data]) => ({ season: Number(season), war: Number(data?.value) }))
										.filter((d) => Number.isFinite(d.season) && Number.isFinite(d.war))
										.sort((a, b) => a.season - b.season)
									: []}
								{@const careerHwarSeries = isStatcastEraCareer
									? (precomputedCareerHwarSeries.length
										? precomputedCareerHwarSeries
										: careerSeasonKeys
											.map((d) => {
												const seasonKey = String(d.season);
												const batting = hittingStatsBlock?.splits?.find((s) => String(s.season) === seasonKey && (!s.team || !String(s.team?.name || '').toLowerCase().includes('teams')))?.stat
													?? hittingStatsBlock?.splits?.find((s) => String(s.season) === seasonKey)?.stat;
												const pitching = pitchingStatsBlock?.splits?.find((s) => String(s.season) === seasonKey && (!s.team || !String(s.team?.name || '').toLowerCase().includes('teams')))?.stat
													?? pitchingStatsBlock?.splits?.find((s) => String(s.season) === seasonKey)?.stat;
												const fieldingSplits = fieldingStatsBlock?.splits?.filter((s) => String(s.season) === seasonKey) || [];
												const seasonLeague = getLeagueContext(d.season);
												let value = 0;
												let has = false;

												if (pitching?.inningsPitched && inningsToDecimal(pitching.inningsPitched) > 0) {
													const p = computePitcherHwar(pitching, seasonLeague);
													if (p?.hwar != null) { value += p.hwar; has = true; }
												}

												if (batting?.plateAppearances > 0) {
													const pos = deriveFieldingPosition(playerProfile?.primaryPosition?.abbreviation, fieldingSplits, { season: seasonKey, isCareerMode: false, gamesPlayed: batting.gamesPlayed });
													const gamesByPos = computeGamesByPosition(fieldingSplits, { season: seasonKey, isCareerMode: false }).gamesByPosition;
													const battingRuns = computeWobaBattingRuns(batting, seasonLeague);
													if (typeof battingRuns === 'number') {
														const h = computeHitterHwar({
															battingRuns,
															baserunningRuns: 0,
															fieldingRuns: 0,
															plateAppearances: batting.plateAppearances,
															gamesPlayed: batting.gamesPlayed,
															position: pos,
															gamesByPosition: gamesByPos
														}, seasonLeague);
														if (h != null) { value += h; has = true; }
													}
												}

												return { season: d.season, war: has ? Number(value.toFixed(1)) : null };
											})
											.filter((d) => d.war != null))
									: []}
								{@const careerWarSeries = isStatcastEraCareer && careerHwarSeries.length ? careerHwarSeries : careerBwarSeries}
								{@const careerWarLabel = isStatcastEraCareer && careerHwarSeries.length ? 'hWAR' : 'bWAR'}
								<StatBox
									label={careerWarTotal.label}
									abbr={careerWarTotal.abbr}
									careerSeasonLength={Object.keys(advancedStats.seasons).length}
									percentile={careerWarTotal.percentile}
									rank={careerWarTotal.rank}
									rankHref={careerWarTotal.rankHref}
									isRetired={advancedStats.isRetired}
									tooltipText={careerWarTotal.tooltipText}
								/>
								<StatBox
									label={careerRateWar.label}
									abbr={careerRateWar.abbr}
									useSeasonWarScale
									progressContext={careerGamesPlayed}
									percentile={careerRateWar.percentile}
									isRetired={advancedStats.isRetired}
									tooltipText={careerRateWar.tooltipText}
								/>
								<!-- {#if careerWarSeries.length > 0}
									<div class="career-war-chart">
										<LineChart
											labels={careerWarSeries.map((d) => String(d.season))}
											series={[{ label: careerWarLabel, data: careerWarSeries.map((d) => d.war), color: 'var(--wa-color-brand-fill-loud)' }]}
											title="WAR by season"
											description={careerWarLabel === 'hWAR' ? 'Career season-by-season hWAR' : 'Career season-by-season bWAR'}
											yLabel="WAR"
											xLabel="Season"
											height={280}
										/>
									</div>
								{/if} -->
							{:else}
								{const currentYear = new Date().getFullYear()}
								<StatBox
									label="{userSelectedYear} bWAR"
									abbr="WAR"
									progressContext={playerProfile?.primaryPosition?.abbreviation === 'P'
										? `${activePitchingStats?.gamesPlayed ?? 0} G`
										: `${activeSeasonStats?.gamesPlayed ?? 0} G`}
									percentile={advancedStats.currentSeasonWar}
									rank={advancedStats.currentSeasonWarRank
										? `#${advancedStats.currentSeasonWarRank}`
										: null}
									rankHref={rankLink(
										playerProfile?.primaryPosition?.abbreviation === 'P' ? 'pitching' : 'hitting',
										'war'
									)}
									isRetired={advancedStats.isRetired}
									tooltipText="The total estimated wins a player added to their teams over a baseline replacement-level player throughout the selected season. 2.0+ is a solid starter, 5.0+ is an All-Star, and 8.0+ is an MVP-caliber performance. This stat is additive over the year. The percentage value is how far into the MLB season we are."
								/>

								{#if seasonHwar != null && userSelectedYear > 2014}
									<StatBox
										label="{userSelectedYear} hWAR"
										abbr="hWAR"
										progressContext={playerProfile?.primaryPosition?.abbreviation === 'P'
											? `${activePitchingStats?.gamesPlayed ?? 0} G`
											: `${activeSeasonStats?.gamesPlayed ?? 0} G`}
										percentile={Number(seasonHwar).toFixed(1)}
										rank={seasonHwarRank ? `#${seasonHwarRank}` : null}
										rankHref={rankLink(
											playerProfile?.primaryPosition?.abbreviation === 'P' ? 'pitching' : 'hitting',
											'hwar'
										)}
										isRetired={advancedStats.isRetired}
										tooltipText="The total estimated wins a player added to their teams over a baseline replacement-level player throughout the selected season. Batters: wOBA-based batting runs (wRAA) plus Statcast baserunning and fielding, then positional and replacement adjustments. Pitchers: built from FIP. Two-way players combine both. Precomputed (same formula) for 2015+; falls back to live calc when missing. 2.0+ is a solid starter, 5.0+ is an All-Star, 8.0+ is MVP-caliber."
									/>
								{/if}
							{/if}

							<StatBox
								label={isCareerMode ? 'Career OPS+' : `${userSelectedYear} OPS+`}
								abbr="OPS+"
								percentile={isCareerMode
									? advancedStats.careerOpsPlus
									: advancedStats.currentSeasonOpsPlus}
								{...!isCareerMode && advancedStats.currentSeasonOpsPlusRank !== 'N/A'
									? { rank: `#${advancedStats.currentSeasonOpsPlusRank}` }
									: {}}
								rankHref={!isCareerMode ? rankLink('hitting', 'opsPlus') : ''}
								isRetired={advancedStats.isRetired}
								progressContext={activeSeasonStats?.atBats}
								tooltipText={isCareerMode
									? 'Park-adjusted offensive production over their career. 100 is league average; a 150 score means the hitter was 50% better than the rest of the league.'
									: 'Park-adjusted offensive production for this season. 100 is league average; a 150 score means the hitter was 50% better than the rest of the league.'}
							/>

							<StatBox
								label={isCareerMode ? 'Career ERA+' : `${userSelectedYear} ERA+`}
								abbr="ERA+"
								percentile={isCareerMode
									? advancedStats.careerEraPlus
									: advancedStats.currentSeasonEraPlus}
								rank={!isCareerMode && advancedStats.currentSeasonEraPlusRank !== 'N/A'
									? `#${advancedStats.currentSeasonEraPlusRank}`
									: undefined}
								rankHref={!isCareerMode ? rankLink('pitching', 'eraPlus') : ''}
								isRetired={advancedStats.isRetired}
								progressContext={activePitchingStats?.inningsPitched}
								tooltipText={isCareerMode
									? 'Park and league-adjusted pitching efficiency for their career. 100 is perfectly average; higher numbers are better (e.g., 125 means 25% better at preventing runs).'
									: 'Park and league-adjusted pitching efficiency for this season. 100 is perfectly average; higher numbers are better (e.g., 125 means 25% better at preventing runs).'}
							/>

							{#if pitcherAdvanced && activePitchingStats?.inningsPitched > 9}
								{@const eraDisplay =
									activePitchingStats?.era != null
										? (typeof activePitchingStats.era === 'number'
												? activePitchingStats.era
												: parseFloat(activePitchingStats.era)
											).toFixed(2)
										: 'N/A'}
								<StatBoxStandardDual
									label="ERA"
									abbr="ERA"
									stat={eraDisplay}
									label2="FIP"
									abbr2="FIP"
									stat2={pitcherAdvanced.fip.toFixed(2)}
									tooltipText="ERA measures actual runs allowed per nine innings, while FIP estimates the runs a pitcher 'should' have allowed based only on events they control (strikeouts, walks, hit-by-pitches, home runs). A large gap between them hints at good or bad luck. Lower is better for both."
									rank={pitchingRanks?.['era']}
									rankHref={rankLink('pitching', 'era')}
								/>
							{/if}

							{#if activeSeasonStats && activeSeasonStats?.plateAppearances > 19}
								{@const avgDisplay =
									activeSeasonStats.avg != null
										? (typeof activeSeasonStats.avg === 'number'
												? activeSeasonStats.avg
												: parseFloat(activeSeasonStats.avg)
											)
												.toFixed(3)
												.replace(/^0/, '')
										: 'N/A'}
								{@const opsDisplay =
									activeSeasonStats.ops != null
										? (typeof activeSeasonStats.ops === 'number'
												? activeSeasonStats.ops
												: parseFloat(activeSeasonStats.ops)
											)
												.toFixed(3)
												.replace(/^0/, '')
										: 'N/A'}
								<StatBoxStandardDual
									label="AVG"
									abbr="AVG"
									stat={avgDisplay}
									label2="OPS"
									abbr2="OPS"
									stat2={opsDisplay}
									tooltipText="Batting Average measures how often a batter gets a hit per at-bat (H / AB). OPS combines On-Base Percentage and Slugging Percentage into one number that captures both contact and power. Both are standard measures of offensive production."
									rank={battingRanks?.['avg']}
									rankHref={rankLink('hitting', 'avg')}
									rank2={battingRanks?.['ops']}
									rank2Href={rankLink('hitting', 'ops')}
								/>
							{/if}
						</div>
					{/if}
					{#if !hideStatcast && (isBattingPercentileStatsLoading || battingStatcast?.runValues?.runs_all !== undefined || battingStatcast?.baserunningRunValues?.runs_all !== undefined || battingStatcast?.pitcherRunValues?.runs_all !== undefined || battingStatcast?.fieldingRunValues?.total_runs !== undefined || battingStatcast?.percentiles?.sprint_speed != null || battingStatcast?.percentiles?.arm_strength != null)}
						<wa-divider></wa-divider>
						<div class="horizontal-wrapper">
							<h3>
							{isCareerMode
								? isPitcherProfile
									? `${PITCHER_GAMES_PER_SEASON} Game Avg`
									: '162 Game Avg'
								: `${userSelectedYear} Tools`}
						</h3>
						</div>

						<div class="statcast-grid">
							{#if isBattingPercentileStatsLoading}
								<StatcastStatBarSkeleton label="Batting Run Value" />
								<StatcastStatBarSkeleton label="Pitching Run Value" />
								<StatcastStatBarSkeleton label="Fielding Run Value" />
								<StatcastStatBarSkeleton label="Baserunning Run Value" />
								<StatcastStatBarSkeleton label="Sprint Speed" />
								<StatcastStatBarSkeleton label="Arm Strength" />
							{:else}
								{#if battingStatcast.runValues && activeSeasonStats?.plateAppearances > 19}
									<StatcastStatBar
										label="Batting Run Value"
										stat={battingStatcast.runValues?.runs_all}
										percentile={battingStatcast.percentiles?.bat_run_val}
										decimals={1}
										runValue={true}
										badgeHref={savantRankLink('hitting', 'bat_run_val')}
										tooltipText="Total run value contributed across all batting outcomes according to statcast data."
									/>
								{/if}

								{#if battingStatcast.pitcherRunValues && activePitchingStats?.inningsPitched > 9}
									<StatcastStatBar
										label="Pitching Run Value"
										stat={battingStatcast.pitcherRunValues?.runs_all}
										percentile={battingStatcast.pitcherPercentiles?.pitch_run_val}
										decimals={1}
										runValue={true}
										badgeHref={savantRankLink('pitching', 'pitch_run_val')}
										tooltipText="Total run value contributed across all pitching outcomes according to statcast data."
									/>
								{/if}

								{#if battingStatcast.fieldingRunValues}
									<StatcastStatBar
										label="Fielding Run Value"
										stat={battingStatcast.fieldingRunValues?.total_runs}
										percentile={battingStatcast.percentiles?.total_runs}
										decimals={1}
										runValue={true}
										badgeHref={savantRankLink('hitting', 'field_total_runs')}
										tooltipText="Total run value contributed across all fielding outcomes according to statcast data."
									/>
								{/if}

								{#if battingStatcast.baserunningRunValues}
									<StatcastStatBar
										label="Baserunning Run Value"
										stat={battingStatcast.baserunningRunValues?.runner_runs_tot}
										percentile={battingStatcast.percentiles?.base_run_val}
										decimals={1}
										runValue={true}
										badgeHref={savantRankLink('hitting', 'base_run_val')}
										tooltipText="Total run value contributed across all baserunning outcomes according to statcast data."
									/>
								{/if}
							{/if}

							{#if !isBattingPercentileStatsLoading && battingStatcast?.percentiles?.sprint_speed != null}
								{@const sprintConf = battingStatConfig.find((c) => c.key === 'sprint_speed')}
								{@const sbPercentile = battingStatcast.percentiles?.sprint_speed}
								{@const sbStat = sprintConf.getValue(battingStatcast)}
								<StatcastStatBar
									label={sprintConf.label}
									stat={sbStat ?? sbPercentile}
									percentile={sbPercentile}
									decimals={0}
									invertColor={false}
									tooltipText={sprintConf.description}
									simple={true}
									runValue={sprintConf.runValue ?? false}
								/>
							{/if}

							{#if !isBattingPercentileStatsLoading && battingStatcast?.percentiles?.arm_strength != null}
								{@const armConf = fieldingStatcastConfig.find((c) => c.key === 'arm_overall')}
								{@const armPercentile = battingStatcast.percentiles?.arm_strength}
								<StatcastStatBar
									label={armConf.label}
									stat={armPercentile}
									percentile={armPercentile}
									decimals={0}
									simple={true}
									tooltipText={armConf.description}
								/>
							{/if}
						</div>
					{/if}

					{#if !isCareerMode && isDateFilterActive}
						<div class="horizontal-wrapper">
							<h3>Last {selectedRangeLabel}</h3>
						</div>
					{:else if !isCareerMode && selectedGameType !== 'R'}
						<wa-divider></wa-divider>
						<div class="horizontal-wrapper">
							<h3>{userSelectedYear} {gameTypeLabel}</h3>
						</div>
					{:else if !isCareerMode}
						<wa-divider></wa-divider>
						<div class="horizontal-wrapper">
							<h3>{userSelectedYear} Basics</h3>
						</div>
					{:else}
						<wa-divider></wa-divider>
						<div class="horizontal-wrapper">
							<h3>Career Basics</h3>
						</div>
					{/if}

					<!-- BASIC STATS BLOCK -->

					<div class="basics-section">
						{#if activeSeasonStats && activeSeasonStats.atBats > 3}
							<div class="basics-heading-row">
								<h4 class="basics-heading">Batting</h4>
								<div class="basics-sample">
									{#each battingSampleBadges as badge}
										<wa-badge appearance="outlined" variant="neutral"
											>{badge.value} {badge.label}</wa-badge
										>
									{/each}
								</div>
							</div>
							<div class="basics-group">
								<StatBoxStandardQuad
									label1={battingConfigMap.avg.label}
									abbr1={battingConfigMap.avg.abbr}
									stat1={formatBattingStat('avg', activeSeasonStats.avg)}
									tooltip1={battingConfigMap.avg.description}
									label2={battingConfigMap.obp.label}
									abbr2={battingConfigMap.obp.abbr}
									stat2={formatBattingStat('obp', activeSeasonStats.obp)}
									tooltip2={battingConfigMap.obp.description}
									label3={battingConfigMap.slg.label}
									abbr3={battingConfigMap.slg.abbr}
									stat3={formatBattingStat('slg', activeSeasonStats.slg)}
									tooltip3={battingConfigMap.slg.description}
									label4={battingConfigMap.ops.label}
									abbr4={battingConfigMap.ops.abbr}
									stat4={formatBattingStat('ops', activeSeasonStats.ops)}
									tooltip4={battingConfigMap.ops.description}
									rank1={battingRanks?.['avg']}
									rank1Href={rankLink('hitting', 'avg')}
									rank2={battingRanks?.['obp']}
									rank2Href={rankLink('hitting', 'obp')}
									rank3={battingRanks?.['slg']}
									rank3Href={rankLink('hitting', 'slg')}
									rank4={battingRanks?.['ops']}
									rank4Href={rankLink('hitting', 'ops')}
								/>

								<StatBoxStandardQuad
									label1={battingConfigMap.doubles.label}
									abbr1={battingConfigMap.doubles.abbr}
									stat1={formatBattingStat('doubles', activeSeasonStats.doubles)}
									tooltip1={battingConfigMap.doubles.description}
									label2={battingConfigMap.triples.label}
									abbr2={battingConfigMap.triples.abbr}
									stat2={formatBattingStat('triples', activeSeasonStats.triples)}
									tooltip2={battingConfigMap.triples.description}
									label3={battingConfigMap.homeRuns.label}
									abbr3={battingConfigMap.homeRuns.abbr}
									stat3={formatBattingStat('homeRuns', activeSeasonStats.homeRuns)}
									tooltip3={battingConfigMap.homeRuns.description}
									label4={battingConfigMap.rbi.label}
									abbr4={battingConfigMap.rbi.abbr}
									stat4={formatBattingStat('rbi', activeSeasonStats.rbi)}
									tooltip4={battingConfigMap.rbi.description}
									rank1={battingRanks?.['doubles']}
									rank1Href={rankLink('hitting', 'doubles')}
									rank2={battingRanks?.['triples']}
									rank2Href={rankLink('hitting', 'triples')}
									rank3={battingRanks?.['homeRuns']}
									rank3Href={rankLink('hitting', 'homeRuns')}
									rank4={battingRanks?.['rbi']}
									rank4Href={rankLink('hitting', 'rbi')}
								/>
							</div>
						{/if}

						{#if activePitchingStats?.inningsPitched > 1}
							<div class="basics-heading-row">
								<h4 class="basics-heading">Pitching</h4>
								<div class="basics-sample">
									{#each pitchingSampleBadges as badge}
										<wa-badge appearance="outlined" variant="neutral"
											>{badge.value} {badge.label}</wa-badge
										>
									{/each}
								</div>
							</div>
							<div class="basics-group">
								<StatBoxStandardQuad
									label1={pitchingConfigMap.era.label}
									abbr1={pitchingConfigMap.era.abbr}
									stat1={formatPitchingStat('era', activePitchingStats?.era)}
									tooltip1={pitchingConfigMap.era.description}
									label2="FIP"
									abbr2="FIP"
									stat2={formatPitchingStat('fip', pitcherAdvanced?.fip)}
									tooltip2="ERA measures actual runs allowed per nine innings, while FIP estimates the runs a pitcher 'should' have allowed based only on events they control (strikeouts, walks, hit-by-pitches, home runs). A large gap between them hints at good or bad luck. Lower is better for both."
									label3={pitchingConfigMap.ops.label}
									abbr3={pitchingConfigMap.ops.abbr}
									stat3={formatPitchingStat('ops', activePitchingStats?.ops)}
									tooltip3={pitchingConfigMap.ops.description}
									label4={pitchingConfigMap.whip.label}
									abbr4={pitchingConfigMap.whip.abbr}
									stat4={formatPitchingStat('whip', activePitchingStats?.whip)}
									tooltip4={pitchingConfigMap.whip.description}
									rank1={pitchingRanks?.['era']}
									rank1Href={rankLink('pitching', 'era')}
									rank3={pitchingRanks?.['ops']}
									rank3Href={rankLink('pitching', 'ops')}
									rank4={pitchingRanks?.['whip']}
									rank4Href={rankLink('pitching', 'whip')}
								/>

								<StatBoxStandardQuad
									label1={pitchingConfigMap.strikeoutsPer9Inn.label}
									abbr1={pitchingConfigMap.strikeoutsPer9Inn.abbr}
									stat1={formatPitchingStat(
										'strikeoutsPer9Inn',
										activePitchingStats?.strikeoutsPer9Inn
									)}
									tooltip1={pitchingConfigMap.strikeoutsPer9Inn.description}
									label2={pitchingConfigMap.walksPer9Inn.label}
									abbr2={pitchingConfigMap.walksPer9Inn.abbr}
									stat2={formatPitchingStat('walksPer9Inn', activePitchingStats?.walksPer9Inn)}
									tooltip2={pitchingConfigMap.walksPer9Inn.description}
									label3={pitchingConfigMap.strikeOuts.label}
									abbr3={pitchingConfigMap.strikeOuts.abbr}
									stat3={formatPitchingStat('strikeOuts', activePitchingStats?.strikeOuts)}
									tooltip3={pitchingConfigMap.strikeOuts.description}
									label4={pitchingConfigMap.earnedRuns.label}
									abbr4={pitchingConfigMap.earnedRuns.abbr}
									stat4={formatPitchingStat('earnedRuns', activePitchingStats?.earnedRuns)}
									tooltip4={pitchingConfigMap.earnedRuns.description}
									rank1={pitchingRanks?.['strikeoutsPer9Inn']}
									rank1Href={rankLink('pitching', 'strikeoutsPer9Inn')}
									rank2={pitchingRanks?.['walksPer9Inn']}
									rank2Href={rankLink('pitching', 'walksPer9Inn')}
									rank3={pitchingRanks?.['strikeOuts']}
									rank3Href={rankLink('pitching', 'strikeOuts')}
									rank4={pitchingRanks?.['earnedRuns']}
									rank4Href={rankLink('pitching', 'earnedRuns')}
								/>
							</div>
						{/if}
					</div>
				</div>

				{#if !isCareerMode}
					<div class="recent-performances-section">
						<div class="recent-performances-header">
							<h3>{recentPerformancesLabel}</h3>
							<div class="recent-performances-pager">
								<ArrowButton direction="prev" disabled={gamePage <= 1} onclick={goPrevGamePage} />
								<span class="pager-label">{gameLogPagerLabel}</span>
								<ArrowButton
									direction="next"
									disabled={gameLogNextDisabled}
									onclick={goNextGamePage}
								/>
							</div>
						</div>

						{#if isGameLogLoading && !gameLogGames}
							<div class="recent-performances-grid">
								{#each Array(GAMES_PER_PAGE) as _}
									<div class="recent-performance-skeleton">
										<wa-skeleton effect="sheen"></wa-skeleton>
										<wa-skeleton effect="sheen"></wa-skeleton>
										<wa-skeleton effect="sheen"></wa-skeleton>
									</div>
								{/each}
							</div>
						{:else if gameLogGames && pagedGameLog.length > 0}
							<div class="recent-performances-grid">
								{#each pagedGameLog as game}
									<RecentPerformance {game} />
								{/each}
							</div>
						{:else}
							<span class="empty-state">{noGameLogText}</span>
						{/if}
					</div>
				{/if}
			</wa-tab-panel>

			<wa-tab-panel name="highlights" active={activeSection === 'highlights'}>
				<div class="highlights-panel">
					<div class="horizontal-wrapper">
						<h3>
							{isCareerMode ? 'Latest Highlights' : `${userSelectedYear} Highlights`}
						</h3>
					</div>

					{#if highlightsLoading && highlights.length === 0}
						<div class="video-grid" aria-busy="true">
							{#each Array(6) as _}
								<div class="video-skeleton">
									<wa-skeleton effect="sheen"></wa-skeleton>
									<wa-skeleton effect="sheen"></wa-skeleton>
								</div>
							{/each}
						</div>
					{:else if highlightsError}
						<div class="highlights-message">
							<p>{highlightsError}</p>
							<wa-button size="s" variant="neutral" appearance="outlined" onclick={retryHighlights}>
								Try again
							</wa-button>
						</div>
					{:else if highlights.length === 0}
						<p class="highlights-message">
							No highlights found for this player{isCareerMode ? '' : ` in ${userSelectedYear}`}.
						</p>
					{:else}
						<div class="video-grid">
							{#each highlights as video (video.id)}
								<figure class="video-card">
									<button
										type="button"
										class="video-thumb"
										onclick={(event) => openHighlight(video, event.currentTarget)}
										aria-label={`Play ${video.title}`}
									>
										{#if video.thumbnail}
											<img class="video-thumb-image" src={video.thumbnail} alt="" loading="lazy" />
										{/if}
										<span class="video-thumb-play" aria-hidden="true">
											<wa-icon name="play"></wa-icon>
										</span>
									</button>
									<figcaption>
										<p class="video-title">{video.title}</p>
										<div class="video-meta">
											<span>{video.dateLabel}</span>
											{#if video.durationLabel}
												<wa-divider orientation="vertical"></wa-divider>
												<span>{video.durationLabel}</span>
											{/if}
										</div>
									</figcaption>
								</figure>
							{/each}
						</div>

						{#if highlightsHasMore}
							<div class="highlights-footer">
								<wa-button
									variant="neutral"
									appearance="outlined"
									loading={highlightsLoading}
									onclick={loadMoreHighlights}
								>
									Load more highlights
								</wa-button>
							</div>
						{/if}
					{/if}
				</div>
			</wa-tab-panel>

			<wa-tab-panel name="batting" active={activeSection === 'batting'}>
				<wa-tooltip for="battingExplanation">
					93 would mean a player is in the top 7 percent of MLB players in that category. 50 is
					always going to be the league average.
				</wa-tooltip>
				<div class="horizontal-wrapper">
					{#if !isCareerMode}
						<h3 id="pitchingExplanation" class="help-trigger">Advanced Batting</h3>
					{:else}
						<h3 id="pitchingExplanation" class="help-trigger">162 Game Average</h3>
					{/if}
					<wa-divider orientation="vertical" id="verticalDividers"></wa-divider>
					<wa-badge variant="brand" appearance="accent">Higher number is better</wa-badge>
				</div>

				{#if isBattingPercentileStatsLoading}
					{@render statcastSkeletonGrid(
						battingStatConfig,
						['expected', 'complete', 'discipline'],
						true
					)}
				{:else if battingStatcast && hasBattingStatcast}
					<div class="statcast-grid">
						{#each battingStatConfig.filter((c) => c.category === 'expected') as conf (conf.key)}
							{@const percentileVal = battingStatcast.percentiles?.[conf.percentileKey ?? conf.key]}
							{@const statVal = conf.getValue(battingStatcast)}

							{#if percentileVal !== undefined && percentileVal !== null}
								<StatcastStatBar
									label={conf.label}
									stat={statVal ?? percentileVal}
									percentile={percentileVal}
									decimals={conf.decimals ?? 1}
									invertColor={false}
									tooltipText={conf.description}
									simple={conf.simple}
									runValue={conf.runValue ?? false}
								/>
							{:else}
								<StatcastStatBarSkeleton label={conf.label} tooltipText={conf.description} />
							{/if}
						{/each}
					</div>
					<wa-divider></wa-divider>
					<div class="statcast-grid">
						{#each battingStatConfig.filter((c) => c.category === 'complete') as conf (conf.key)}
							{@const percentileVal = battingStatcast.percentiles?.[conf.percentileKey ?? conf.key]}
							{@const statVal = conf.getValue(battingStatcast)}

							{#if percentileVal !== undefined && percentileVal !== null}
								<StatcastStatBar
									label={conf.label}
									stat={statVal ?? percentileVal}
									percentile={percentileVal}
									decimals={conf.decimals ?? 1}
									invertColor={false}
									tooltipText={conf.description}
									simple={false}
									runValue={conf.runValue ?? false}
								/>
							{:else}
								<StatcastStatBarSkeleton label={conf.label} tooltipText={conf.description} />
							{/if}
						{/each}
					</div>
					<wa-divider></wa-divider>
					<div class="statcast-grid">
						{#each battingStatConfig.filter((c) => c.category === 'discipline') as conf (conf.key)}
							{@const percentileVal = battingStatcast.percentiles?.[conf.percentileKey ?? conf.key]}
							{@const statVal = conf.getValue(battingStatcast)}

							{#if percentileVal !== undefined && percentileVal !== null}
								<StatcastStatBar
									label={conf.label}
									stat={statVal ?? percentileVal}
									percentile={percentileVal}
									decimals={0}
									invertColor={false}
									tooltipText={conf.description}
									simple={true}
									runValue={conf.runValue ?? false}
								/>
							{:else}
								<StatcastStatBarSkeleton label={conf.label} tooltipText={conf.description} />
							{/if}
						{/each}
					</div>
					<wa-divider></wa-divider>
					<div class="statcast-grid">
						{#each battingStatConfig.filter((c) => c.category === 'running') as conf (conf.key)}
							{@const percentileVal = battingStatcast.percentiles?.[conf.percentileKey ?? conf.key]}
							{@const statVal = conf.getValue(battingStatcast)}

							{#if percentileVal !== undefined && percentileVal !== null}
								<StatcastStatBar
									label={conf.label}
									stat={statVal ?? percentileVal}
									percentile={percentileVal}
									decimals={0}
									invertColor={false}
									tooltipText={conf.description}
									simple={true}
									runValue={conf.runValue ?? false}
								/>
							{:else}
								<StatcastStatBarSkeleton label={conf.label} tooltipText={conf.description} />
							{/if}
						{/each}
					</div>
				{:else}
					{@render statcastSkeletonGrid(
						battingStatConfig,
						['expected', 'complete', 'discipline', 'running'],
						false
					)}
				{/if}

				<wa-divider class="section-divider"></wa-divider>

				<div class="horizontal-wrapper">
					{#if !isCareerMode && selectedGameType !== 'R'}
						<h3 id="battingExplanationStandard">
							{userSelectedYear}
							{gameTypeLabel} Batting
						</h3>
					{:else if !isCareerMode && !isDateFilterActive}
						<h3 id="battingExplanationStandard">
							{userSelectedYear} Batting
						</h3>
					{:else if isDateFilterActive}
						<h3 id="battingExplanationStandard">
							Last {selectedRangeLabel} Batting
						</h3>
					{:else}
						<h3 id="battingExplanationStandard">Career Batting</h3>
					{/if}
				</div>

				{#if activeSeasonStats && activeSeasonStats.atBats > 0}
					<div class="stats-grid-container">
						<div class="stats-column">
							<div class="category-heading-wrapper">
								<h4 class="category-heading">Standard</h4>
							</div>
							<div class="wa-stack" style="gap: 0px">
								{#each standardBattingConfig.filter((s) => s.category === 'standard') as stat}
									{@const rawValue = activeSeasonStats?.[stat.key]}
									{#if rawValue !== undefined && rawValue !== null}
										{@const formattedValue = ['avg', 'obp', 'slg', 'ops'].includes(stat.key)
											? (typeof rawValue === 'number' ? rawValue : parseFloat(rawValue))
													.toFixed(3)
													.replace(/^0/, '')
											: rawValue}
										<div id="stat-pill-{stat.key}">
											<StatPill
												label={stat.label}
												abbr={stat.abbr}
												percentile={formattedValue}
												tooltipText={stat.description}
												rank={battingRanks?.[stat.key]}
												rankHref={rankLink('hitting', stat.key)}
											/>
										</div>
									{:else}
										<StatPill label={stat.label} abbr={stat.abbr} percentile="-.--" />
									{/if}
								{/each}
							</div>
						</div>
						<wa-divider orientation="vertical" class="grid-desktop-divider"></wa-divider>
						<div class="stats-column">
							<div class="category-heading-wrapper">
								<h4 class="category-heading">Counting</h4>
							</div>
							<div class="wa-stack" style="gap: 0px">
								{#each standardBattingConfig.filter((s) => s.category === 'counting') as stat}
									{#if activeSeasonStats?.[stat.key] !== undefined && activeSeasonStats?.[stat.key] !== null}
										<StatPill
											abbr={stat.abbr}
											label={stat.label}
											percentile={activeSeasonStats[stat.key]}
											tooltipText={stat.description}
											rank={battingRanks?.[stat.key]}
											rankHref={rankLink('hitting', stat.key)}
										/>
									{:else}
										<StatPill label={stat.label} abbr={stat.abbr} percentile="N/A" />
									{/if}
								{/each}
							</div>
						</div>
						<wa-divider orientation="vertical" class="grid-desktop-divider"></wa-divider>
						<div class="stats-column">
							<div class="category-heading-wrapper">
								<h4 class="category-heading">Situational</h4>
							</div>
							<div class="wa-stack" style="gap: 0px">
								{#each standardBattingConfig.filter((s) => s.category === 'situational') as stat}
									{#if activeSeasonStats?.[stat.key] !== undefined && activeSeasonStats?.[stat.key] !== null}
										<StatPill
											abbr={stat.abbr}
											label={stat.label}
											percentile={activeSeasonStats[stat.key]}
											tooltipText={stat.description}
											rank={battingRanks?.[stat.key]}
											rankHref={rankLink('hitting', stat.key)}
										/>
									{:else}
										<StatPill label={stat.label} abbr={stat.abbr} percentile="N/A" />
									{/if}
								{/each}
							</div>
						</div>
					</div>
				{:else}
					<p>No hitting records found for this player.</p>
				{/if}
			</wa-tab-panel>

			<wa-tab-panel name="pitching" active={activeSection === 'pitching'}>
				<wa-tooltip for="pitchingExplanation">
					93 would mean a player is in the top 7 percent of MLB players in that category. 50 is
					always going to be the league average.
				</wa-tooltip>
				<div class="horizontal-wrapper">
					{#if !isCareerMode}
						<h3 id="pitchingExplanation" class="help-trigger">Advanced Pitching</h3>
					{:else}
						<h3 id="pitchingExplanation" class="help-trigger">
							{isPitcherProfile
								? `${PITCHER_GAMES_PER_SEASON} Game Average`
								: '162 Game Average'}
						</h3>
					{/if}
					<wa-divider orientation="vertical" id="verticalDividers"></wa-divider>
					<wa-badge variant="brand" appearance="accent">Higher percentile is better</wa-badge>
				</div>

				{#if isPitchingPercentileStatsLoading}
					{@render statcastSkeletonGrid(
						pitchingStatsConfig,
						['expected', 'discipline', 'quality_of_contact', 'pitch_metrics', 'run_value'],
						true
					)}
				{:else if pitchingStatcast && hasPitcherPercentiles}
					<div class="statcast-grid">
						{#each pitchingStatsConfig.filter((c) => c.category === 'expected') as conf (conf.key)}
							{@const percentileVal =
								pitchingStatcast.pitcherPercentiles?.[conf.percentileKey ?? conf.key]}
							{@const statVal = conf.getValue(pitchingStatcast)}

							{#if percentileVal !== undefined && percentileVal !== null}
								<StatcastStatBar
									label={conf.label}
									stat={statVal ?? percentileVal}
									percentile={percentileVal}
									decimals={conf.decimals ?? 1}
									invertColor={false}
									tooltipText={conf.description}
									simple={conf.simple}
									runValue={conf.runValue ?? false}
								/>
							{:else}
								<StatcastStatBarSkeleton label={conf.label} tooltipText={conf.description} />
							{/if}
						{/each}
					</div>
					<wa-divider></wa-divider>
					<div class="statcast-grid">
						{#each pitchingStatsConfig.filter((c) => c.category === 'discipline') as conf (conf.key)}
							{@const percentileVal =
								pitchingStatcast.pitcherPercentiles?.[conf.percentileKey ?? conf.key]}
							{@const statVal = conf.getValue(pitchingStatcast)}

							{#if percentileVal !== undefined && percentileVal !== null}
								<StatcastStatBar
									label={conf.label}
									stat={statVal ?? percentileVal}
									percentile={percentileVal}
									decimals={0}
									invertColor={false}
									tooltipText={conf.description}
									simple={true}
									runValue={conf.runValue ?? false}
								/>
							{:else}
								<StatcastStatBarSkeleton label={conf.label} tooltipText={conf.description} />
							{/if}
						{/each}
					</div>
					<wa-divider></wa-divider>
					<div class="statcast-grid">
						{#each pitchingStatsConfig.filter((c) => c.category === 'quality_of_contact') as conf (conf.key)}
							{@const percentileVal =
								pitchingStatcast.pitcherPercentiles?.[conf.percentileKey ?? conf.key]}
							{@const statVal = conf.getValue(pitchingStatcast)}

							{#if percentileVal !== undefined && percentileVal !== null}
								<StatcastStatBar
									label={conf.label}
									stat={statVal ?? percentileVal}
									percentile={percentileVal}
									decimals={conf.decimals ?? 1}
									invertColor={false}
									tooltipText={conf.description}
									simple={false}
									runValue={conf.runValue ?? false}
								/>
							{:else}
								<StatcastStatBarSkeleton label={conf.label} tooltipText={conf.description} />
							{/if}
						{/each}
					</div>
					<wa-divider></wa-divider>
					<div class="statcast-grid">
						{#each pitchingStatsConfig.filter((c) => c.category === 'pitch_metrics') as conf (conf.key)}
							{@const percentileVal =
								pitchingStatcast.pitcherPercentiles?.[conf.percentileKey ?? conf.key]}
							{@const statVal = conf.getValue(pitchingStatcast)}

							{#if percentileVal !== undefined && percentileVal !== null}
								<StatcastStatBar
									label={conf.label}
									stat={statVal ?? percentileVal}
									percentile={percentileVal}
									decimals={0}
									invertColor={false}
									tooltipText={conf.description}
									simple={true}
									runValue={conf.runValue ?? false}
								/>
							{:else}
								<StatcastStatBarSkeleton label={conf.label} tooltipText={conf.description} />
							{/if}
						{/each}
					</div>
				{:else}
					{@render statcastSkeletonGrid(
						pitchingStatsConfig,
						['expected', 'discipline', 'quality_of_contact', 'pitch_metrics', 'run_value'],
						false
					)}
				{/if}
				<wa-divider class="section-divider"></wa-divider>
				<div class="horizontal-wrapper">
					{#if !isCareerMode && selectedGameType !== 'R'}
						<h3 id="pitchingExplanationStandard">
							{userSelectedYear}
							{gameTypeLabel} Pitching
						</h3>
					{:else if !isCareerMode && !isDateFilterActive}
						<h3 id="pitchingExplanationStandard">
							{userSelectedYear} Pitching
						</h3>
					{:else if isDateFilterActive}
						<h3 id="pitchingExplanationStandard">
							Last {selectedRangeLabel} Pitching
						</h3>
					{:else}
						<h3 id="pitchingExplanationStandard">Career Pitching</h3>
					{/if}
				</div>

				{#if pitchingStatsBlock?.splits?.length > 0}
					<div class="stats-grid-container">
						<div class="stats-column">
							<div class="category-heading-wrapper">
								<h4 class="category-heading">Standard</h4>
							</div>
							<div class="wa-stack" style="gap: 0px">
								{#each standardPitchingConfig.filter((s) => s.category === 'standard') as stat}
									{@const rawValue = activePitchingStats?.[stat.key]}
									{#if rawValue !== undefined && rawValue !== null}
										{@const formattedValue = ['era'].includes(stat.key)
											? (typeof rawValue === 'number' ? rawValue : parseFloat(rawValue)).toFixed(2)
											: ['ops', 'obp', 'avg', 'whip'].includes(stat.key)
												? (typeof rawValue === 'number' ? rawValue : parseFloat(rawValue))
														.toFixed(3)
														.replace(/^0/, '')
												: ['strikeoutsPer9Inn', 'walksPer9Inn'].includes(stat.key)
													? (typeof rawValue === 'number'
															? rawValue
															: parseFloat(rawValue)
														).toFixed(2)
													: rawValue}
										<div id="stat-pill-{stat.key}">
											<StatPill
												label={stat.label}
												abbr={stat.abbr}
												percentile={formattedValue}
												tooltipText={stat.description}
												rank={pitchingRanks?.[stat.key]}
												rankHref={rankLink('pitching', stat.key)}
											/>
										</div>
									{:else}
										<StatPill label={stat.label} abbr={stat.abbr} percentile="-.--" />
									{/if}
								{/each}
							</div>
						</div>

						<wa-divider orientation="vertical" class="grid-desktop-divider"></wa-divider>

						<div class="stats-column">
							<div class="category-heading-wrapper">
								<h4 class="category-heading">Counting</h4>
							</div>
							<div class="wa-stack" style="gap: 0px">
								{#each standardPitchingConfig.filter((s) => s.category === 'counting') as stat}
									{#if activePitchingStats?.[stat.key] !== undefined && activePitchingStats?.[stat.key] !== null}
										<StatPill
											abbr={stat.abbr}
											label={stat.label}
											percentile={activePitchingStats[stat.key]}
											tooltipText={stat.description}
											rank={pitchingRanks?.[stat.key]}
											rankHref={rankLink('pitching', stat.key)}
										/>
									{:else}
										<StatPill label={stat.label} abbr={stat.abbr} percentile="N/A" />
									{/if}
								{/each}
							</div>
						</div>
					</div>
				{:else}
					<p>No pitching records found for this player.</p>
				{/if}
			</wa-tab-panel>

			<wa-tab-panel name="fielding" active={activeSection === 'fielding'}>
				<wa-tooltip for="fieldingExplanation">
					93 would mean a player is in the top 7 percent of MLB players in that category. 50 is
					always going to be the league average.
				</wa-tooltip>
				<div class="horizontal-wrapper">
					{#if !isCareerMode}
						<h3 id="pitchingExplanation" class="help-trigger">Advanced Fielding</h3>
					{:else}
						<h3 id="pitchingExplanation" class="help-trigger">162 Game Average</h3>
					{/if}
					<wa-divider orientation="vertical" id="verticalDividers"></wa-divider>
					<wa-badge variant="brand" appearance="accent">Higher number is better</wa-badge>
				</div>

				{#if isFieldingPercentileStatsLoading}
					{@render statcastSkeletonGrid(fieldingStatcastConfig, ['defense'], true)}
				{:else if fieldingStatcast && hasFieldingStatcast}
					<div class="statcast-grid">
						{#each fieldingStatcastConfig.filter((c) => c.category === 'overall' || c.category === 'defense') as conf (conf.key)}
							{@const percentileVal =
								fieldingStatcast.percentiles?.[conf.percentileKey ?? conf.key]}
							{@const statVal = conf.getValue(fieldingStatcast)}

							{#if statVal !== undefined && statVal !== null}
								<StatcastStatBar
									label={conf.label}
									stat={statVal}
									decimals={conf.decimals ?? 1}
									percentile={percentileVal}
									runValue={conf.runValue ?? false}
									badgeHref={conf.leaderboardKey
										? savantRankLink(conf.leaderboardNamespace, conf.leaderboardKey)
										: ''}
									tooltipText={conf.description}
									simple={conf.simple ?? (percentileVal === undefined || percentileVal === null)}
								/>
							{:else}
								<StatcastStatBarSkeleton label={conf.label} tooltipText={conf.description} />
							{/if}
						{/each}
					</div>

					<wa-divider></wa-divider>

					<div class="statcast-grid">
						{#each fieldingStatcastConfig.filter((c) => c.category === 'strength') as conf (conf.key)}
							{@const percentileVal = fieldingStatcast.percentiles?.[conf.percentileKey]}
							{@const statVal = conf.getValue(fieldingStatcast)}

							{#if statVal !== undefined && statVal !== null}
								<StatcastStatBar
									label={conf.label}
									decimals={conf.decimals ?? 1}
									stat={statVal}
									percentile={statVal}
									runValue={conf.runValue ?? false}
									tooltipText={conf.description}
									simple={conf.simple ?? (percentileVal === undefined || percentileVal === null)}
								/>
							{:else}
								<StatcastStatBarSkeleton label={conf.label} tooltipText={conf.description} />
							{/if}
						{/each}
					</div>

					{#if fieldingStatcastConfig.some((c) => c.category === 'catcher' && c.getValue(fieldingStatcast) !== null && c.getValue(fieldingStatcast) !== undefined)}
						<wa-divider></wa-divider>
						<div class="statcast-grid">
							{#each fieldingStatcastConfig.filter((c) => c.category === 'catcher') as conf (conf.key)}
								{@const percentileVal =
									fieldingStatcast.percentiles?.[conf.percentileKey ?? conf.key]}
								{@const statVal = conf.getValue(fieldingStatcast)}

								{#if statVal !== undefined && statVal !== null}
									<StatcastStatBar
										label={conf.label}
										stat={statVal}
										percentile={percentileVal}
										decimals={conf.decimals ?? 0}
										runValue={conf.runValue ?? false}
										badgeHref={conf.leaderboardKey
											? savantRankLink(conf.leaderboardNamespace, conf.leaderboardKey)
											: ''}
										tooltipText={conf.description}
										simple={conf.simple ?? (percentileVal === undefined || percentileVal === null)}
									/>
								{:else}
									<StatcastStatBarSkeleton label={conf.label} tooltipText={conf.description} />
								{/if}
							{/each}
						</div>
					{/if}
				{:else}
					{@render statcastSkeletonGrid(fieldingStatcastConfig, ['defense'], false)}
				{/if}

				<wa-divider class="section-divider"></wa-divider>

				<div class="horizontal-wrapper">
					{#if !isCareerMode && selectedGameType !== 'R'}
						<h3 id="fieldingExplanationStandard">
							{userSelectedYear}
							{gameTypeLabel} Fielding
						</h3>
					{:else if !isCareerMode && !isDateFilterActive}
						<h3 id="fieldingExplanationStandard">
							{userSelectedYear} Fielding
						</h3>
					{:else if isDateFilterActive}
						<h3 id="fieldingExplanationStandard">
							Last {selectedRangeLabel} Fielding
						</h3>
					{:else}
						<h3 id="fieldingExplanationStandard">Career Fielding</h3>
					{/if}
					<wa-divider orientation="vertical" id="verticalDividers"></wa-divider>

					<div class="dropdown-and-switch-wrapper">
						<wa-select
							id="fieldingPositionSelector"
							value={userSelectedFieldingPosition}
							disabled={availableFieldingPositions.length <= 1 || null}
							class="position-dropdown"
							size="s"
							onchange={(e) => {
								userSelectedFieldingPosition = e.target.value;
							}}
						>
							<wa-option value="ALL"> All </wa-option>
							{#each availableFieldingPositions as pos}
								<wa-option value={pos}>
									{pos}
								</wa-option>
							{/each}
						</wa-select>
					</div>
				</div>

				{#if fieldingStatsBlock?.splits?.length > 0}
					<div class="stats-grid-container">
						<div class="stats-column">
							<div class="category-heading-wrapper">
								<h4 class="category-heading">Standard</h4>
							</div>
							<div class="wa-stack" style="gap: 0px">
								{#each standardFieldingStatsConfig.filter((s) => s.category === 'standard') as stat}
									{@const rawValue = activeFieldingStats?.[stat.key]}
									{#if rawValue !== undefined && rawValue !== null}
										{@const formattedValue =
											stat.key === 'fielding'
												? (typeof rawValue === 'number' ? rawValue : parseFloat(rawValue)).toFixed(
														3
													)
												: (typeof rawValue === 'number' ? rawValue : parseFloat(rawValue)).toFixed(
														2
													)}
										<div id="stat-pill-{stat.key}">
											<StatPill
												label={stat.label}
												abbr={stat.abbr}
												percentile={formattedValue}
												tooltipText={stat.description}
											/>
										</div>
									{:else}
										<StatPill label={stat.label} abbr={stat.abbr} percentile="-.--" />
									{/if}
								{/each}
							</div>
						</div>

						<wa-divider orientation="vertical" class="grid-desktop-divider"></wa-divider>

						<div class="stats-column">
							<div class="category-heading-wrapper">
								<h4 class="category-heading">Counting</h4>
							</div>
							<div class="wa-stack" style="gap: 0px">
								{#each standardFieldingStatsConfig.filter((s) => s.category === 'counting') as stat}
									{#if activeFieldingStats?.[stat.key] !== undefined && activeFieldingStats?.[stat.key] !== null}
										<StatPill
											abbr={stat.abbr}
											label={stat.label}
											percentile={activeFieldingStats[stat.key]}
											tooltipText={stat.description}
										/>
									{:else}
										<StatPill label={stat.label} abbr={stat.abbr} percentile="N/A" />
									{/if}
								{/each}
							</div>
						</div>
					</div>
				{:else}
					<p>No fielding records found for this player.</p>
				{/if}
			</wa-tab-panel>

			<wa-tab-panel name="awards" active={activeSection === 'awards'}>
				<div class="horizontal-wrapper">
					<h3>Player Awards</h3>
				</div>
				{#if processedAccolades.length > 0}
					<div class="accolades-list">
						{#each processedAccolades as honor}
							<div class="honor-card">
								<div>
									<strong class="honor-label">{honor.label}</strong>
									<span class="honor-count">({honor.count}x)</span>
								</div>
								<div class="honor-badges-wrapper">
									{#each honor.seasons as yr}
										<wa-badge
											appearance={honor.rank <= 4 ? 'accent' : 'filled'}
											variant={honor.rank <= 4 ? 'brand' : 'neutral'}>{yr}</wa-badge
										>
									{/each}
								</div>
							</div>
						{/each}
					</div>
				{:else}
					<p>This player has not received any tracked MLB honors or awards.</p>
				{/if}
			</wa-tab-panel>
		</div>
	</div>
{/if}

{#if activeHighlight}
	<VideoModal video={activeHighlight} onClose={closeHighlight} />
{/if}

<style>
	.status-message {
		display: flex;
		justify-content: center;
		align-items: center;
		min-height: 400px;
		font-size: 1.15rem;
		color: var(--wa-color-neutral-on-quiet);
	}

	.player-header-area {
		position: relative;
		margin-bottom: 1.5rem;
	}

	.career-mountains {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 190px;
		pointer-events: none;
		z-index: 0;
		overflow: hidden;
		-webkit-mask-image: linear-gradient(to right, transparent, #000 1rem, #000 calc(100% - 1rem), transparent);
		mask-image: linear-gradient(to right, transparent, #000 1rem, #000 calc(100% - 1rem), transparent);
	}

	.career-mountains svg {
		display: block;
		width: 1440px;
		min-width: 100%;
		height: 100%;
	}

	.career-mountains polygon {
		fill: color-mix(in oklab, var(--wa-color-surface-default) 86%, var(--wa-color-neutral-fill-normal));
	}

	.mountain-rise {
		transform-box: fill-box;
		transform-origin: bottom;
		animation: mountain-rise 650ms cubic-bezier(0.22, 1, 0.36, 1) both;
		animation-delay: calc(var(--i) * 55ms);
	}

	@keyframes mountain-rise {
		from {
			transform: translateY(100%);
			opacity: 0.6;
		}
		to {
			transform: translateY(0);
			opacity: 1;
		}
	}


	@media (prefers-reduced-motion: reduce) {
		.mountain-rise {
			animation: none;
		}
	}

	.player-info-box {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		gap: 1.5rem;
		margin-bottom: 1.5rem;
		justify-content: center;
	}

	:global(.header-bottom-divider) {
		margin-top: 0;
		margin-bottom: 0;
		position: relative;
		z-index: 1;
	}

	.player-name-and-team-wrapper {
		display: flex;
		align-items: center;
	}
	.player-name-and-team-wrapper .wa-heading-xl {
		margin-right: 0.5rem;
	}
	wa-badge {
		min-height: 22.6px;
		white-space: nowrap;
		min-width: min-content;
	}
	img {
		max-width: 150px;
		height: auto;
		max-height: 225px;
		border-radius: var(--wa-border-radius-m);
		box-shadow: var(--wa-shadow-l);
	}
	a {
		text-decoration: none;
		color: inherit;
	}

	.player-images {
		display: flex;
		align-items: flex-start;
		gap: 1rem;
		flex-shrink: 0;
	}

	.player-action-link {
		display: block;
		border-radius: var(--wa-border-radius-m);
		transition: transform 180ms ease;
	}

	.player-action-link:hover,
	.player-action-link:focus-within {
		transform: scale(1.02);
	}

	.player-action-link:focus-visible {
		outline: 2px solid var(--wa-color-focus);
		outline-offset: -2px;
	}

	.player-action-thumb {
		display: block;
	}

	.image-container {
		position: relative;
		width: 150px;
		height: 225px;
		flex-shrink: 0;
		border-radius: var(--wa-border-radius-m);
		box-shadow: var(--wa-shadow-l);
		overflow: hidden;
		transition: transform 180ms ease;
	}

	.image-container:hover,
	.image-container:focus-within {
		transform: scale(1.02);
	}

	.player-story-tooltip {
		--max-width: max-content;
	}

	.player-story-link {
		display: block;
		width: 100%;
		height: 100%;
		border-radius: var(--wa-border-radius-m);
	}

	.player-story-link:focus-visible {
		outline: 2px solid var(--wa-color-focus);
		outline-offset: -2px;
	}

	.player-thumb {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.img-loading {
		width: 150px;
		height: 225px;
		border-radius: var(--wa-border-radius-m);
		background-color: var(--wa-color-gray-80);
		z-index: 2;
		margin-bottom: 2rem;
	}

	.team-logo {
		max-width: 32px;
		width: 32px;
		height: auto;
		max-height: 32px;
		background-color: var(--wa-color-gray-70);
		padding: 6px;
		box-shadow: var(--wa-shadow-l);
		transition: all 100ms ease;
	}

	.overview-boxes-wrapper {
		display: grid;
		grid-template-columns: repeat(4, minmax(280px, 312px));
		gap: 1rem;
	}

	.career-war-chart {
		grid-column: 1 / -1;
		min-width: 0;
		padding: 1rem;
		border-radius: var(--wa-border-radius-m);
		border: 1px solid var(--wa-color-neutral-border-quiet);
		background: var(--wa-color-surface-default);
	}

	.basics-section {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.basics-group {
		display: flex;
		flex-wrap: wrap;
		gap: 1rem;
		min-width: 0;
	}

	.basics-heading-row {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.75rem;
		min-width: 0;
	}

	.basics-heading {
		margin: 0;
		font-size: var(--wa-font-size-m);
		color: var(--wa-color-filled-on-normal);
		text-transform: uppercase;
		letter-spacing: 0.5px;
		white-space: nowrap;
	}

	.basics-sample {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.35rem;
	}

	.dropdown-and-switch-wrapper {
		display: flex;
		align-items: center;
		gap: 1.5rem;
	}
	.team-logo-name-wrapper {
		display: flex;
		box-sizing: border-box;
		justify-content: center;
		width: min-content;
		align-items: center;
		gap: 0.5rem;
		white-space: nowrap;
		padding: 0.5rem 1rem 0.5rem 1rem;
		border: none;
		border-radius: var(--wa-border-radius-m);
		background: transparent;
		font: inherit;
		text-align: left;
		color: inherit;
		cursor: pointer;
		transition: all 100ms ease;
	}
	.team-logo-name-wrapper p {
		white-space: nowrap;
	}
	.team-logo-name-wrapper:hover {
		cursor: pointer;
		background-color: var(--wa-color-neutral-fill-normal);
		transform: scale(1.03);
		transition: all 100ms ease;
		text-decoration: underline;
	}

	.team-logo-name-wrapper:active {
		cursor: pointer;
		background-color: var(--wa-color-neutral-fill-normal);
		transform: scale(0.95);
		transition: all 100ms ease;
		text-decoration: underline;
	}

	#debut-wrapper {
		cursor: default;
		display: flex;
		align-items: center;
		gap: 4px;
	}
	.stats-grid-container {
		display: flex;
		flex-direction: row;
		gap: 2rem;
		align-items: start;
		margin-top: 1rem;
		width: 100%;
	}
	.stats-column {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 1.25rem;
	}
	.grid-desktop-divider {
		display: none;
		height: 100%;
		align-self: stretch;
	}

	.category-heading {
		margin: 0;
		font-size: var(--wa-font-size-m);
		color: var(--wa-color-brand-on-quiet);
		text-transform: uppercase;
		letter-spacing: 0.5px;
		padding-bottom: 0.5rem;
		width: min-content;
		white-space: nowrap;
	}
	.category-heading-wrapper {
		border-bottom: 1px dashed var(--wa-color-border-quiet);
		width: 100%;
	}
	.horizontal-wrapper {
		display: flex;
		align-items: center;
		margin: 1rem 0 1rem 0;
		height: 40px;
	}

	.overview-header-row wa-badge {
		margin-right: 1rem;
	}

	h3 {
		margin: 0;
		white-space: nowrap;
	}
	.player-text-box {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.details-filters-wrapper {
		position: relative;
		z-index: 1;
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding-bottom: 1.5rem;
		flex-wrap: wrap;
		gap: 2rem;
	}
	.small-details-wrapper {
		display: flex;
		align-items: center;
		gap: 0;
	}

	.filter-controls-group {
		display: flex;
		width: min-content;
		justify-content: flex-end;
		gap: 1rem;
		align-items: center;
	}

	.date-range-inputs {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.filter-controls-group wa-select,
	.filter-controls-group wa-switch {
		white-space: nowrap;
	}

	.small-details-wrapper p {
		margin: 0px;
		white-space: nowrap;
	}
	.skeleton-overview wa-skeleton {
		margin-bottom: 1rem;
	}
	.skeleton-overview wa-skeleton:nth-child(1) {
		float: left;
		width: 3rem;
		height: 3rem;
		margin-right: 1rem;
		vertical-align: middle;
		border-radius: var(--wa-border-radius-m);
	}
	.skeleton-overview wa-skeleton:nth-child(3) {
		width: 45%;
	}
	.skeleton-overview wa-skeleton:nth-child(4) {
		width: 35%;
	}
	.skeleton-paragraphs wa-skeleton {
		margin-top: 4rem;
		margin-bottom: 1rem;
	}
	.skeleton-paragraphs wa-skeleton:nth-child(2) {
		width: 95%;
	}
	.skeleton-paragraphs wa-skeleton:nth-child(4) {
		width: 90%;
	}
	.skeleton-paragraphs wa-skeleton:last-child {
		width: 50%;
	}
	.debut-arrow {
		font-size: 12px;
	}
	.help-trigger {
		cursor: help;
	}

	.section-divider {
		margin: 3rem 0 3rem 0;
	}

	.tab-nav-layout {
		display: grid;
		grid-template-columns: auto 1fr;
		align-items: start;
		gap: var(--wa-space-xl, 1.5rem);
	}

	.tab-nav-sticky {
		position: sticky;
		top: 1rem;
		z-index: 30;
	}

	.floating-headshot-slot {
		display: flex;
		justify-content: center;
		max-height: 0;
		overflow: hidden;
		opacity: 0;
		transition:
			max-height 220ms cubic-bezier(0.3, 0, 0, 1),
			opacity 160ms ease;
	}

	.floating-headshot-slot.visible {
		max-height: 5rem;
		opacity: 1;
	}

	.floating-headshot img {
		width: 45.6px;
		height: 67.64px;
		border-radius: var(--wa-border-radius-m);
		background-color: var(--wa-color-gray-80);
		object-fit: cover;
		object-position: top;
		box-shadow: var(--wa-shadow-m);
		border: 1px solid var(--wa-color-border-quiet);
		pointer-events: none;
		transform: translateY(-100%);
		transition: transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1);
	}

	.floating-headshot-slot.visible .floating-headshot img {
		transform: translateY(0);
	}

	.tab-panel-sections wa-tab-panel[active] {
		display: block !important;
	}

	.tab-panel-sections wa-tab-panel:not([active]) {
		display: none !important;
	}

	@media (max-width: 922px) {
		.tab-nav-layout {
			display: block;
		}

		.tab-nav-sticky {
			top: 0;
			background-color: var(--wa-color-surface-default);
		}
	}

	.accolades-list {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		margin-top: 1rem;
	}
	.honor-card {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.75rem;
		border: 1px solid var(--wa-color-border-quiet);
		border-radius: var(--wa-border-radius-m);
	}
	.honor-label {
		font-size: 1.1rem;
	}
	.honor-count {
		color: var(--wa-color-gray-40);
		margin-left: 0.5rem;
	}
	.honor-badges-wrapper {
		display: flex;
		gap: 0.25rem;
		flex-wrap: wrap;
	}

	.statcast-grid {
		display: flex;
		flex-wrap: wrap;
		gap: 1rem;
	}

	.recent-performances-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(352px, 1fr));
		gap: 0.75rem;
	}

	.highlights-panel {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.video-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
		gap: 1rem;
	}

	.video-card {
		margin: 0;
		display: flex;
		flex-direction: column;
		background-color: var(--wa-color-surface-default);
		border: 1px solid var(--wa-color-border-quiet);
		border-radius: var(--wa-border-radius-m);
		overflow: hidden;
	}

	.video-thumb {
		position: relative;
		display: block;
		flex-shrink: 0;
		width: 100%;
		height: auto;
		padding: 0;
		border: 0;
		background-color: #000;
		border-radius: 0;
		overflow: hidden;
		cursor: pointer;
		isolation: isolate;
	}

	.video-thumb:focus-visible {
		outline: 2px solid var(--wa-color-focus);
		outline-offset: -2px;
	}

	.video-thumb-image {
		display: block;
		width: 100%;
		height: 100%;
		max-width: none;
		max-height: none;
		border-radius: 0;
		box-shadow: none;
		object-fit: cover;
		transition: transform 220ms ease;
	}

	.video-thumb:hover .video-thumb-image {
		transform: scale(1.03);
	}

	.video-thumb-play {
		position: absolute;
		top: 50%;
		left: 50%;
		z-index: 1;
		display: grid;
		place-items: center;
		width: 3.25rem;
		height: 3.25rem;
		border-radius: 50%;
		background-color: var(--wa-color-brand-fill-loud);
		color: var(--wa-color-brand-on-loud);
		box-shadow: 0 4px 18px rgb(0 0 0 / 0.45);
		transform: translate(-50%, -50%);
		transition: transform 150ms ease;
		pointer-events: none;
	}

	.video-thumb:hover .video-thumb-play,
	.video-thumb:focus-visible .video-thumb-play {
		transform: translate(-50%, -50%) scale(1.07);
	}

	.video-thumb-play wa-icon {
		font-size: 1.2rem;
	}

	@media (prefers-reduced-motion: reduce) {
		.video-thumb-image,
		.video-thumb-play {
			transition: none;
		}
	}

	.video-card figcaption {
		display: flex;
		flex: 1;
		flex-direction: column;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.75rem;
	}

	.video-title {
		margin: 0;
		font-size: var(--wa-font-size-s);
		font-weight: var(--wa-font-weight-semibold, 600);
		line-height: 1.35;
		color: var(--wa-color-text-normal);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.video-meta {
		display: flex;
		align-items: center;
		font-size: var(--wa-font-size-xs);
		color: var(--wa-color-text-quiet);
	}

	.highlights-message {
		margin: 0;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.75rem;
		color: var(--wa-color-text-quiet);
	}

	.highlights-message p {
		margin: 0;
	}

	.highlights-footer {
		display: flex;
		justify-content: center;
		padding-top: 0.5rem;
	}

	.video-skeleton {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.video-skeleton wa-skeleton {
		display: block;
		width: 100%;
		aspect-ratio: 16 / 9;
		border-radius: var(--wa-border-radius-m);
	}

	.video-skeleton wa-skeleton + wa-skeleton {
		aspect-ratio: auto;
		width: 70%;
		height: 0.9rem;
	}

	@media (max-width: 1600px) {
		.details-filters-wrapper {
			flex-direction: column;
			align-items: start;
			overflow-x: scroll;
			padding: 0 1rem 1.5rem 3px;
			height: auto;
			mask-image: linear-gradient(to right, black calc(100% - 32px), transparent 100%);
			-webkit-mask-image: linear-gradient(to right, black calc(100% - 24px), transparent 100%);
			gap: 1.5rem;
		}
	}

	@media (max-width: 1393px) {
		.overview-boxes-wrapper {
			grid-template-columns: repeat(3, minmax(280px, 312px));
		}

		.recent-performances-grid {
			grid-template-columns: repeat(2, minmax(352px, 1fr));
		}
	}

	@media (max-width: 1100px) {
		.stats-grid-container {
			display: flex;
			flex-direction: column;
			width: 100%;
			gap: 1.5rem;
		}

		.stats-column {
			width: 100%;
		}

		.overview-boxes-wrapper {
			grid-template-columns: repeat(2, minmax(280px, 312px));
		}

		.grid-desktop-divider {
			display: none;
		}
	}

	@media (max-width: 930px) {
		.statcast-grid {
			flex-direction: column;
		}

		#verticalDividers {
			display: none;
		}

		.horizontal-wrapper {
			flex-direction: column;
			height: auto;
			gap: 1rem;
			align-items: start;
		}
	}

	@media (max-width: 768px) {
		.player-info-box {
			align-items: center;
		}

		.player-name-and-team-wrapper {
			flex-direction: column;
			align-items: center;
			gap: 1rem;
		}

		.dropdown-and-switch-wrapper {
			flex-direction: column;
			align-items: start;
		}

		.honor-badges-wrapper {
			justify-content: flex-end;
		}

		.basics-group {
			flex-direction: column;
		}

		.recent-performances-grid {
			display: flex;
			flex-direction: column;
			width: 100%;
		}
	}

	@media (max-width: 650px) {
		.player-info-box {
			align-items: center;
		}

		.pager-label {
			display: none;
		}

		.overview-boxes-wrapper {
			display: flex;
			flex-direction: column;
			justify-content: center;
		}

		.player-name-and-team-wrapper {
			flex-direction: column;
			align-items: center;
			gap: 1rem;
		}

		.dropdown-and-switch-wrapper {
			flex-direction: column;
			align-items: start;
		}

		.honor-badges-wrapper {
			justify-content: flex-end;
		}

		.basics-group {
			flex-direction: column;
		}
	}

	.recent-performances-section {
		margin-top: 1.75rem;
	}

	.recent-performances-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 1rem;
	}

	.recent-performance-skeleton {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding: 1rem;
		border: 1px solid var(--wa-color-border-quiet, rgba(0, 0, 0, 0.12));
		border-radius: var(--wa-border-radius-s);
	}

	.recent-performance-skeleton wa-skeleton {
		display: block;
		width: 100%;
	}

	.recent-performance-skeleton wa-skeleton:nth-child(2) {
		width: 60%;
	}

	.recent-performance-skeleton wa-skeleton:nth-child(3) {
		width: 80%;
	}

	.recent-performances-pager {
		display: flex;
		align-items: center;
		gap: 0.85rem;
	}

	.pager-label {
		font-size: var(--wa-font-size-s);
		color: var(--wa-color-text-quiet, var(--wa-color-neutral-on-quiet));
		font-variant-numeric: tabular-nums;
		min-width: 6.5rem;
		text-align: center;
	}

	.empty-state {
		padding: 0.5rem;
		text-align: center;
		border: 1px dashed var(--wa-color-border-quiet);
		border-radius: var(--wa-border-radius-m);
		color: var(--wa-color-neutral-on-quiet);
	}
</style>
