/** @type {import('./$types').PageLoad} */
export async function load({ params, fetch }) {
	const id = params.id;

	try {
		const res = await fetch(
			`https://statsapi.mlb.com/api/v1/people/${id}?fields=people,id,fullName,primaryPosition,abbreviation,currentTeam,name`
		);

		if (!res.ok) return { playerMeta: null };

		const json = await res.json();
		const person = json?.people?.[0];
		if (!person) return { playerMeta: null };

		return {
			playerMeta: {
				id: person.id,
				fullName: person.fullName,
				position: person.primaryPosition?.abbreviation ?? null,
				team: person.currentTeam?.name ?? null
			}
		};
	} catch {
		return { playerMeta: null };
	}
}
