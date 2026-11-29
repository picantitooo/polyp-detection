<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import art from '$lib/assets/overview-reference.png';
	import { useSessions } from '$lib/sessions/context.svelte';
	import { statusLabel } from '$lib/domain/sessions/session';
	import { listEvidence, listFindings, listReports } from '$lib/sessions/evidence';

	const sessions = useSessions();
	let evidence = $state<Awaited<ReturnType<typeof listEvidence>>>([]);
	let findings = $state<Awaited<ReturnType<typeof listFindings>>>([]);
	let reports = $state<Awaited<ReturnType<typeof listReports>>>([]);
	let loaded = $state(false);
	let failed = $state(false);
	let period = $state(7);
	onMount(() => {
		Promise.all([listEvidence(), listFindings(), listReports()])
			.then(([captures, reviews, documents]) => {
				evidence = captures;
				findings = reviews;
				reports = documents;
				loaded = true;
			})
			.catch(() => (failed = true));
	});
	const icons = {
		session: 'M8 4H4v17h16V4h-4M8 2h8v5H8zM8 12h8m-8 4h8',
		image: 'M3 4h18v16H3zM3 17l5-5 4 4 4-6 5 6M8 8h.1',
		search: 'M21 21l-6-6M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0z',
		report: 'M5 3h9l5 5v13H5zM14 3v6h5M8 13h8m-8 4h8',
		chart: 'M4 20v-5m5 5V10m5 10V6m5 14V3',
		layers: 'm2 8 10-6 10 6-10 6zm0 6 10 6 10-6',
		camera: 'M3 6h13v12H3zm13 4 5-3v10l-5-3'
	};
	const dateLabel = new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium' });
	const dayLabel = new Intl.DateTimeFormat('es-PE', { weekday: 'short' });
	let finalized = $derived(sessions.records.filter(item => item.status === 'finished').length);
	let prepared = $derived(sessions.records.filter(item => item.status === 'prepared').length);
	let drafts = $derived(reports.filter(item => item.status === 'draft').length);
	let grouped = $derived(new Set(findings.flatMap(item => item.evidenceIds)));
	let pending = $derived(evidence.filter(item => !grouped.has(item.id)).length);
	let recent = $derived([...sessions.records].sort((a,b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 2));
	let activity = $derived.by(() => {
		const counts = new Map<string, number>();
		for (const item of sessions.records) {
			const day = new Date(item.createdAt).toDateString();
			counts.set(day, (counts.get(day) ?? 0) + 1);
		}
		return Array.from({ length: period }, (_, index) => {
			const day = new Date();
			day.setDate(day.getDate() - (period - 1 - index));
			return { label: period === 7 ? dayLabel.format(day) : String(day.getDate()), date: dateLabel.format(day), count: counts.get(day.toDateString()) ?? 0 };
		});
	});
	let step = $derived(Math.ceil(Math.max(6, ...activity.map(day => day.count)) / 6));
	function trend(dates: string[]) {
		const counts = new Map<string, number>();
		for (const value of dates) {
			const day = new Date(value).toDateString();
			counts.set(day, (counts.get(day) ?? 0) + 1);
		}
		const values = Array.from({ length: 7 }, (_, index) => {
			const day = new Date();
			day.setDate(day.getDate() - 6 + index);
			return counts.get(day.toDateString()) ?? 0;
		});
		const max = Math.max(1, ...values);
		const points = values.map((value, index) => ({ x: index * 8, y: 20 - value * 16 / max }));
		return points.reduce((path, point, index) => {
			if (!index) return 'M0 ' + point.y;
			const previous = points[index - 1];
			return path + ' C' + (previous.x + 4) + ' ' + previous.y + ' ' + (point.x - 4) + ' ' + point.y + ' ' + point.x + ' ' + point.y;
		}, '');
	}
	let metrics = $derived([
		{ icon: icons.session, color: '#0968ff', trend: trend(sessions.records.map(item => item.createdAt)), label: 'Sesiones registradas', count: sessions.records.length, detail: finalized + ' finalizadas' },
		{ icon: icons.image, color: '#923cf8', trend: loaded ? trend(evidence.map(item => item.capturedAt)) : null, label: 'Evidencias guardadas', count: loaded ? evidence.length : '—', detail: 'En todas las sesiones' },
		{ icon: icons.search, color: '#ff790a', trend: loaded ? trend(evidence.filter(item => !grouped.has(item.id)).map(item => item.capturedAt)) : null, label: 'Por revisar', count: loaded ? pending : '—', detail: 'Capturas sin agrupar' },
		{ icon: icons.report, color: '#0caa65', trend: loaded ? trend(reports.filter(item => item.status === 'final').map(item => item.updatedAt)) : null, label: 'Informes finalizados', count: loaded ? reports.filter(item => item.status === 'final').length : '—', detail: loaded ? drafts + ' en borrador' : 'Informes de sesión' }
	]);
</script>

{#snippet icon(path: string)}
	<svg viewBox="0 0 24 24" aria-hidden="true"><path d={path}/></svg>
{/snippet}

<svelte:head><title>Vista general · EndoSight</title></svelte:head>
<div class="overview">
	<header class="overview-heading">
		<div><h1>Vista general</h1><p>Consulta tu actividad y gestiona las sesiones de asistencia.</p></div>
		<a class="button primary" href={resolve('/sessions/new')}>＋ Nueva sesión</a>
	</header>

	<section class="station">
		<div class="station-art" aria-hidden="true" style:background-image={'url(' + art + ')'}></div>
		<div class="station-copy">
			<span>{@render icon(icons.camera)} ASISTENCIA POR IA</span>
			<h2>Estación endoscópica</h2>
			<p>Conecta una capturadora o selecciona un archivo de video.</p>
			<a class="button" href={resolve('/sessions/new')}>Preparar señal de video <span aria-hidden="true">→</span></a>
		</div>
	</section>

	<div class="overview-metrics">
		{#each metrics as metric (metric.label)}
			<div class="overview-card metric">
				<span class="metric-symbol">{@render icon(metric.icon)}</span>
				<div class="metric-copy">
					<h2>{metric.label}</h2><strong>{metric.count}</strong>
					<p>{#if metric.icon === icons.session}<span class="finished-count">↑ +{finalized}</span> finalizadas{:else}{metric.detail}{/if}</p>
				</div>
				{#if metric.trend}
					<svg class="metric-trend" viewBox="0 0 48 26" aria-hidden="true" style:color={metric.color}>
						<defs><linearGradient id={'trend-' + metric.color.slice(1)} x2="0" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="currentColor" stop-opacity=".3"/><stop offset="100%" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
						<path d={metric.trend + ' L48 26 H0 Z'} fill={'url(#trend-' + metric.color.slice(1) + ')'} stroke="none"/>
						<path d={metric.trend}/>
					</svg>
				{/if}
			</div>
		{/each}
	</div>
	{#if failed}<p role="status">No se pudieron cargar las evidencias y los informes guardados.</p>{/if}

	<div class="overview-columns">
		<section class="overview-card activity-card">
			<header class="section-heading">
				<div>{@render icon(icons.chart)}<div><h2>Actividad de sesiones</h2><p>Sesiones registradas por día</p></div></div>
				<div class="activity-period">{@render icon('M3 5h18v16H3zM7 3v4m10-4v4M3 10h18')}<select aria-label="Periodo de actividad" bind:value={period}><option value={7}>Últimos 7 días</option><option value={14}>Últimos 14 días</option></select>{@render icon('m7 10 5 5 5-5')}</div>
			</header>
			<div class="activity">
				<div class="axis" aria-hidden="true">{#each [6,4,2,0] as tick}<span>{tick * step}</span>{/each}</div>
				<div class="plot"><div class="gridlines" aria-hidden="true"><span></span><span></span><span></span><span></span></div><ul class="bars" aria-label="Sesiones registradas por día">
					{#each activity as day, index (day.date)}
						<li aria-label={day.date + ': ' + day.count + ' sesiones'} title={day.date + ': ' + day.count + ' sesiones'}>
							<div class="bar-slot"><span class:today={index === activity.length - 1} style:height={day.count / (6 * step) * 100 + '%'}></span></div>
							<span aria-hidden="true">{day.label}</span>
						</li>
					{/each}
				</ul></div>
			</div>
		</section>

		<section class="overview-card">
			<header class="section-heading"><div>{@render icon(icons.layers)}<h2>Pendientes de revisión</h2></div></header>
			<ul class="pending">
				{#each [
					{ href: resolve('/findings'), count: loaded ? pending : '—', title: 'Evidencias sin revisar', detail: 'Revisar y agrupar capturas' },
					{ href: resolve('/reports'), count: loaded ? drafts : '—', title: 'Informes en borrador', detail: 'Completar informes de sesión' },
					{ href: resolve('/sessions'), count: prepared, title: 'Sesiones en preparación', detail: 'Consultar sesiones abiertas' }
				] as item (item.title)}
					<li><a href={item.href}><span class="pending-count">{item.count}</span><span><strong>{item.title}</strong><small>{item.detail}</small></span><span aria-hidden="true">›</span></a></li>
				{/each}
			</ul>
		</section>
	</div>

	<section class="overview-card recent-card">
		<header class="section-heading"><div>{@render icon('M12 2a10 10 0 1 0 .01 0zM12 6v6l4 2')}<h2>Sesiones recientes</h2></div><a href={resolve('/sessions')}>Ver todas →</a></header>
		{#if recent.length}
			<div class="recent-table"><table>
				<thead><tr><th scope="col">Sesión</th><th scope="col">Fecha</th><th scope="col">Fuente</th><th scope="col">Evidencias</th><th scope="col">Estado</th><th scope="col">Acciones</th></tr></thead>
				<tbody>
					{#each recent as session (session.id)}
						<tr>
							<th scope="row"><a href={resolve('/sessions/[id]', { id: session.id })}>{session.id.slice(0, 8)}</a></th>
							<td>{dateLabel.format(new Date(session.createdAt))}</td>
							<td><span class="recent-source">
								{@render icon(session.sourceType === 'camera' ? 'M3 6h4l2-2h6l2 2h4v14H3zM12 9a4 4 0 1 0 .01 0z' : 'M3 4h8l2 3h8v13H3zM10 10l5 3-5 3z')}
								{session.sourceType === 'camera' ? 'Capturadora' : 'Archivo'}
							</span></td>
							<td>{loaded ? evidence.filter(item => item.sessionId === session.id).length : '—'}</td>
							<td><span class="session-state" class:finished={session.status === 'finished'}>{#if session.status === 'finished'}{@render icon('M21 11v1a9 9 0 1 1-5-8m-7 7 3 3 9-9')}{/if}{statusLabel(session.status)}</span></td>
							<td><a href={resolve('/sessions/[id]', { id: session.id })} aria-label={'Abrir sesión ' + session.id.slice(0, 8)}>Abrir →</a></td>
						</tr>
					{/each}
				</tbody>
			</table></div>
		{:else}<p class="empty">Todavía no hay sesiones registradas.</p>{/if}
	</section>
</div>

<style>
	.overview { --card-radius: 16px; display: grid; gap: 1rem; padding: 1rem clamp(1rem,2.55vw,2.7rem); min-width:0; color: var(--text); }
	h1,h2,p,ul { margin: 0; }
	.overview-heading,.section-heading { display:flex; justify-content:space-between; align-items:center; gap: .75rem; flex-wrap:wrap; }
	h1 { font-size: clamp(1.8rem,3.4vw,2.7rem); line-height:1.12; }
	h2 { font-size: 1.3rem; line-height:1.2; }
	p,small { color: var(--muted); }
	.overview-heading p,.section-heading p { margin-top:.25rem; }
	.station { position:relative; isolation:isolate; overflow:hidden; border-radius:20px; color:white; background:linear-gradient(125deg,#103967,#04254d 72%,#09498b); }
	.station-art { position:absolute; inset:0 0 0 auto; height:100%; aspect-ratio: 2.65; max-width:46%; background-size:auto 523%; background-position: 97% 21.7%; background-repeat:no-repeat; mask-image:linear-gradient(to right, transparent,black 20%); }
	.station-copy { position:relative; padding:1.1rem clamp(1rem,3.5vw,3rem); }
	.station-copy > span,.station-copy .button { display:inline-flex; gap:.55rem; align-items:center; border-radius:999px; color:white; background:#235a93; border:1px solid #4184c5; }
	.station-copy > span { padding:.3rem .9rem; font-size:.8rem; font-weight:700; }
	.station-copy > span svg { width:1.25rem; height:1.25rem; }
	.station h2 { font-size:clamp(1.55rem,2.55vw,2.35rem); margin-top:.4rem; }
	.station p { color:white; margin:.3rem 0 .8rem; max-width:52%; }
	.overview-metrics,.overview-columns { display:grid; gap:1.2rem; }
	.overview-metrics { grid-template-columns:repeat(4,minmax(0,1fr)); }
	.overview-columns { grid-template-columns:minmax(0,1.72fr) minmax(0,1fr); }
	.overview-card { min-width:0; border:1px solid var(--line); border-radius:var(--card-radius); background:var(--surface); padding:1rem 1.2rem; box-shadow:0 5px 12px #102a5610; }
	.metric { display:flex; gap:.85rem; align-items:center; }
	.metric div { border-inline-start:1px solid var(--line); padding-inline-start:.85rem; }
	.metric h2 { font-size:.95rem; font-weight:600; }
	.metric strong { display:block; font-size:2rem; line-height:1.15; margin:.2rem 0; }
	.metric p,.pending small { font-size:.9rem; }
	.metric-symbol { display:grid; place-items:center; flex:none; width:3.25rem; height:3.25rem; background:var(--selection); color:var(--blue); border-radius:.75rem; }
	svg { width:1.55rem; height:1.55rem; flex:none; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
	.metric-symbol svg { width:1.9rem; height:1.9rem; }
	.section-heading > div { display:flex; gap:.7rem; align-items:flex-start; }
	.section-heading svg,.section-heading a,.recent-table a { color:var(--blue); }
	.activity { --plot: 6.4rem; display:flex; gap:.6rem; margin-top:1rem; }
	.axis { display:flex; height:var(--plot); flex-direction:column; justify-content:space-between; font-size:.75rem; color:var(--muted); }
	.bars { list-style:none; flex:1; min-width:0; display:flex; padding:0; }
	.bars li { flex:1; min-width:0; text-align:center; font-size:.75rem; color:var(--muted); }
	.bar-slot { height:var(--plot); display:flex; justify-content:center; align-items:flex-end; background:repeating-linear-gradient(to top,var(--line) 0 1px,transparent 1px calc(100% / 6)); }
	.bar-slot span { width:70%; background:#98c3f9; border-radius:6px 6px 2px 2px; }
	.bar-slot .today { background:#0054eb; }
	.pending { padding:0; list-style:none; margin-top:.6rem; }
	.pending li+li { border-top:1px solid var(--line); }
	.pending a { display:grid; grid-template-columns:auto 1fr auto; align-items:center; gap:.75rem; padding:.55rem 0; text-decoration:none; }
	.pending a:hover strong { text-decoration:underline; }
	.pending small { display:block; }
	.pending-count { min-width:2.8rem; padding:.5rem; text-align:center; border-radius:.6rem; background:var(--selection); color:var(--blue); font-weight:750; }
	.pending li:first-child .pending-count { background:#ffead5; color:#92400e; }
	.recent-table { overflow:auto; margin-top:.85rem; }
	table { border-collapse:collapse; width:100%; min-width:36rem; text-align:left; }
	th,td { padding:.65rem .8rem; }
	thead { background:var(--selection); }
	tbody tr+tr { border-top:1px solid var(--line); }
	.session-state { display:inline-block; border-radius:999px; padding:.2rem .65rem; background:var(--selection); white-space:nowrap; }
	.finished { background:#dcf0e4; color:#146034; }
	.empty { padding:1rem 0; }
	@media(max-width:1120px) { .overview-metrics { grid-template-columns:repeat(2,minmax(0,1fr)); } }
	@media(max-width:800px) { .overview-columns { grid-template-columns:1fr; } .station-art { display:none; } .station p { max-width:none; } }
	@media(max-width:480px) { .overview-metrics { grid-template-columns:1fr; } }

	.station { min-height: 180px; }
	.station-copy { padding-block: .9rem; }
	.station-copy .button { background: #fff; color: #102a56; border-color: #fff; }
	.overview-card { padding-block: .8rem; }
	.metric { min-height: 102px; }
	.metric div { border-inline-start: 0; padding-inline-start: .25rem; }
	.recent-table tbody th { color: var(--blue); }
	.recent-table tr > :is(th,td) { padding-block: .45rem; }

	.activity-card { padding: 1rem 1.2rem .85rem; }
	.activity-card .section-heading { align-items: flex-start; }
	.activity-card .section-heading > div { gap: .55rem; }
	.activity-card .section-heading p { font-size: .85rem; }
	.activity-period { position: relative; display: flex; align-items: center; }
	.activity-period svg { position: absolute; width: 1rem; height: 1rem; color: var(--muted); pointer-events: none; }
	.activity-period svg:first-child { inset-inline-start: .55rem; }
	.activity-period svg:last-child { inset-inline-end: .45rem; }
	.activity-period select { appearance: none; min-height: 2rem; padding: .3rem 1.65rem; border: 1px solid var(--line); border-radius: .65rem; background: var(--surface); color: var(--text); font-size: .8rem; font-weight: 600; box-shadow: 0 1px 3px #102a5618; }
	.activity { --plot: 5.75rem; margin-top: 1.35rem; padding-inline: .45rem; gap: .65rem; }
	.axis { transform: translateY(-.48em); height: calc(var(--plot) + 1em); font-weight: 650; }
	.plot { flex: 1; position: relative; min-width: 0; }
	.gridlines { position: absolute; inset: 0 0 auto; height: var(--plot); display: flex; flex-direction: column; justify-content: space-between; pointer-events: none; }
	.gridlines span { border-top: 1px dashed var(--line); }
	.gridlines span:last-child { border-top-style: solid; }
	.bars { position: relative; }
	.bars li > span { display: block; margin-top: .35rem; font-weight: 600; }
	.bar-slot { background: none; }
	.bar-slot span { width: 62%; background: #9cc6fa; border-radius: 7px 7px 0 0; }
	.bar-slot .today { background: #0865f4; }

	.overview-metrics { gap: .8rem; }
	.overview-card.metric { align-items: flex-start; min-height: 82px; padding: .65rem .9rem; gap: clamp(.5rem,1.2vw,1rem); border-radius: 14px; }
	.metric .metric-symbol { width: 2.75rem; height: 2.4rem; border-radius: .65rem; margin-top: .08rem; }
	.metric .metric-symbol svg { width: 1.5rem; height: 1.5rem; }
	.metric .metric-copy { flex: 1; padding: 0; min-width: 0; }
	.metric h2 { font-size: .78rem; line-height: 1.25; }
	.metric strong { font-size: 1.75rem; line-height: 1; margin-block: .22rem; }
	.metric p { font-size: .75rem; line-height: 1.25; }
	.finished-count { color: var(--positive); font-weight: 750; }
	.metric-trend { width: clamp(2rem,4.45vw,3rem); height: auto; align-self: center; stroke-width: 1.55; }
	@media (max-width: 1250px) and (min-width: 1121px) { .metric-trend { display: none; } }

	.overview-card.recent-card { padding: .95rem 1.2rem 1rem; }
	.recent-card .section-heading { gap: .45rem; }
	.recent-card .section-heading > div { align-items: center; gap: .55rem; }
	.recent-card h2 { font-size: 1rem; font-weight: 800; }
	.recent-card .section-heading svg { width: 1.2rem; height: 1.2rem; }
	.recent-card a { font-weight: 650; text-decoration: none; }
	.recent-card a:hover { text-decoration: underline; }
	.recent-card .recent-table { margin-top: .7rem; }
	.recent-card table { font-size: .8rem; table-layout: fixed; }
	.recent-card tr > :is(th, td) { padding: .5rem .6rem; line-height: 1.4; }
	.recent-card tr > :first-child { width: 16%; padding-inline-start: 1.5rem; }
	.recent-card tr > :nth-child(2) { width: 16%; }
	.recent-card tr > :nth-child(3) { width: 19%; }
	.recent-card tr > :nth-child(4) { width: 12%; text-align: center; }
	.recent-card tr > :nth-child(5) { width: 23%; padding-inline-start: 1.45rem; }
	.recent-card tr > :last-child { text-align: center; }
	.recent-card thead th { font-size: .73rem; font-weight: 650; color: var(--muted); }
	.recent-card thead th:first-child { border-radius: .5rem 0 0 .5rem; }
	.recent-card thead th:last-child { border-radius: 0 .5rem .5rem 0; }
	.recent-card tbody tr { border-bottom: 1px solid var(--line); }
	.recent-source, .recent-card .session-state { display: inline-flex; align-items: center; gap: .45rem; }
	.recent-source svg { width: 1.05rem; height: 1.05rem; color: var(--muted); }
	.recent-card .session-state { padding: .22rem .6rem; font-size: .73rem; font-weight: 700; }
	.recent-card .finished { background: #d0f8e8; color: #075c36; }
	.recent-card .session-state svg { width: .8rem; height: .8rem; }

	.overview { gap: clamp(1rem, 1.35vw, 1.5rem); padding: 1rem clamp(.75rem, 1.8vw, 1.6rem) 1.5rem; }
	.overview-heading h1 { font-size: clamp(1.55rem, 2.3vw, 1.95rem); }
	.overview-heading .button, .station .button { min-height: 2.3rem; padding: .4rem .85rem; }
	.station { min-height: 0; border-radius: 14px; }
	.station-copy { padding: clamp(1rem, 1.3vw, 1.35rem) clamp(.95rem, 2vw, 1.8rem); }
	.station h2 { font-size: clamp(1.3rem, 2vw, 1.75rem); }
	.station p { margin-bottom: .8rem; }
	.overview-columns, .overview-metrics { gap: clamp(.8rem, 1.1vw, 1.2rem); }
	.overview-columns h2 { font-size: 1.05rem; }
	.overview-card.metric { min-height: 0; padding: .85rem 1rem; }
	.pending a { padding-block: .6rem; }
</style>
