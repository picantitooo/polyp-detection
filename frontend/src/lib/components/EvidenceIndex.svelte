<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { useSessions } from '$lib/sessions/context.svelte';
	import { evidenceImage, listEvidence, listFindings, type Evidence, type Finding } from '$lib/sessions/evidence';

	let captures = $state<Evidence[]>([]);
	let loading = $state(true);
	let failed = $state(false);
	let query = $state('');
	let period = $state(0);
	let availability = $state('all');
	const sessions = useSessions();
	let groupPage = $state(1);
	let sessionQuery = $state('');
	let tab = $state<'all' | 'sessions'>('all');
	let classification = $state('');
	let page = $state(1);
	let selected = $state<string[]>([]);
	let findings = $state<Finding[]>([]);
	let preview = $state<Evidence | null>(null);
	let viewer = $state<HTMLDialogElement>(undefined!);
	let reviewed = $derived(new Set(findings.flatMap(item => item.evidenceIds)));
	let reviewedCount = $derived(captures.filter(item => reviewed.has(item.id)).length);
	const labelFor = (label: string) => label === 'hiperplasico' ? 'Hiperplásico' : label === 'adenoma' ? 'Adenoma' : label;
	let filtered = $derived(captures.filter(item =>
		(!classification || item.label === classification) &&
		(availability === 'all' || reviewed.has(item.id) === (availability === 'reviewed')) &&
		(!period || Date.parse(item.capturedAt) >= Date.now() - period * 86400000) &&
		(tab === 'sessions' || [item.id, item.sessionId, labelFor(item.label)].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
	).sort((a,b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt)));
	let pageCount = $derived(Math.max(1, Math.ceil(filtered.length / 8)));
	let current = $derived(Math.min(page, pageCount));
	let visible = $derived(filtered.slice((current - 1) * 8, current * 8));

	function exportCsv() {
		const quote = (value: string) => '"' + (/^[=+@\-\t\r\n]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"';
		const rows = [['Evidencia','Sesión','Fecha','Clasificación IA','Confianza (%)','Estado'], ...exportRows.map(item => [item.id,item.sessionId,item.capturedAt,labelFor(item.label),String(Math.round(item.confidence * 100)),reviewed.has(item.id) ? 'Revisada' : 'Pendiente'])];
		const url = URL.createObjectURL(new Blob(['\uFEFF', rows.map(row => row.map(quote).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = 'evidencias-endosight.csv';
		link.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
	let counts = $derived(captures.reduce((result, capture) => {
		result.set(capture.sessionId, (result.get(capture.sessionId) ?? 0) + 1);
		return result;
	}, new Map<string, number>()));
	let groups = $derived.by(() => {
		const bySession = new Map<string, Evidence[]>();
		for (const item of filtered) {
			if (!item.sessionId.toLowerCase().includes(sessionQuery.trim().toLowerCase())) continue;
			const group = bySession.get(item.sessionId);
			if (group) group.push(item);
			else bySession.set(item.sessionId, [item]);
		}
		return [...bySession].map(([id, items]) => ({ id, items, date: sessions.find(id)?.createdAt ?? items[0].capturedAt }));
	});
	let groupPages = $derived(Math.max(1, Math.ceil(groups.length / 6)));
	let shownGroupPage = $derived(Math.min(groupPage, groupPages));
	let visibleGroups = $derived(groups.slice((shownGroupPage - 1) * 6, shownGroupPage * 6));
	let exportRows = $derived(tab === 'sessions' ? groups.flatMap(group => group.items) : selected.length ? filtered.filter(item => selected.includes(item.id)) : filtered);

	onMount(() => {
		Promise.all([listEvidence(), listFindings()]).then(([items, reviews]) => { captures = items; findings = reviews; }).catch(() => (failed = true))
			.finally(() => (loading = false));
	});
</script>

{#snippet toolbarIcon(path: string)}
	<svg class="library-toolbar-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={path} /></svg>
{/snippet}
{#snippet documentIcon()}
	<svg class="detail-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h18v16H3zM3 17l5-5 4 4 3-3 6 6"/><circle cx="8" cy="8" r="1"/></svg>
{/snippet}

<header class="page-heading support-heading detail-banner evidence-index-banner">
	<svg class="detail-wave" viewBox="0 0 1000 140" preserveAspectRatio="none" aria-hidden="true"><path d="M0 140H320Q380 140 470 80T640 84T820 88T1000 81V140Z" /></svg>
	<svg class="evidence-banner-art" viewBox="0 0 120 110" aria-hidden="true">
		<g transform="rotate(14 76 61)"><rect x="51" y="22" width="56" height="82" rx="6" /><path d="M62 37h34m-34 10h34m-34 10h34"/></g>
		<g transform="rotate(-10 47 51)"><rect x="13" y="9" width="66" height="90" rx="7"/><rect x="24" y="24" width="44" height="35" rx="4"/><path d="m24 53 12-12 9 9 7-7 16 15M24 70h43m-43 10h36"/><circle cx="54" cy="34" r="4"/></g>
	</svg>
	<div class="library-title"><span class="detail-tile-icon">{@render documentIcon()}</span><div><h1>Biblioteca de evidencias</h1><p class="muted">Explora las capturas registradas durante la asistencia endoscópica.</p></div></div>
</header>

<div class="history-metrics library-metrics">
	{#each [
		['Evidencias totales', captures.length, 'total', 'm2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5'],
		['Sesiones con evidencia', counts.size, 'active', 'M3 5h7l2 3h9v12H3z'],
		['Revisadas', reviewedCount, 'finished', 'm4 12 5 5L20 6'],
		['Pendientes', captures.length - reviewedCount, 'prepared', 'M8 4v16m8-16v16']
	] as [title, count, tone, path] (title)}
		<div class="history-metric" data-tone={tone}><span class="detail-tile-icon"><svg class="detail-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={String(path)}/></svg></span><div>{title}<strong>{loading || failed ? '—' : count}</strong></div></div>
	{/each}
</div>

<section class="panel library">
	<header class="library-tabs">
		<button class:active={tab === 'all'} aria-pressed={tab === 'all'} onclick={() => (tab = 'all')}>{@render toolbarIcon('M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z')} Todas las evidencias ({captures.length})</button>
		<button class:active={tab === 'sessions'} aria-pressed={tab === 'sessions'} onclick={() => (tab = 'sessions')}><span class="library-folder">{@render toolbarIcon('M3 5h7l2 3h9v12H3z')}</span> Por sesión ({counts.size})</button>
		<button class="library-export" disabled={!exportRows.length} onclick={exportCsv}>{@render toolbarIcon('M12 3v12m-5-5 5 5 5-5M4 20h16')} Exportar CSV{tab === 'all' && selected.length ? ' (' + exportRows.length + ')' : ''}</button>
	</header>
	{#if loading}<p role="status">Cargando evidencias…</p>
	{:else if failed}<p role="alert">No se pudieron leer las evidencias guardadas.</p>
	{:else if tab === 'all'}
		<div class="library-filters">
			<input type="search" aria-label="Buscar evidencia" placeholder="Buscar evidencia…" bind:value={query} oninput={() => {page = 1; selected = [];}}/>
			<select aria-label="Clasificación" bind:value={classification} onchange={() => {page = 1; selected = [];}}>
				<option value="">Todas las clasificaciones</option>{#each [...new Set(captures.map(item => item.label))] as label (label)}<option value={label}>{labelFor(label)}</option>{/each}
			</select>
			<select aria-label="Estado de revisión" bind:value={availability} onchange={() => {page = 1; selected = [];}}><option value="all">Todos los estados</option><option value="reviewed">Revisadas</option><option value="pending">Pendientes</option></select>
			<select aria-label="Periodo" bind:value={period} onchange={() => {page = 1; selected = [];}}><option value={0}>Todo el periodo</option><option value={7}>Últimos 7 días</option><option value={30}>Últimos 30 días</option></select>
		</div>
		<div class="library-grid">
			{#each visible as item (item.id)}
				<article class:marked={selected.includes(item.id)}>
					<button class="library-thumb" aria-label={'Ampliar evidencia ' + item.id.slice(0,8)} onclick={() => {preview = item; viewer.showModal();}}><img src={evidenceImage(item)} alt="" loading="lazy"/></button>
					<input type="checkbox" aria-label={'Seleccionar evidencia ' + item.id.slice(0,8)} bind:group={selected} value={item.id}/>
					<strong>{item.id.slice(0,8)}</strong>
					<div><span data-label={item.label}>{labelFor(item.label)} (IA)</span><b aria-label={'Confianza ' + Math.round(item.confidence * 100) + '%'}>{Math.round(item.confidence * 100)}%</b></div>
				</article>
			{:else}<p class="muted">{captures.length ? 'No hay evidencias que coincidan con los filtros.' : 'Todavía no hay capturas guardadas.'}</p>{/each}
		</div>
		<footer class="library-pagination">
			<span role="status">{filtered.length ? 'Mostrando ' + ((current - 1) * 8 + 1) + ' – ' + ((current - 1) * 8 + visible.length) + ' de ' + filtered.length + ' evidencias' : '0 evidencias'}</span>
			{#if pageCount > 1}<nav aria-label="Páginas de evidencias">
				<button aria-label="Página anterior" disabled={current === 1} onclick={() => (page = current - 1)}>‹</button>
				{#each Array.from({ length: Math.min(pageCount, 3) }, (_, index) => Math.max(1, Math.min(current - 1, pageCount - 2)) + index) as number (number)}
					<button class:primary={number === current} aria-current={number === current ? 'page' : undefined} onclick={() => (page = number)}>{number}</button>
				{/each}
				{#if current < pageCount - 1 && pageCount > 3}<span>…</span><button onclick={() => (page = pageCount)}>{pageCount}</button>{/if}
				<button aria-label="Página siguiente" disabled={current === pageCount} onclick={() => (page = current + 1)}>›</button>
			</nav>{/if}
		</footer>
	{:else}
		<div class="library-filters group-filters">
			<div class="group-filter">{@render toolbarIcon('M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0z')}<input type="search" aria-label="Buscar sesión por ID" placeholder="Buscar sesión por ID…" bind:value={sessionQuery} oninput={() => (groupPage = 1)} /></div>
			<div class="group-filter">{@render toolbarIcon('M4 6h16v15H4zM8 3v5m8-5v5M4 10h16')}<select aria-label="Periodo de captura" bind:value={period} onchange={() => (groupPage = 1)}><option value={0}>Todas las fechas</option><option value={7}>Últimos 7 días</option><option value={30}>Últimos 30 días</option></select><span class="group-chevron">{@render toolbarIcon('m6 9 6 6 6-6')}</span></div>
			<div class="group-filter">{@render toolbarIcon('M3 12l9-9h8v8l-9 9zM16 7h.01')}<select aria-label="Clasificación" bind:value={classification} onchange={() => (groupPage = 1)}><option value="">Todas las clasificaciones</option>{#each [...new Set(captures.map(item => item.label))] as label (label)}<option value={label}>{labelFor(label)}</option>{/each}</select><span class="group-chevron">{@render toolbarIcon('m6 9 6 6 6-6')}</span></div>
			<div class="group-filter">{@render toolbarIcon('M2 12h5l3-7 4 14 3-7h5')}<select aria-label="Estado de revisión" bind:value={availability} onchange={() => (groupPage = 1)}><option value="all">Todos los estados</option><option value="reviewed">Revisadas</option><option value="pending">Pendientes</option></select><span class="group-chevron">{@render toolbarIcon('m6 9 6 6 6-6')}</span></div>
		</div>
		<div class="group-grid">
			{#each visibleGroups as group (group.id)}
				<article>
					<header><span class="detail-tile-icon"><svg class="detail-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h7l2 3h9v12H3z"/></svg></span>
						<div><h2>Sesión {group.id.slice(0,8)}</h2><time datetime={group.date}>{@render toolbarIcon('M4 6h16v15H4zM8 3v5m8-5v5M4 10h16M8 14h2m4 0h2m-8 3h2')}{new Date(group.date).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' })}</time></div>
						<span class="group-count">{group.items.length} {group.items.length === 1 ? 'evidencia' : 'evidencias'}</span>
					</header>
					<div class="group-previews">{#each group.items.slice(0,4) as item, position (item.id)}
						<span><img src={evidenceImage(item)} alt="" loading="lazy" />{#if position === 3 && group.items.length > 4}<strong aria-label={(group.items.length - 4) + ' evidencias más'}>+{group.items.length - 4}</strong>{/if}</span>
					{/each}</div>
					<a class="button" href={resolve('/sessions/[id]', { id: group.id }) + '?tab=evidence'}>Ver evidencias →</a>
				</article>
			{:else}<p class="muted">No hay sesiones con evidencias que coincidan con los filtros.</p>{/each}
		</div>
		<footer class="library-pagination">
			<span role="status">{groups.length ? 'Mostrando ' + ((shownGroupPage - 1) * 6 + 1) + ' – ' + ((shownGroupPage - 1) * 6 + visibleGroups.length) + ' de ' + groups.length + ' sesiones' : '0 sesiones'}</span>
			{#if groupPages > 1}<nav aria-label="Páginas de sesiones">
				<button aria-label="Página anterior" disabled={shownGroupPage === 1} onclick={() => (groupPage = shownGroupPage - 1)}>‹</button>
				{#each Array.from({ length: Math.min(groupPages, 3) }, (_, i) => Math.max(1, Math.min(shownGroupPage - 1, groupPages - 2)) + i) as number (number)}
					<button class:primary={shownGroupPage === number} aria-current={shownGroupPage === number ? 'page' : undefined} aria-label={'Página ' + number} onclick={() => (groupPage = number)}>{number}</button>
				{/each}
				<button aria-label="Página siguiente" disabled={shownGroupPage === groupPages} onclick={() => (groupPage = shownGroupPage + 1)}>›</button>
			</nav>{/if}
		</footer>
	{/if}
</section>

<dialog class="finding-viewer" bind:this={viewer} aria-label="Vista previa de evidencia" onclose={() => (preview = null)}>
	<button onclick={() => viewer.close()}>Cerrar</button>
	{#if preview}<img src={evidenceImage(preview)} alt="Captura guardada de la sesión"/>{/if}
</dialog>

<style>
	.library-title { display:flex; align-items:center; gap:1.1rem; }
	.library-title h1 { margin:0; font-size:clamp(1.5rem, 2.4vw, 2rem); }
	.library-title p { margin:.3rem 0 0; }
	.library-metrics { margin-block:.9rem 1.15rem; }
	.library .library-tabs,.library-pagination,.library-pagination nav { display:flex; align-items:center; flex-wrap:wrap; gap:.5rem; }
	.library { padding:0; overflow:hidden; }
	.library-tabs { border-bottom:1px solid var(--line); padding:.4rem 1rem 0; }
	.library-tabs button { background:transparent; border:0; border-radius:0; border-bottom:2px solid transparent; }
	.library-tabs button.active { border-color:var(--blue); color:var(--blue); font-weight:700; }
	.library-tabs .library-export { margin-inline-start:auto; margin-block-end:.4rem; color:var(--blue); border:1px solid color-mix(in srgb,var(--blue) 45%,var(--surface)); border-radius:9px; }
	.library-filters { display:grid; grid-template-columns:1.45fr repeat(3,1fr); gap:.8rem; padding:1rem; }
	.library-filters :is(input,select) { min-width:0; width:100%; border:1px solid color-mix(in srgb,var(--control-border) 50%,var(--surface)); border-radius:9px; }
	.library-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:1rem; padding:.35rem 1rem; }
	.library-grid > p { grid-column:1/-1; }
	.library-grid article { position:relative; min-width:0; border:1px solid var(--line); border-radius:12px; background:var(--sidebar); overflow:hidden; }
	.library-grid article.marked { outline:2px solid var(--blue); outline-offset:2px; }
	.library-thumb { display:block; width:100%; min-height:0; padding:0; border:0; overflow:hidden; border-radius:11px; }
	.library-thumb img { display:block; width:100%; aspect-ratio:2.65; object-fit:cover; }
	.library-thumb:focus-visible { outline-offset:-3px; }
	.library-grid input { position:absolute; inset:.6rem .6rem auto auto; width:1.15rem; height:1.15rem; accent-color:var(--blue); }
	.library-grid article > strong { display:block; padding:.25rem .6rem; }
	.library-grid article > div { display:flex; align-items:center; justify-content:space-between; gap:.3rem; padding:0 .6rem .55rem; }
	.library-grid article span,.library-grid article b { border-radius:999px; padding:.15rem .5rem; font-size:.78rem; }
	.library-grid article span { background:#eae1ff; color:#432292; font-weight:700; overflow-wrap:anywhere; }
	.library-grid article span[data-label='adenoma'] { background:#f8dfec; color:#771249; }
	.library-grid article span[data-label='hiperplasico'] { background:#dbeafe; color:#124da3; }
	.library-grid article b { background:var(--selection); }
	.library-pagination { justify-content:space-between; padding:1rem; color:var(--muted); }
	.library-pagination nav button { border:1px solid var(--line); border-radius:8px; min-width:2rem; min-height:2rem; padding:.2rem .4rem; }


	@media(max-width:850px) { .library-grid,.library-filters { grid-template-columns:repeat(2,minmax(0,1fr)); } }

	.group-filters { grid-template-columns: minmax(0,2.3fr) repeat(3,minmax(0,1fr)); }
	.group-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:.85rem; padding:0 1rem; }
	.group-grid > p { grid-column:1/-1; }
	.group-grid article { min-width:0; display:grid; gap:.7rem; padding:.7rem; border:1px solid var(--line); border-radius:14px; background:color-mix(in srgb,var(--selection) 26%,var(--surface)); box-shadow:0 2px 5px #102a5612; }

	.group-grid header { display:flex; align-items:center; gap:.65rem; flex-wrap:wrap; }
	.group-grid h2 { margin:0; font-size:1rem; }
	.group-grid time { color:var(--muted); font-size:.8rem; }
	.group-count { margin-inline-start:auto; padding:.23rem .55rem; border-radius:999px; background:var(--selection); color:var(--blue); font-size:.8rem; font-weight:700; }
	.group-previews { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:.42rem; align-self:start; }
	.group-previews span { position:relative; overflow:hidden; border-radius:8px; aspect-ratio:1.6; background:#142032; }
	.group-previews img { width:100%; height:100%; display:block; object-fit:cover; }
	.group-previews strong { position:absolute; inset:0; display:grid; place-items:center; background:#0c1426a8; color:white; }
	.group-grid .button { align-self:end; justify-content:center; min-height:2.25rem; padding:.25rem .6rem; border-color:color-mix(in srgb,var(--blue) 65%,var(--surface)); }
	.group-grid .button:not(.primary) { color:var(--blue); }
	@media(max-width:1150px) { .group-grid { grid-template-columns:repeat(2,minmax(0,1fr)); } }
	@media(max-width:850px) { .group-filters { grid-template-columns:repeat(2,minmax(0,1fr)); } }
	@media(max-width:540px) { .group-grid { grid-template-columns:1fr; } }

	.library-tabs button { display:inline-flex; align-items:center; gap:.55rem; font-size:.83rem; font-weight:700; padding:.35rem .85rem; }
	.library-toolbar-icon { width:1.1rem; height:1.1rem; flex:none; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linejoin:round; stroke-linecap:round; }
	.library-folder { display:grid; place-items:center; border-radius:9px; width:1.55rem; height:1.55rem; }
	.library-tabs .active .library-folder { background:var(--selection); }
	.group-filters { padding:.65rem .8rem .85rem; }
	.group-filter { position:relative; display:flex; align-items:center; min-width:0; }
	.group-filter > .library-toolbar-icon,.group-chevron { position:absolute; inset-inline-start:.7rem; color:var(--text); pointer-events:none; }
	.group-chevron { display:grid; place-items:center; inset-inline-start:auto; inset-inline-end:.55rem; }
	.group-chevron .library-toolbar-icon { width:.9rem; height:.9rem; }
	.group-filters .group-filter :is(input,select) { min-height:2.35rem; padding:.35rem .5rem .35rem 2.2rem; background:var(--surface); box-shadow:0 2px 4px #102a5618; font-size:.82rem; }
	.group-filters .group-filter select { appearance:none; padding-inline-end:1.65rem; font-weight:650; text-overflow:ellipsis; }
	@media (forced-colors: active) { .group-filters .group-filter select { appearance:auto; } .group-chevron { display:none; } }
	.group-grid .button:is(:hover, :focus-visible) {
		background: var(--blue);
		border-color: var(--blue);
		color: var(--on-accent);
	}

	.group-grid article { grid-template-rows: auto 1fr auto; gap: .62rem; padding: .55rem; }
	.group-grid header { display: grid; grid-template-columns: auto minmax(0,1fr) auto; gap: .62rem; align-items: start; }
	.group-grid header .detail-tile-icon { width: 2.25rem; height: 2.25rem; border-radius: .7rem; }
	.group-grid h2 { font-size: .92rem; font-weight: 800; overflow-wrap: anywhere; }
	.group-grid time { display: flex; align-items: center; gap: .3rem; margin-top: .15rem; line-height: 1.25; }
	.group-grid time .library-toolbar-icon { width: .9rem; height: .9rem; }
	.group-count { border-radius: .7rem; white-space: nowrap; margin: .15rem 0 0; }
	.group-previews { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .4rem; padding-inline: .23rem; }
	.group-previews span { aspect-ratio: 1.95; }
	.group-previews span:only-child { width: min(6.4rem,100%); grid-column: span 2; }
	.group-grid .button { display: flex; width: 100%; min-height: 1.95rem; border-radius: .55rem; font-weight: 750; }
	@media (max-width: 360px) { .group-grid header { grid-template-columns: auto minmax(0,1fr); } .group-count { grid-column: 2; justify-self: start; } }
</style>
