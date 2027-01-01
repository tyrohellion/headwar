<script>
	let {
		labels = [],
		series = [],
		title = '',
		description = '',
		xLabel = '',
		yLabel = '',
		height = 320,
		min = -13,
		max = 13,
		showLegend = true,
		showGrid = true,
		showPoints = true,
		showArea = false,
		smooth = false,
		tension = 0.35,
		yTicks = 4,
		yTickValues: yTickValuesProp = [-13, -10, -5, 0, 5, 10, 13],
		bands = [
			{ from: 5, to: 13, color: 'var(--wa-color-success-60)' },
			{ from: 2.5, to: 5, color: 'var(--wa-color-success-80)' },
			{ from: 0.5, to: 2.5, color: 'var(--wa-color-neutral-50)' },
			{ from: -13, to: 0.5, color: 'var(--wa-color-danger-70)' }
		],
		bandOpacity = 0.12,
		valueFormat = (v) => {
			if (v == null || Number.isNaN(v)) return '';
			const n = Number(v);
			if (Number.isInteger(n)) return String(n);
			return n.toFixed(2).replace(/\.?0+$/, '');
		},
		emptyMessage = 'No data available'
	} = $props();

	const uid = `lc-${Math.random().toString(36).slice(2, 9)}`;

	const palette = [
		'var(--wa-color-brand-50)',
		'var(--wa-color-success-60)',
		'var(--wa-color-warning-60)',
		'var(--wa-color-danger-60)',
		'var(--wa-color-neutral-50)',
		'var(--wa-color-brand-80)'
	];

	let hoverIndex = $state(null);
	let wrapEl = $state(null);
	let chartWidth = $state(800);

	$effect(() => {
		if (!wrapEl) return;
		const ro = new ResizeObserver((entries) => {
			for (const entry of entries) chartWidth = Math.max(300, entry.contentRect.width);
		});
		ro.observe(wrapEl);
		return () => ro.disconnect();
	});

	const hasData = $derived(
		labels.length > 0 && series.some((s) => (s.data || []).some((v) => v != null && !Number.isNaN(Number(v))))
	);

	const normalized = $derived(
		series.map((s, i) => ({
			label: s.label ?? s.name ?? `Series ${i + 1}`,
			data: (s.data || []).map((v) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v))),
			color: s.color || palette[i % palette.length],
			fill: s.fill ?? showArea,
			dashed: !!s.dashed,
			strokeWidth: s.strokeWidth ?? 2
		}))
	);

	const allValues = $derived(normalized.flatMap((s) => s.data).filter((v) => v != null));

	const yMin = $derived.by(() => {
		if (min !== undefined && min !== null) return Number(min);
		if (!allValues.length) return 0;
		const v = Math.min(...allValues);
		if (v === Math.max(...allValues)) return v === 0 ? 0 : v - Math.abs(v) * 0.2;
		const pad = (Math.max(...allValues) - v) * 0.1;
		return v >= 0 && v - pad < 0 ? 0 : v - pad;
	});

	const yMax = $derived.by(() => {
		if (max !== undefined && max !== null) return Number(max);
		if (!allValues.length) return 1;
		const v = Math.max(...allValues);
		if (v === Math.min(...allValues)) return v === 0 ? 1 : v + Math.abs(v) * 0.2;
		const pad = (v - Math.min(...allValues)) * 0.1;
		return v + pad;
	});

	const margin = $derived({
		top: 18,
		right: 20,
		bottom: xLabel ? 52 : 38,
		left: yLabel ? 58 : 48
	});

	const innerW = $derived(Math.max(1, chartWidth - margin.left - margin.right));
	const innerH = $derived(Math.max(1, height - margin.top - margin.bottom));

	function xFor(index) {
		if (labels.length <= 1) return margin.left + innerW / 2;
		return margin.left + (index / (labels.length - 1)) * innerW;
	}

	function yFor(value) {
		const range = yMax - yMin || 1;
		const t = (value - yMin) / range;
		return margin.top + innerH - t * innerH;
	}

	const yTickValues = $derived.by(() => {
		if (Array.isArray(yTickValuesProp) && yTickValuesProp.length) return yTickValuesProp;
		const count = Math.max(2, yTicks);
		const ticks = [];
		for (let i = 0; i < count; i++) {
			ticks.push(yMin + ((yMax - yMin) * i) / (count - 1));
		}
		return ticks;
	});

	const resolvedBands = $derived.by(() => {
		if (!Array.isArray(bands)) return [];
		return bands
			.map((b) => {
				const from = Math.max(yMin, Math.min(yMax, Number(b.from)));
				const to = Math.max(yMin, Math.min(yMax, Number(b.to)));
				return { ...b, from, to };
			})
			.filter((b) => b.to > b.from);
	});

	function pathFor(data) {
		const segments = [];
		let current = [];
		data.forEach((v, i) => {
			if (v == null) {
				if (current.length) { segments.push(current); current = []; }
			} else {
				current.push({ x: xFor(i), y: yFor(v) });
			}
		});
		if (current.length) segments.push(current);

		return segments.map((pts) => {
			if (!pts.length) return '';
			if (!smooth || pts.length < 3) {
				return pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
			}
			let d = `M ${pts[0].x} ${pts[0].y}`;
			for (let i = 1; i < pts.length; i++) {
				const p0 = pts[i - 2] || pts[i - 1];
				const p1 = pts[i - 1];
				const p2 = pts[i];
				const p3 = pts[i + 1] || p2;
				const cp1x = p1.x + ((p2.x - p0.x) * tension) / 6;
				const cp1y = p1.y + ((p2.y - p0.y) * tension) / 6;
				const cp2x = p2.x - ((p3.x - p1.x) * tension) / 6;
				const cp2y = p2.y - ((p3.y - p1.y) * tension) / 6;
				d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
			}
			return d;
		}).filter(Boolean);
	}

	function areaFor(data) {
		const lines = pathFor(data);
		const segments = [];
		let current = [];
		data.forEach((v, i) => {
			if (v == null) {
				if (current.length) { segments.push(current); current = []; }
			} else {
				current.push({ x: xFor(i), y: yFor(v) });
			}
		});
		if (current.length) segments.push(current);
		const baseY = yFor(Math.max(yMin, 0) > yMin ? yMin : Math.min(yMax, Math.max(yMin, 0)));
		return lines.map((line, idx) => {
			const pts = segments[idx];
			if (!pts || !pts.length) return '';
			const last = pts[pts.length - 1];
			const first = pts[0];
			return `${line} L ${last.x} ${baseY} L ${first.x} ${baseY} Z`;
		}).filter(Boolean);
	}

	const seriesPaths = $derived(normalized.map((s) => ({ ...s, paths: pathFor(s.data), areas: s.fill ? areaFor(s.data) : [] })));

	function onMouseMove(event) {
		if (!labels.length) return;
		const rect = event.currentTarget.getBoundingClientRect();
		const x = event.clientX - rect.left - margin.left;
		const ratio = Math.min(1, Math.max(0, x / innerW));
		const idx = Math.round(ratio * (labels.length - 1));
		hoverIndex = idx;
	}

	function onLeave() {
		hoverIndex = null;
	}

	const hoverPoints = $derived.by(() => {
		if (hoverIndex == null) return [];
		return normalized
			.map((s) => ({ label: s.label, color: s.color, value: s.data[hoverIndex] }))
			.filter((p) => p.value != null);
	});

	const hoverX = $derived(hoverIndex == null ? null : xFor(hoverIndex));

	const labelEvery = $derived.by(() => {
		const maxLabels = Math.max(2, Math.floor(innerW / 72));
		return Math.max(1, Math.ceil(labels.length / maxLabels));
	});
