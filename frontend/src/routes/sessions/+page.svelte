<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { listEvidence } from '$lib/sessions/evidence';
	import { useSessions } from '$lib/sessions/context.svelte';
	import { durationSeconds, formatDuration, type SessionStatus } from '$lib/domain/sessions/session';

	const sessions = useSessions();
	const labels = { finished: 'Finalizada', active: 'En progreso', prepared: 'Pendiente' };
	const calendar = 'M4 6h16v15H4zM8 3v6m8-6v6M4 11h16';
	const states = [
		{ key: 'finished', label: 'Finalizadas', icon: 'm4 12 5 5L20 6' },
		{ key: 'active', label: 'En progreso', icon: 'm8 4 12 8-12 8z' },
		{ key: 'prepared', label: 'Pendientes', icon: 'M9 5v14m6-14v14' }
	] as const;

	let query = $state('');
	let source = $state<'all' | 'camera' | 'file'>('all');
	let evidenceCounts = $state<Map<string, number> | null>(null);
	let evidenceFailed = $state(false);
	onMount(() => {
		listEvidence().then(items => {
			const counts = new Map<string, number>();
			for (const item of items) counts.set(item.sessionId, (counts.get(item.sessionId) ?? 0) + 1);
			evidenceCounts = counts;
		}).catch(() => (evidenceFailed = true));
	});
	let filter = $state<SessionStatus | 'all'>('all');
	let selectedPage = $state(1);
	let newestFirst = $state(true);
	const pageSize = 4;
	let records = $derived(sessions.records.filter((record) =>
		(filter === 'all' || record.status === filter) &&
		(source === 'all' || record.sourceType === source) &&
		`${record.id} ${sourceLabel(record.sourceType)}`.toLowerCase().includes(query.trim().toLowerCase())
	).sort((a, b) => (newestFirst ? -1 : 1) * (Date.parse(a.createdAt) - Date.parse(b.createdAt))));
	let pages = $derived(Math.max(1, Math.ceil(records.length / pageSize)));
	let current = $derived(Math.min(selectedPage, pages));
	let visible = $derived(records.slice((current - 1) * pageSize, current * pageSize));
	let pageNumbers = $derived(Array.from({ length: Math.min(3, pages) }, (_, index) =>
		Math.max(1, Math.min(current - 1, pages - 2)) + index
	));

	function sourceLabel(source: 'camera' | 'file') {
		return source === 'camera' ? 'Capturadora' : 'Archivo de video';
	}
</script>

