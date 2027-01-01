/**
 * MLB "current season" year.
 *
 * Before Opening Day (roughly March 24) we still treat the previous calendar
 * year as the current season, so the site keeps showing last season's data
 * instead of flipping to an empty/not-started year on Jan 1.
 */
export function getCurrentSeasonYear(date = new Date()) {
	const year = date.getFullYear();
	const month = date.getMonth(); // 0 = Jan, 2 = Mar
	const day = date.getDate();

	// Switch to the new season on March 24.
	const isSeasonStarted = month > 2 || (month === 2 && day >= 24);
	return isSeasonStarted ? year : year - 1;
}

export const CURRENT_SEASON = getCurrentSeasonYear();