</script>

<div class="line-chart" bind:this={wrapEl}>
	{#if title || description}
		<div class="chart-header">
			{#if title}<div class="chart-title">{title}</div>{/if}
			{#if description}<div class="chart-description">{description}</div>{/if}
		</div>
	{/if}

	{#if !hasData}
		<div class="empty-state" style="height: {height}px;">{emptyMessage}</div>
	{:else}
		<div class="chart-body">
			<svg
				viewBox="0 0 {chartWidth} {height}"
				width="100%"
				{height}
				role="img"
				aria-label={title || 'Line chart'}
				onmousemove={onMouseMove}
				onmouseleave={onLeave}
			>
				<defs>
					{#each seriesPaths as s, i}
						<linearGradient id="{uid}-fill-{i}" x1="0" y1="0" x2="0" y2="1">
							<stop offset="0%" stop-color={s.color} stop-opacity="0.28" />
							<stop offset="100%" stop-color={s.color} stop-opacity="0.02" />
						</linearGradient>
					{/each}
				</defs>

				{#if resolvedBands.length}
					<g class="bands" aria-hidden="true">
						{#each resolvedBands as band}
							{@const top = yFor(band.to)}
							{@const bottom = yFor(band.from)}
							<rect
								x={margin.left}
								y={top}
								width={innerW}
								height={Math.max(0, bottom - top)}
								fill={band.color}
								fill-opacity={band.opacity ?? bandOpacity}
							/>
						{/each}
					</g>
				{/if}

				{#if showGrid}
					{#each yTickValues as tick}
						<line
							x1={margin.left}
							x2={chartWidth - margin.right}
							y1={yFor(tick)}
							y2={yFor(tick)}
							class="grid-line"
						/>
					{/each}
				{/if}

				<line
					x1={margin.left}
					x2={margin.left}
					y1={margin.top}
					y2={margin.top + innerH}
					class="axis-line"
				/>
				<line
					x1={margin.left}
					x2={chartWidth - margin.right}
					y1={margin.top + innerH}
					y2={margin.top + innerH}
					class="axis-line"
				/>

				{#each yTickValues as tick}
					<text x={margin.left - 10} y={yFor(tick) + 4} class="tick-label y-tick">
						{valueFormat(tick)}
					</text>
				{/each}

				{#each labels as label, i}
					{#if i % labelEvery === 0 || i === labels.length - 1}
						<text x={xFor(i)} y={margin.top + innerH + 22} class="tick-label x-tick">
							{label}
						</text>
					{/if}
				{/each}

				{#if yLabel}
					<text
						transform="translate(14 {margin.top + innerH / 2}) rotate(-90)"
						class="axis-label"
						text-anchor="middle"
					>{yLabel}</text>
				{/if}
				{#if xLabel}
					<text
						x={margin.left + innerW / 2}
						y={height - 4}
						class="axis-label"
						text-anchor="middle"
					>{xLabel}</text>
				{/if}

				{#each seriesPaths as s, i}
					{#if s.fill}
						{#each s.areas as area}
							<path d={area} fill="url(#{uid}-fill-{i})" class="area" />
						{/each}
					{/if}
					{#each s.paths as d}
						<path
							{d}
							fill="none"
							stroke={s.color}
							stroke-width={s.strokeWidth}
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-dasharray={s.dashed ? '6 4' : undefined}
							class="series-line"
						/>
					{/each}
					{#if showPoints}
						{#each s.data as v, idx}
							{#if v != null}
								<circle
									cx={xFor(idx)}
									cy={yFor(v)}
									r={hoverIndex === idx ? 4 : 2.75}
									fill={s.color}
									class="point"
									class:active={hoverIndex === idx}
								/>
							{/if}
						{/each}
					{/if}
				{/each}

				{#if hoverIndex != null && hoverX != null}
					<line
						x1={hoverX}
						x2={hoverX}
						y1={margin.top}
						y2={margin.top + innerH}
						class="hover-line"
					/>
				{/if}
			</svg>

			{#if hoverIndex != null && hoverPoints.length}
				<div
					class="tooltip"
					style="left: {Math.min(chartWidth - 180, Math.max(8, hoverX + 12))}px; top: {margin.top + 8}px;"
				>
					<div class="tooltip-label">{labels[hoverIndex]}</div>
					{#each hoverPoints as p}
						<div class="tooltip-row">
							<span class="tooltip-swatch" style="background: {p.color};"></span>
							<span class="tooltip-name">{p.label}</span>
							<span class="tooltip-value">{valueFormat(p.value)}</span>
						</div>
					{/each}
				</div>
			{/if}
		</div>

		{#if showLegend && normalized.length > 1}
			<div class="legend">
				{#each normalized as s}
					<div class="legend-item">
						<span class="legend-swatch" style="background: {s.color};"></span>
						<span class="legend-label">{s.label}</span>
					</div>
				{/each}
			</div>
		{/if}
	{/if}
</div>

<style>
	.line-chart {
		width: 100%;
		min-width: 0;
		color: var(--wa-color-text-normal);
		font-family: var(--wa-font-family-body);
	}

	.chart-header {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		margin-bottom: 0.75rem;
	}

	.chart-title {
		font-size: var(--wa-font-size-m);
		font-weight: var(--wa-font-weight-semibold);
		color: var(--wa-color-text-normal);
		line-height: var(--wa-line-height-condensed);
	}

	.chart-description {
		font-size: var(--wa-font-size-s);
		color: var(--wa-color-text-quiet);
		line-height: var(--wa-line-height-normal);
	}

	.chart-body {
		position: relative;
		width: 100%;
	}

	svg {
		display: block;
		width: 100%;
	}

	.grid-line {
		stroke: var(--wa-color-neutral-border-quiet);
		stroke-width: 1;
		stroke-dasharray: 4 4;
	}

	.axis-line {
		stroke: var(--wa-color-neutral-border-normal);
		stroke-width: 1;
	}

	.tick-label {
		font-size: 11px;
		fill: var(--wa-color-text-quiet);
		font-family: var(--wa-font-family-body);
	}

	.y-tick {
		text-anchor: end;
	}

	.x-tick {
		text-anchor: middle;
	}

	.axis-label {
		font-size: 12px;
		fill: var(--wa-color-text-quiet);
		font-family: var(--wa-font-family-body);
	}

	.series-line {
		transition: opacity 150ms ease;
	}

	.point {
		stroke: var(--wa-color-surface-raised);
		stroke-width: 1.5;
		transition: r 120ms ease;
	}

	.hover-line {
		stroke: var(--wa-color-neutral-border-normal);
		stroke-width: 1;
		stroke-dasharray: 4 3;
	}

	.tooltip {
		position: absolute;
		pointer-events: none;
		min-width: 140px;
		max-width: 220px;
		padding: 0.5rem 0.625rem;
		background: var(--wa-color-surface-raised);
		border: 1px solid var(--wa-color-neutral-border-quiet);
		border-radius: var(--wa-border-radius-m);
		box-shadow: var(--wa-shadow-m);
		font-size: var(--wa-font-size-xs);
		z-index: 2;
	}

	.tooltip-label {
		font-weight: var(--wa-font-weight-semibold);
		color: var(--wa-color-text-normal);
		margin-bottom: 0.35rem;
	}

	.tooltip-row {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.1rem 0;
		color: var(--wa-color-text-normal);
	}

	.tooltip-swatch,
	.legend-swatch {
		width: 10px;
		height: 10px;
		border-radius: var(--wa-border-radius-pill);
		flex-shrink: 0;
	}

	.tooltip-name {
		flex: 1;
		min-width: 0;
		color: var(--wa-color-text-quiet);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.tooltip-value {
		font-weight: var(--wa-font-weight-semibold);
		font-variant-numeric: tabular-nums;
		color: var(--wa-color-text-normal);
	}

	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem 1rem;
		margin-top: 0.75rem;
		padding: 0 0.25rem;
	}

	.legend-item {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		font-size: var(--wa-font-size-s);
		color: var(--wa-color-text-quiet);
	}

	.empty-state {
		display: flex;
		align-items: center;
		justify-content: center;
		border: 1px dashed var(--wa-color-neutral-border-quiet);
		border-radius: var(--wa-border-radius-m);
		color: var(--wa-color-text-quiet);
		font-size: var(--wa-font-size-s);
		background: var(--wa-color-surface-default);
	}
</style>