{#snippet icon(path: string)}
	<svg class="detail-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={path} /></svg>
{/snippet}

{#snippet metric(label: string, value: number, tone: string, path: string)}
	<div class="history-metric" data-tone={tone}>
		<span class="detail-tile-icon">{@render icon(path)}</span>
		<div>{label}<strong>{value}</strong></div>
		<svg class="history-metric-wave" viewBox="0 0 100 42" aria-hidden="true">
			<defs><linearGradient id={`session-wave-${tone}`} x2="0%" y2="100%"><stop stop-color="currentColor" stop-opacity=".26" /><stop offset="1" stop-color="currentColor" stop-opacity="0" /></linearGradient></defs>
			<path fill={`url(#session-wave-${tone})`} stroke="none" d="M1 39C17 39 19 16 39 22S69 37 99 3V42H1Z" />
			<path d="M1 39C17 39 19 16 39 22S69 37 99 3" />
		</svg>
	</div>
{/snippet}

<svelte:head><title>Sesiones · EndoSight</title></svelte:head>
{#if page.route.id === '/sessions'}
<div class="sessions-view">
	<header class="page-heading sessions-intro">
		<span class="detail-tile-icon">{@render icon(calendar)}</span>
		<div><h1>Sesiones</h1><p class="muted">Consulta y gestiona el historial de asistencias endoscópicas.</p></div>
		<a class="button primary" href={resolve('/sessions/new')}>＋ Nueva sesión</a>
	</header>
	<div class="history-metrics" aria-label="Resumen de sesiones">
		{@render metric('Total de sesiones', sessions.records.length, 'total', calendar)}
		{#each states as state (state.key)}
			{@render metric(state.label, sessions.records.filter((record) => record.status === state.key).length, state.key, state.icon)}
		{/each}
	</div>
	<section class="panel session-history" aria-labelledby="history-title">
		<div class="history-toolbar">
			<h2 id="history-title" class="home-card-title">{@render icon(calendar)} Historial de sesiones</h2>
			<div class="history-filters">
				<label class="visually-hidden" for="history-query">Buscar por sesión o fuente</label>
				<div class="history-search">
					{@render icon('M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z')}
					<input id="history-query" type="search" placeholder="Buscar sesión…" bind:value={query} oninput={() => (selectedPage = 1)} />
				</div>
				<div class="history-status-filter">
					{@render icon('M3 4h18v13H3zM8 21h8m-4-4v4')}
					<select aria-label="Filtrar por fuente" bind:value={source} onchange={() => (selectedPage = 1)}>
						<option value="all">Todas las fuentes</option><option value="camera">Capturadora</option><option value="file">Archivo de video</option>
					</select>
					<svg class="history-filter-chevron detail-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5" /></svg>
				</div>
				<div class="history-status-filter">
					{@render icon('M3 5h18l-7 8v5l-4 2v-7z')}
					<label class="visually-hidden" for="history-filter">Filtrar por estado</label>
					<select id="history-filter" bind:value={filter} onchange={() => (selectedPage = 1)}>
						<option value="all">Todos los estados</option>
						{#each states as state (state.key)}<option value={state.key}>{state.label}</option>{/each}
					</select>
					<svg class="history-filter-chevron detail-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5" /></svg>
				</div>
			</div>
		</div>
		{#if evidenceFailed}<p role="status" class="muted">No se pudo cargar el conteo de evidencias.</p>{/if}
		{#if visible.length}
			<div class="table-wrap">
				<table class="sessions-table">
					<thead><tr><th scope="col">Sesión</th><th scope="col" aria-sort={newestFirst ? 'descending' : 'ascending'}><button class="history-sort" onclick={() => { newestFirst = !newestFirst; selectedPage = 1; }}>Fecha y hora <span aria-hidden="true">{newestFirst ? '↓' : '↑'}</span></button></th><th scope="col">Fuente</th><th scope="col">Duración</th><th scope="col">Evidencias</th><th scope="col">Estado</th><th scope="col">Acciones</th></tr></thead>
					<tbody>
						{#each visible as session (session.id)}
							<tr>
								<th scope="row"><a href={resolve('/sessions/[id]', { id: session.id })}>{session.id.slice(0, 8)}</a></th>
								<td>{new Date(session.createdAt).toLocaleString('es-PE')}</td>
								<td><span class="history-cell-icon">{@render icon(session.sourceType === 'camera' ? 'M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z' : 'M3 5h7l2 3h9v12H3z')}{sourceLabel(session.sourceType)}</span></td>
								<td>{session.status === 'finished' ? formatDuration(durationSeconds(session)) : '—'}</td>
								<td>{evidenceCounts ? (evidenceCounts.get(session.id) ?? 0) : '—'}</td>
								<td><span class="session-pill history-cell-icon" data-tone={session.status}>{@render icon(states.find((item) => item.key === session.status)?.icon ?? calendar)}{labels[session.status]}</span></td>
								<td><a class="button session-open" aria-label={`Ver detalle de sesión ${session.id.slice(0, 8)}`} href={resolve('/sessions/[id]', { id: session.id })}>{@render icon('M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z')}Ver detalle</a></td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{:else}
			<div class="dashboard-empty"><h3>{sessions.records.length ? 'No hay coincidencias' : 'Aún no hay sesiones'}</h3><p class="muted">{sessions.records.length ? 'Prueba otra búsqueda o cambia el filtro.' : 'Crea una sesión para conectar la fuente de video.'}</p>{#if sessions.records.length}<button onclick={() => { query = ''; filter = 'all'; source = 'all'; selectedPage = 1; }}>Limpiar filtros</button>{/if}</div>
		{/if}
		<footer class="history-footer">
			<span role="status">Mostrando {visible.length ? (current - 1) * pageSize + 1 : 0}{visible.length > 1 ? ' – ' + ((current - 1) * pageSize + visible.length) : ''} de {records.length} sesiones</span>
			{#if pages > 1}
				<nav aria-label="Páginas del historial">
					<button aria-label="Página anterior" disabled={current === 1} onclick={() => (selectedPage = current - 1)}>‹</button>
					{#each pageNumbers as number (number)}
						<button class:primary={number === current} aria-current={number === current ? 'page' : undefined} aria-label={`Página ${number}`} onclick={() => (selectedPage = number)}>{number}</button>
					{/each}
					<button aria-label="Página siguiente" disabled={current === pages} onclick={() => (selectedPage = current + 1)}>›</button>
				</nav>
			{/if}
		</footer>
	</section>
</div>
{/if}

<style>
	.sessions-view { display: grid; gap: 1rem; }
	.sessions-intro { display: flex; align-items: center; gap: .85rem; margin: 0; flex-wrap: wrap; }
	.sessions-intro h1 { margin: 0; font-size: 1.95rem; font-weight: 800; }
	.sessions-intro p { margin: .15rem 0 0; }
	.sessions-intro .button { margin-inline-start: auto; }
	.sessions-intro .detail-tile-icon { width: 3.25rem; height: 3.25rem; }
	.sessions-view .history-metrics { margin: 0; gap: .85rem; }
	.sessions-view .history-metric { padding: .8rem; min-height: 6.2rem; }
	.sessions-view .session-history { padding: 1rem; border-radius: 16px; min-width: 0; }
	.sessions-view .history-toolbar { flex-wrap: wrap; gap: .75rem; margin-bottom: .8rem; }
	.sessions-view .history-toolbar .history-filters {
		display: grid;
		grid-template-columns: minmax(9rem, 1fr) max-content max-content;
		width: min(100%, 43rem);
		gap: .65rem;
	}
	.sessions-view .history-search input { width: 100%; }
	@media (max-width: 650px) {
		.sessions-view .history-toolbar .history-filters {
			grid-template-columns: repeat(3, minmax(0, 1fr));
			gap: .3rem;
		}
		.sessions-view .history-filters :is(input, select) {
			width: 100%;
			padding-inline-start: .4rem;
			font-size: .75rem;
			text-overflow: ellipsis;
		}
		.sessions-view .history-filters svg:not(.history-filter-chevron) { display: none; }
	}
	.sessions-view .history-filters :is(input, select) { min-height: 2.4rem; }
	.sessions-view .table-wrap { overflow-x: auto; border: 0; }
	.sessions-view table { min-width: 690px; }
	.sessions-view :is(td, th) { padding: .45rem .6rem; }
	.sessions-view tbody th { font-weight: 750; text-align: start; }
	.sessions-view tbody th a { color: var(--blue); }
	.sessions-view .session-open { min-height: 2.1rem; padding: .25rem .55rem; border-color: var(--blue); }
	.sessions-view .history-footer { margin-top: .85rem; }
</style>
