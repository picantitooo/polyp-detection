<script lang="ts">
	import { onMount } from 'svelte';
	import bannerWaves from '$lib/assets/illustrations/banner-waves.svg';
	import colon from '$lib/assets/colon-detection.png';
	import { resolve } from '$app/paths';
	import { createClientId } from '$lib/utils/client-id';
	import { evidenceImage, listEvidence, listFindings, saveFinding, updateFinding, type Evidence, type Finding } from '$lib/sessions/evidence';

	let { mode, sessionId = '' }: { mode: 'evidence' | 'findings'; sessionId?: string } = $props();
	let evidence = $state<Evidence[]>([]);
	let findings = $state<Finding[]>([]);
	let tab = $state<'captures' | 'saved'>('captures');
	let findingId = $state('');
	let findingQuery = $state('');
	let findingFilter = $state('');
	let capturePosition = $state(0);
	let medicalDecision = $state<NonNullable<Finding['review']>['decision']>('pending');
	let medicalNote = $state('');
	let reviewMessage = $state('');
	let activeId = $state('');
	let finalLabel = $state('');
	let chosenSession = $state('');
	let selected = $state<string[]>([]);
	let decision = $state<Finding['decision']>('Revisado');
	let note = $state('');
	let loading = $state(true);
	let saving = $state(false);
	let error = $state('');
	let query = $state('');
	let classification = $state('');
	let order = $state('recent');
	let pageSize = $state(10);
	let page = $state(1);
	let zoom = $state<Evidence | null>(null);
	let viewer = $state<HTMLDialogElement>(undefined!);
	let scope = $derived(sessionId || chosenSession);
	let availableSessions = $derived([...new Set(evidence.map((item) => item.sessionId))]);
	let scopedEvidence = $derived(evidence.filter((item) => !scope || item.sessionId === scope));
	let scopedFindings = $derived(findings.filter((item) => !scope || item.sessionId === scope));
	let registered = $derived(scopedFindings.filter(item => item.decision !== 'Descartado'));
	let matchingFindings = $derived(registered.filter((item, index) =>
		(!findingFilter || (item.review?.decision ?? 'pending') === findingFilter) &&
		[item.id, item.sessionId, item.classification ?? '', 'Hallazgo #' + (index + 1)].join(' ').toLowerCase().includes(findingQuery.trim().toLowerCase())
	));
	let openedFinding = $derived(matchingFindings.find(item => item.id === findingId));
	let findingCaptures = $derived(openedFinding ? evidence.filter(item => openedFinding?.evidenceIds.includes(item.id)) : []);
	let findingCapture = $derived(findingCaptures[capturePosition]);
	const reviewStates = { pending: 'Pendiente de revisión', confirmed: 'Confirmado', discarded: 'Descartado' };
	function chooseFinding(item: Finding) {
		findingId = item.id;
		capturePosition = 0;
		medicalDecision = item.review?.decision ?? 'pending';
		medicalNote = item.review?.note ?? item.note;
		reviewMessage = '';
	}
	async function storeMedicalReview(item: Finding) {
		if (saving) return;
		saving = true;
		reviewMessage = '';
		try {
			const updated = { ...$state.snapshot(item), review: { decision: medicalDecision, note: medicalNote.trim() } };
			await updateFinding(updated);
			findings = findings.map(entry => entry.id === item.id ? updated : entry);
			reviewMessage = 'Revisión guardada.';
		} catch {
			reviewMessage = 'No se pudo guardar la revisión.';
		} finally {
			saving = false;
		}
	}
	let unassigned = $derived(scopedEvidence.filter((item) =>
		!findings.some((finding) => finding.evidenceIds.includes(item.id))
	));
	let reviewed = $derived(scopedEvidence.length - unassigned.length);
	let filtered = $derived(scopedEvidence.filter((item) =>
		(!classification || item.label === classification) &&
		`${displayLabel(item.label)} ${item.sessionId}`.toLowerCase().includes(query.trim().toLowerCase())
	).sort((a, b) => order === 'confidence' ? b.confidence - a.confidence :
		(order === 'oldest' ? 1 : -1) * (Date.parse(a.capturedAt) - Date.parse(b.capturedAt))));
	let pageCount = $derived(Math.max(1, Math.ceil(filtered.length / pageSize)));
	let current = $derived(Math.min(page, pageCount));
	let visible = $derived(filtered.slice((current - 1) * pageSize, current * pageSize));
	let active = $derived(visible.find(item => item.id === activeId) ?? visible[0]);
	let activeReview = $derived(findings.find(item => item.evidenceIds.includes(active?.id ?? '')));
	let finalClassification = $derived(finalLabel || active?.label || '');

	function displayLabel(label: string) {
		return label === 'hiperplasico' ? 'Hiperplásico' : label === 'adenoma' ? 'Adenoma' : label;
	}

	function exportResults() {
		const quote = (value: string | number) => {
			const raw = String(value);
			const safe = /^[=+@\-\t\r\n]/.test(raw) ? "'" + raw : raw;
			return '"' + safe.replaceAll('"', '""') + '"';
		};
		const rows = [['Sesión', 'Fecha', 'Clasificación IA', 'Confianza (%)', 'Detección (%)'],
			...filtered.map((item) => [item.sessionId, item.capturedAt, displayLabel(item.label),
				Math.round(item.confidence * 100), Math.round(item.detectionConfidence * 100)])];
		const url = URL.createObjectURL(new Blob(['\uFEFF', rows.map((row) => row.map(quote).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = 'evidencias-endosight.csv';
		link.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}

	onMount(() => {
		if (mode === 'evidence') pageSize = 5;
		else if (!sessionId) pageSize = 8;
		Promise.all([listEvidence(), mode === 'findings' ? listFindings() : Promise.resolve([])])
			.then(([items, reviews]) => {
				evidence = items.sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt));
				findings = reviews;
				chosenSession = '';
			})
			.catch(() => (error = 'No se pudo leer el registro local.'))
			.finally(() => (loading = false));
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		await register();
	}

	async function register(discard = false) {
		if (!sessionId && selected.length && (!active || !selected.includes(active.id))) return;
		const ids = selected.length || sessionId ? selected : active ? [active.id] : [];
		const reviewSession = scope || unassigned.find((item) => ids.includes(item.id))?.sessionId;
		if (!reviewSession) return;
		const evidenceIds = unassigned.filter((item) => item.sessionId === reviewSession && ids.includes(item.id)).map((item) => item.id);
		if (!evidenceIds.length || saving) return;
		saving = true;
		error = '';
		try {
			const finding = { id: createClientId(), sessionId: reviewSession, evidenceIds, decision: discard ? 'Descartado' as const : decision, note: note.trim(), ...(!sessionId && !discard ? { classification: finalClassification } : {}) };
			await saveFinding(finding);
			findings = [finding, ...findings];
			selected = [];
			note = '';
			finalLabel = '';
		} catch {
			error = 'No se pudo guardar la revisión.';
		} finally {
			saving = false;
		}
	}
</script>

{#snippet reviewIcon(path: string)}
	<svg class="review-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={path}/></svg>
{/snippet}

{#snippet card(item: Evidence)}
	<img src={evidenceImage(item)} alt="Recorte de la región marcada por la IA" loading="lazy" />
	<div>
		<strong>{displayLabel(item.label)}</strong>
		<p class="hint">{new Date(item.capturedAt).toLocaleString('es-PE')}{item.videoSeconds !== null ? ` · ${Math.floor(item.videoSeconds)} s de señal` : ''}</p>
		<p class="hint">Clasificación IA {Math.round(item.confidence * 100)} % · Detección {Math.round(item.detectionConfidence * 100)} %</p>
	</div>
{/snippet}

{#if error}<p role="alert" class="error">{error}</p>{/if}
{#if loading}
	<p role="status">Cargando registros…</p>
{:else if !error || evidence.length}
	{#if !sessionId && availableSessions.length && mode === 'evidence'}
		<label>Sesión
			<select bind:value={chosenSession} onchange={() => (selected = [])} disabled={saving}>
				{#if mode === 'evidence'}<option value="">Todas las sesiones</option>{/if}
				{#each availableSessions as id (id)}<option value={id}>{id.slice(0, 8)}</option>{/each}
			</select>
		</label>
	{/if}
	{#if mode === 'findings' && !sessionId}
		<div class="review-workspace">
			<header class="review-heading"><img class="review-heading-waves" src={bannerWaves} alt="" /><svg class="review-heading-colon" viewBox="0 0 280 230" fill="none" aria-hidden="true"><g><path d="M82 35c-24-10-43 11-34 31 3 8 10 12 16 16-12 10-10 29 4 36-10 11-5 31 10 35-3 18 20 27 32 14l12 29c5 13 17 22 31 23 15 1 29-7 35-21l13-31c13 13 35 4 32-14 15-4 20-24 10-35 14-7 16-26 4-36 6-4 13-8 16-16 9-20-10-41-34-31-21 8-37 1-53-2-15-3-31-3-46 2-16 3-32 10-53 2Z" fill="#e6efff" stroke="#3979dc" stroke-width="4" stroke-linejoin="round"/><path d="M82 35c11 13 27 12 42 7 11-4 23-4 34 0 15 5 31 6 42-7M61 82c10 9 22 11 34 5m90 0c12 6 24 4 34-5M61 118c11 9 23 10 34 4m90 0c11 6 23 5 34-4M78 153c9 6 18 6 27 0m70 0c9 6 18 6 27 0" stroke="#78a6ee" stroke-width="3" stroke-linecap="round"/></g></svg><span class="detail-tile-icon">{@render reviewIcon('m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5')}</span><div><h1>Revisión de hallazgos</h1><p>Revisa, valida y clasifica las detecciones identificadas por la IA.</p></div></header>
			<div class="review-metrics">
				{#each [{icon:'m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',label:'Evidencias totales',count:scopedEvidence.length},{icon:'M8 4v16m8-16v16',label:'Pendientes de revisión',count:unassigned.length},{icon:'m4 12 5 5L20 6',label:'Revisadas',count:reviewed},{icon:'M6 4a2 2 0 0 0-3 2v9a3 3 0 0 0 3 3m0-10v6M6 4c4 2 8 2 12 0a2 2 0 0 1 3 2v8a4 4 0 0 1-4 4h-2v4h-3v-4a3 3 0 0 1 3-3h3V8c-4 2-8 2-12 0',label:'Hallazgos registrados',count:scopedFindings.filter(item => item.decision !== 'Descartado').length}] as metric, index (metric.label)}
					<div data-tone={index}><span aria-hidden="true">{@render reviewIcon(metric.icon)}</span><div>{metric.label}<strong>{metric.count}</strong>{#if index === 0}<small>{scope ? 'En esta sesión' : 'En todas las sesiones'}</small>{/if}</div></div>
				{/each}
			</div>
			<div class="review-columns" class:saved-layout={tab === 'saved'}>
				<section class="review-surface">
					<div class="review-tabs">
						<button class:chosen={tab === 'captures'} aria-pressed={tab === 'captures'} onclick={() => (tab = 'captures')}>{@render reviewIcon('M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z')} Evidencias ({scopedEvidence.length})</button>
						<button class:chosen={tab === 'saved'} aria-pressed={tab === 'saved'} onclick={() => { if (tab !== 'saved') findingId = ''; tab = 'saved'; }}>{@render reviewIcon('M3 5h7l2 3h9v12H3z')} Hallazgos ({scopedFindings.filter(item => item.decision !== 'Descartado').length})</button>
						<button class="review-export" onclick={exportResults} disabled={!filtered.length}>↓ Exportar CSV</button>
					</div>
					{#if tab === 'captures'}
						<div class="review-filters">
							<div class="review-search">{@render reviewIcon('M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0z')}<input type="search" aria-label="Buscar evidencia" placeholder="Buscar evidencia…" bind:value={query} oninput={() => (page = 1)} /></div>
							<select aria-label="Filtrar por sesión" bind:value={chosenSession} onchange={() => { selected = []; page = 1; finalLabel = ''; }}>
								<option value="">Todas las sesiones</option>{#each availableSessions as id (id)}<option value={id}>{id.slice(0, 8)}</option>{/each}
							</select>
							<select aria-label="Filtrar por clasificación" bind:value={classification} onchange={() => (page = 1)}>
								<option value="">Todas las clasificaciones</option>{#each [...new Set(evidence.map(item => item.label))] as value (value)}<option value={value}>{displayLabel(value)}</option>{/each}
							</select>
							<select aria-label="Ordenar por" bind:value={order} onchange={() => (page = 1)}><option value="recent">Más recientes</option><option value="oldest">Más antiguas</option><option value="confidence">Mayor confianza</option></select>
						</div>
						<div class="review-gallery">
							{#each visible as item (item.id)}
								<article class:current-capture={active?.id === item.id}>
									<button class="review-thumb" aria-label={'Revisar captura ' + item.id.slice(0, 8)} onclick={() => { activeId = item.id; finalLabel = ''; note = ''; }}><img src={evidenceImage(item)} alt="" loading="lazy" /></button>
									{#if unassigned.includes(item)}<input class="review-select" type="checkbox" aria-label={'Agrupar captura ' + item.id.slice(0, 8)} bind:group={selected} value={item.id} disabled={saving || (selected.length > 0 && !selected.includes(item.id) && !scopedEvidence.some(other => selected.includes(other.id) && other.sessionId === item.sessionId))} />{/if}
									<strong>{item.id.slice(0, 8)}</strong><div><span class="review-classification" data-label={item.label.toLowerCase()}>{displayLabel(item.label)} (IA)</span><b>{Math.round(item.confidence * 100)}%</b></div>
								</article>
							{:else}<p class="muted">{evidence.length ? 'No hay coincidencias.' : 'Todavía no hay evidencias guardadas.'}</p>{/each}
						</div>
						<footer class="review-pagination"><span role="status">{filtered.length ? 'Mostrando ' + ((current - 1) * pageSize + 1) + ' – ' + ((current - 1) * pageSize + visible.length) + ' de ' + filtered.length + ' evidencias' : '0 evidencias'}</span>
							<nav aria-label="Paginación de evidencias"><button aria-label="Página anterior" disabled={current === 1} onclick={() => (page = current - 1)}>‹</button>{#each Array.from({ length: Math.min(pageCount, 3) }, (_, index) => Math.max(1, Math.min(current - 1, pageCount - 2)) + index) as number (number)}
								<button class:primary={number === current} aria-label={'Página ' + number} aria-current={number === current ? 'page' : undefined} onclick={() => (page = number)}>{number}</button>
							{/each}
							{#if pageCount > 3 && current < pageCount - 1}<span aria-hidden="true">…</span><button aria-label={'Página ' + pageCount} onclick={() => (page = pageCount)}>{pageCount}</button>{/if}<button aria-label="Página siguiente" disabled={current === pageCount} onclick={() => (page = current + 1)}>›</button></nav>
						</footer>
					{:else}
						<div class="registered-layout" class:has-selection={!!openedFinding}>
							<div class="registered-list">
								<div class="registered-filters">
									<input type="search" aria-label="Buscar hallazgo" placeholder="Buscar hallazgo…" bind:value={findingQuery}/>
									<select aria-label="Filtrar por revisión" bind:value={findingFilter}><option value="">Todos los estados</option>{#each Object.entries(reviewStates) as [value, label] (value)}<option {value}>{label}</option>{/each}</select>
								</div>
								{#each matchingFindings as finding (finding.id)}
									<button class="registered-item" class:chosen={openedFinding?.id === finding.id} aria-pressed={openedFinding?.id === finding.id} disabled={saving} onclick={() => chooseFinding(finding)}>
										{@render reviewIcon('M3 4h7l10 10-6 6L3 9zM7 8h.01')}
										<span><strong>Hallazgo #{registered.indexOf(finding) + 1}</strong><small> Sospecha: {displayLabel(finding.classification ?? evidence.find(item => finding.evidenceIds.includes(item.id))?.label ?? 'Sin clasificación')}</small></span>
										<b>{finding.evidenceIds.length} {finding.evidenceIds.length === 1 ? 'captura' : 'capturas'}</b>
									</button>
								{:else}<p class="muted">{registered.length ? 'No hay coincidencias.' : 'Todavía no hay hallazgos registrados.'}</p>{/each}
							</div>
							{#if openedFinding}
								<section class="registered-detail" aria-label="Detalle del hallazgo">
									<header><span class="registered-symbol">{@render reviewIcon('M3 4h7l10 10-6 6L3 9zM7 8h.01')}</span><div><h2>Hallazgo #{registered.indexOf(openedFinding) + 1}</h2><a href={resolve('/sessions/[id]', {id: openedFinding.sessionId}) + '?tab=evidence'}>{openedFinding.evidenceIds.length} {openedFinding.evidenceIds.length === 1 ? 'evidencia asociada' : 'evidencias asociadas'}</a>{#if openedFinding.classification || findingCapture} <span class="registered-suspicion">· Sospecha: <b>{displayLabel(openedFinding.classification ?? findingCapture?.label ?? '')}</b></span>{/if}</div><b class="registered-status" data-state={openedFinding.review?.decision ?? 'pending'}>{reviewStates[openedFinding.review?.decision ?? 'pending']}</b></header>
									{#if findingCapture}
										<div class="registered-evidence">
											<div class="registered-image"><button class="review-enlarge" aria-label="Ampliar captura" onclick={() => {zoom = findingCapture; viewer.showModal();}}><img src={evidenceImage(findingCapture)} alt="Evidencia asociada al hallazgo"/><span class="registered-expand">{@render reviewIcon('M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6')}</span></button>
												<nav aria-label="Navegar capturas"><button aria-label="Captura anterior" disabled={capturePosition === 0} onclick={() => capturePosition--}>‹</button><span>{capturePosition + 1} de {findingCaptures.length}</span><button aria-label="Captura siguiente" disabled={capturePosition >= findingCaptures.length - 1} onclick={() => capturePosition++}>›</button></nav>
											</div>
											<section class="registered-box"><h3>{@render reviewIcon('M3 4h18v16H3zM3 17l5-5 4 4 4-5 5 6M8 8h.1')} Detalle de la evidencia</h3><dl>
												<dt>Tiempo en señal</dt><dd>{findingCapture.videoSeconds === null ? 'No disponible' : findingCapture.videoSeconds.toFixed(2) + ' s'}</dd>
												<dt>Clasificación IA</dt><dd><span class="registered-class">{displayLabel(findingCapture.label)}</span></dd>
												<dt>Confianza (clasificación)</dt><dd>{Math.round(findingCapture.confidence * 100)} % <progress aria-label="Confianza de clasificación" max="1" value={findingCapture.confidence}></progress></dd>
												<dt>Confianza (detección)</dt><dd>{Math.round(findingCapture.detectionConfidence * 100)} % <progress aria-label="Confianza de detección" max="1" value={findingCapture.detectionConfidence}></progress></dd>
											</dl></section>
										</div>
									{:else}<p class="muted">No se encontraron las capturas asociadas.</p>{/if}
									<div class="registered-box"><h3>{@render reviewIcon('M4 3v6a5 5 0 0 0 10 0V3m-9 0H2m12 0h2M9 14v3a4 4 0 0 0 8 0v-3m0 0a2 2 0 1 0 .01 0z')} Revisión médica</h3><div class="registered-review">
										<fieldset disabled={saving}><legend>Decisión <span aria-hidden="true">*</span></legend><div class="registered-choices">{#each [{id:'pending',label:'Pendiente'},{id:'confirmed',label:'Confirmar'},{id:'discarded',label:'Descartar'}] as option (option.id)}
											<button class:chosen={medicalDecision === option.id} data-choice={option.id} aria-pressed={medicalDecision === option.id} onclick={() => medicalDecision = option.id as typeof medicalDecision}>{@render reviewIcon(option.id === 'pending' ? 'M12 3a9 9 0 1 0 .01 0zM12 9a3 3 0 1 0 .01 0z' : option.id === 'confirmed' ? 'M12 3a9 9 0 1 0 .01 0zM8 12l3 3 5-6' : 'M12 3a9 9 0 1 0 .01 0zM9 9l6 6m0-6-6 6')}{option.label}</button>
										{/each}</div></fieldset>
										<label>Observación (opcional)<span class="registered-note"><textarea bind:value={medicalNote} maxlength={Math.max(500, openedFinding.review?.note.length ?? openedFinding.note.length)} disabled={saving} placeholder="Añade una observación sobre esta evidencia…"></textarea><small>{medicalNote.length}/{Math.max(500, openedFinding.review?.note.length ?? openedFinding.note.length)}</small></span></label>
									</div></div>
									<footer><div><button disabled={saving || matchingFindings.indexOf(openedFinding) <= 0} onclick={() => { const i = matchingFindings.findIndex(item => item.id === findingId); if (i > 0) chooseFinding(matchingFindings[i - 1]); }}>← Anterior</button><button disabled={saving || matchingFindings.indexOf(openedFinding) >= matchingFindings.length - 1} onclick={() => { const i = matchingFindings.findIndex(item => item.id === findingId); if (matchingFindings[i + 1]) chooseFinding(matchingFindings[i + 1]); }}>Siguiente →</button></div><div><button disabled={saving} onclick={() => findingId = ''}>Cancelar</button><button class="primary" disabled={saving} onclick={() => openedFinding && storeMedicalReview(openedFinding)}>✓ Guardar revisión</button></div></footer>
									{#if reviewMessage}<p role="status">{reviewMessage}</p>{/if}
								</section>
							{/if}
						</div>
					{/if}
				</section>
				{#if tab === 'captures'}<section class="review-surface review-detail">
					<header><h2>Revisión de evidencia</h2>{#if active && tab === 'captures'}<small>{active.id.slice(0, 8)}</small>{/if}</header>
					{#if active && tab === 'captures'}
						<button class="review-enlarge" aria-label="Ampliar evidencia" onclick={() => { zoom = active; viewer.showModal(); }}><img src={evidenceImage(active)} alt="Captura seleccionada" /></button>
						<div class="review-prediction">{@render reviewIcon('M12 3l1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3zm7 11v6m-3-3h6M5 3v4M3 5h4')}<div><strong>Predicción de la IA</strong><span>{displayLabel(active.label)}</span></div><small><b>{Math.round(active.confidence * 100)}%</b> de confianza</small></div>
						{#if selected.length}<p class="hint">{selected.length} capturas seleccionadas para agrupar. {selected.includes(active.id) ? 'La clasificación se aplica al grupo.' : 'Abre una de las capturas seleccionadas para continuar.'}</p>{/if}
						{#if !activeReview || selected.length}
							<label><span>Clasificación final <b class="review-required" aria-hidden="true">*</b></span><select required value={finalClassification} onchange={event => (finalLabel = event.currentTarget.value)}><option value="adenoma">Adenoma</option><option value="hiperplasico">Hiperplásico</option>{#if active.label !== 'adenoma' && active.label !== 'hiperplasico'}<option value={active.label}>{displayLabel(active.label)}</option>{/if}</select></label>
							<label><span>Notas <span class="review-optional">(opcional)</span></span><textarea placeholder="Agrega observaciones sobre este hallazgo…" rows="3" maxlength="1000" bind:value={note}></textarea></label>
							<div class="review-actions"><button disabled={saving || (selected.length > 0 && !selected.includes(active.id))} onclick={() => register(true)}>Descartar</button><button class="primary" disabled={saving || (selected.length > 0 && !selected.includes(active.id))} onclick={() => register()}>{@render reviewIcon('m4 12 5 5L20 6')} Registrar hallazgo</button></div>
						{:else}<p role="status">{activeReview.decision}{activeReview.classification ? ' · ' + displayLabel(activeReview.classification) : ''}</p>{#if activeReview.note}<p>{activeReview.note}</p>{/if}{/if}
					{:else}<p class="muted">Abre una captura desde Evidencias para revisarla aquí.</p>{/if}
				</section>{/if}
			</div>
		</div>
	{:else if mode === 'evidence' && !sessionId}
		{#if !scopedEvidence.length}<p class="muted">Todavía no hay evidencias guardadas.</p>{/if}
		<ul class="evidence-grid">
			{#each scopedEvidence as item (item.id)}
				<li class="panel">{@render card(item)}{#if !sessionId}<a class="text-link" href={resolve('/sessions/[id]', { id: item.sessionId })}>Sesión {item.sessionId.slice(0, 8)}</a>{/if}</li>
			{/each}
		</ul>
	{:else}
		<div class:panel={!!sessionId} class="findings-results">
		<div class="findings-toolbar">
			<span class="detail-tile-icon" aria-hidden="true"><svg class="detail-icon" viewBox="0 0 24 24"><path d="M3 4h18v16H3zM3 17l5-5 4 4 3-3 6 6"/><circle cx="8" cy="8" r="1"/></svg></span>
			<div><h2>{mode === 'evidence' ? 'Evidencia de la sesión' : sessionId ? 'Hallazgos detectados' : 'Revisión de hallazgos'}</h2><p class="muted">{mode === 'evidence' ? 'Capturas relevantes del video con su información de análisis.' : 'Revisa, filtra y valida las detecciones identificadas por la IA.'}</p></div>
			<input type="search" aria-label={mode === 'evidence' ? 'Buscar evidencia' : 'Buscar hallazgo o sesión'} placeholder={mode === 'evidence' ? 'Buscar evidencia…' : 'Buscar hallazgo…'} bind:value={query} oninput={() => (page = 1)} />
			<select aria-label="Filtrar por clasificación" bind:value={classification} onchange={() => (page = 1)}>
				<option value="">Todas las clasificaciones</option>
				{#each [...new Set(scopedEvidence.map((item) => item.label))] as label (label)}<option value={label}>{displayLabel(label)}</option>{/each}
			</select>
			<select aria-label="Ordenar evidencias" bind:value={order} onchange={() => (page = 1)}>
				<option value="recent">Más recientes</option><option value="oldest">Más antiguas</option><option value="confidence">Mayor confianza</option>
			</select>
			{#if query || classification}<button onclick={() => { query = ''; classification = ''; page = 1; }}>Limpiar filtros</button>{/if}
			<button class:primary={!!sessionId} onclick={exportResults} disabled={!filtered.length}>↓ Exportar CSV</button>
		</div>
		<div class="findings-banner" class:session-findings-metrics={!!sessionId}>
			{#if !sessionId}
			<svg class="findings-wave" viewBox="0 0 1000 130" preserveAspectRatio="none" aria-hidden="true"><path d="M0 130H430C530 130 550 12 650 55S720 105 805 50 940 43 1000 75V130Z"/><path d="M440 130C560 130 630 12 730 26S820 98 910 50 970 37 1000 54V130Z"/></svg>
			<img src={colon} alt="" />
			<div class="findings-reviewed">Revisadas<strong>{reviewed}</strong><small>de {scopedEvidence.length} evidencias</small></div>
			{:else}
				<div>{mode === 'evidence' ? 'Total de evidencias' : 'Detecciones de la sesión'}<strong>{scopedEvidence.length}</strong></div>
			{/if}
			<div>Hiperplásico<strong>{scopedEvidence.filter((item) => item.label === 'hiperplasico').length}</strong></div>
			<div>Adenoma<strong>{scopedEvidence.filter((item) => item.label === 'adenoma').length}</strong></div>
		</div>
		{#if !visible.length}<p class="muted">{scopedEvidence.length ? 'No hay coincidencias.' : 'Todavía no hay evidencias para revisar.'}</p>{/if}
			<form onsubmit={submit}>
				<fieldset disabled={saving}>
					<legend class="visually-hidden">Selecciona recortes de la misma región para crear un hallazgo</legend>
					<div class="findings-grid">
						{#each visible as item (item.id)}
							<article class="panel finding-tile">
								<button type="button" class="finding-preview" aria-label="Ampliar captura" onclick={() => { zoom = item; viewer.showModal(); }}>
									<img src={evidenceImage(item)} alt="" loading="lazy" />
									<span aria-hidden="true">⌕</span>
									{#if item.videoSeconds !== null}<small>{Math.floor(item.videoSeconds)} s</small>{/if}
								</button>
								<strong class="session-pill" class:finding-adenoma={item.label === 'adenoma'}>{displayLabel(item.label)}</strong>
								<p class="hint">{new Date(item.capturedAt).toLocaleString('es-PE')}</p>
								{#if mode === 'evidence'}
									<p class="hint">Clasificación IA: {Math.round(item.confidence * 100)} %</p>
									<p class="hint">Detección: {Math.round(item.detectionConfidence * 100)} %</p>
								{:else}
								<p class="hint">Clasificación IA: {Math.round(item.confidence * 100)} % · Detección: {Math.round(item.detectionConfidence * 100)} %</p>
								{#if unassigned.includes(item)}
									<label class="finding-select"><input type="checkbox" bind:group={selected} value={item.id}
										disabled={selected.length > 0 && !scopedEvidence.some((other) => selected.includes(other.id) && other.sessionId === item.sessionId)} /> Seleccionar para revisión</label>
								{:else}<small>Con revisión guardada</small>{/if}
								{/if}
							</article>
						{/each}
					</div>
					{#if mode === 'findings' && selected.length}
					<div class="panel">
					<p>Agrupa recortes de la misma región en un hallazgo.</p>
					<label>Decisión
						<select bind:value={decision}><option>Revisado</option><option>Descartado</option><option>No concluyente</option></select>
					</label>
					<label>Observación <textarea bind:value={note} maxlength="1000" rows="3"></textarea></label>
					<button class="primary" disabled={!selected.length || saving}>Guardar hallazgo</button>
					</div>
					{/if}
				</fieldset>
			</form>
		<div class="history-footer findings-pagination">
			<span role="status">{filtered.length ? `Mostrando ${(current - 1) * pageSize + 1}–${(current - 1) * pageSize + visible.length} de ${filtered.length} evidencias` : '0 evidencias'}</span>
			<nav aria-label="Paginación de evidencias">
				<label class="findings-page-size">Por página <select aria-label="Evidencias por página" bind:value={pageSize} onchange={() => (page = 1)}><option value={5}>5</option><option value={10}>10</option><option value={20}>20</option></select></label>
				<button disabled={current <= 1} onclick={() => (page = current - 1)} aria-label="Página anterior">‹</button>
				{#each Array.from({ length: Math.min(3, pageCount) }, (_, index) => Math.max(1, Math.min(current - 1, pageCount - 2)) + index) as number (number)}
					<button class:primary={number === current} aria-current={number === current ? 'page' : undefined} aria-label={`Página ${number}`} onclick={() => (page = number)}>{number}</button>
				{/each}
				<button disabled={current >= pageCount} onclick={() => (page = current + 1)} aria-label="Página siguiente">›</button>
			</nav>
		</div>
		</div>
		{#if mode === 'findings' && scopedFindings.length}
		<details class="panel saved-findings-group" open>
		<summary>Hallazgos guardados</summary>
		{#each scopedFindings as finding (finding.id)}
			<details class="panel saved-finding">
				<summary>
					<strong>{finding.decision}</strong>
					<span class="session-pill">{finding.evidenceIds.length} {finding.evidenceIds.length === 1 ? 'evidencia' : 'evidencias'}</span>
					{#if !sessionId}<small>Sesión {finding.sessionId.slice(0, 8)}</small>{/if}
				</summary>
				{#if finding.note}<p>{finding.note}</p>{/if}
				<ul class="evidence-grid">
					{#each scopedEvidence.filter((item) => finding.evidenceIds.includes(item.id)) as item (item.id)}
						<li>{@render card(item)}</li>
					{/each}
				</ul>
			</details>
		{/each}
		</details>
		{/if}
	{/if}
	<p class="hint">{mode === 'evidence' ? 'Las capturas se guardan en este navegador.' : 'Los recortes y las revisiones se guardan en este navegador.'}</p>
{/if}
<dialog class="finding-viewer" bind:this={viewer} aria-label="Captura de evidencia" onclose={() => (zoom = null)}>
	<button onclick={() => viewer.close()}>Cerrar</button>
	{#if zoom}<img src={evidenceImage(zoom)} alt="Recorte de la región marcada por la IA" />{/if}
</dialog>

<style>
	.review-workspace { display:grid; gap: 1rem; }
	.review-heading,.review-detail header { display:flex; align-items:center; gap:.85rem; }
	.review-heading h1,.review-heading p,.review-detail h2 { margin:0; }
	.review-heading h1 { font-size:1.65rem; }
	.review-heading p { color:var(--muted); }
	.review-metrics { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:.85rem; }
	.review-metrics > div { display:flex; gap:.9rem; align-items:flex-start; padding:.8rem; background:var(--surface); border:1px solid var(--line); border-radius:12px; font-weight:700; }
	.review-metrics > div > span { padding:.45rem; width:2.75rem; height:2.75rem; text-align:center; border-radius:50%; background:var(--selection); color:var(--blue); font-size:1.25rem; }
	.review-metrics [data-tone="1"] > span { background:#fff0d5; color:#9a5300; }
	.review-metrics [data-tone="2"] > span { background:#dcf6e7; color:#08733d; }
	.review-metrics [data-tone="3"] > span { background:#ede5ff; color:#5624ad; }
	.review-metrics strong,.review-metrics small { display:block; }
	.review-metrics strong { font-size:1.9rem; }
	.review-columns { display:grid; grid-template-columns:minmax(0,1.95fr) minmax(0,1fr); gap:.65rem; align-items:start; }
	.review-surface { background:var(--surface); border:1px solid var(--line); border-radius:14px; min-width:0; overflow:hidden; }
	.review-tabs,.review-pagination,.review-pagination nav { display:flex; align-items:center; gap:.5rem; flex-wrap:wrap; }
	.review-tabs { padding:.55rem .85rem 0; border-bottom:1px solid var(--line); }
	.review-tabs button { border-radius:0; border:0; border-bottom:2px solid transparent; }
	.review-tabs .chosen { border-color:var(--blue); color:var(--blue); }
	.review-tabs .review-export { margin-inline-start:auto; border:1px solid var(--blue); border-radius:8px; min-height:2rem; margin-bottom:.4rem; }
	.review-filters { display:grid; grid-template-columns:1.3fr .95fr 1.12fr .9fr; gap:.55rem; padding:.75rem; }
	.review-filters :is(input,select) { min-width:0; width:100%; min-height:2.25rem; padding:.35rem .5rem; font-size:.83rem; }
	.review-gallery { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:.65rem; padding:.65rem .75rem; }
	.review-gallery article { position:relative; border:1px solid var(--line); border-radius:10px; padding:.35rem; background:var(--sidebar); font-size:.8rem; min-width:0; }
	.review-gallery .current-capture { outline:2px solid var(--blue); }
	.review-thumb,.review-enlarge { display:block; min-height:0; width:100%; padding:0; overflow:hidden; border:0; border-radius:8px; }
	.review-thumb img,.review-enlarge img { display:block; width:100%; aspect-ratio:16/9; object-fit:cover; background:#121929; }
	.review-enlarge img { object-fit:contain; }
	.review-select { position:absolute; inset:.6rem .6rem auto auto; accent-color:var(--blue); width:1.2rem; height:1.2rem; min-height:0; }
	.review-gallery article > strong { display:block; margin-top:.3rem; }
	.review-gallery article > div { display:flex; justify-content:space-between; align-items:center; gap:.2rem; flex-wrap:wrap; }
	.review-gallery article span,.review-gallery article b,.review-prediction span,.review-detail header small { border-radius:8px; padding:.15rem .35rem; background:var(--selection); color:var(--blue); font-size:.75rem; }
	.review-pagination { justify-content:space-between; padding:.65rem .85rem; color:var(--muted); font-size:.82rem; }
	.review-pagination button { min-height:2rem; }
	.review-detail { display:grid; gap:.75rem; padding:.85rem; }
	.review-detail header,.review-prediction { justify-content:space-between; }
	.review-detail h2 { font-size:1.1rem; }
	.review-prediction { display:flex; align-items:center; gap:.35rem; padding:.6rem; background:var(--selection); border-radius:8px; }
	.review-prediction span { display:block; }
	.review-detail label { display:grid; gap:.25rem; font-weight:650; }
	.review-detail :is(select,textarea) { width:100%; }
	.review-actions { display:grid; grid-template-columns:1fr 1.4fr; gap:.6rem; }
	@media(max-width:1100px) { .review-filters { grid-template-columns:repeat(2,minmax(0,1fr)); } }
	@media(max-width:850px) { .review-columns { grid-template-columns:1fr; } }
	@media(max-width:620px) { .review-metrics,.review-gallery { grid-template-columns:repeat(2,minmax(0,1fr)); } }

	.review-icon { width: 1.45rem; height: 1.45rem; fill: none; stroke: currentColor; stroke-width: 1.85; stroke-linecap: round; stroke-linejoin: round; }
	.review-heading { gap: 1.15rem; }
	.review-heading .detail-tile-icon { width: 3.5rem; height: 3.5rem; border-radius: 1rem; }
	.review-heading h1 { font-size: clamp(1.5rem, 2vw, 2rem); font-weight: 800; }
	.review-metrics { gap: 1rem; }
	.review-metrics > div { min-height: 6rem; padding: .8rem 1.15rem; align-items: center; box-shadow: 0 2px 5px #102a560a; }
	.review-metrics > div > span { display: grid; place-items: center; flex: none; width: 3.05rem; height: 3.05rem; }
	.review-metrics strong { line-height: 1.1; margin-top: .3rem; }
	.review-metrics small { font-weight: 400; color: var(--muted); }
	.review-metrics [data-tone="0"] { background: color-mix(in srgb, #dbeafe 22%, var(--surface)); }
	.review-metrics [data-tone="1"] { background: color-mix(in srgb, #ffedcf 25%, var(--surface)); }
	.review-metrics [data-tone="2"] { background: color-mix(in srgb, #d8f8e5 27%, var(--surface)); }
	.review-metrics [data-tone="3"] { background: color-mix(in srgb, #ebdfff 25%, var(--surface)); }
	.review-surface { box-shadow: 0 2px 5px #102a560a; }
	.review-tabs button { display: inline-flex; align-items: center; gap: .45rem; }
	.review-tabs .review-icon { width: 1.15rem; height: 1.15rem; }
	.review-filters { border-bottom: 1px solid var(--line); }
	.review-gallery { gap: .9rem; padding: .9rem; }
	.review-detail { padding: 1rem; gap: .9rem; }
	.review-enlarge img { aspect-ratio: 2.15; }
	.review-prediction { background: color-mix(in srgb, #e8defe 35%, var(--surface)); }
	.review-detail textarea { resize: vertical; }
	.review-pagination button { min-width: 2rem; padding-inline: .35rem; }
	@media (max-width: 620px) { .review-metrics > div { padding: .55rem; gap: .45rem; } .review-metrics > div > span { width: 2rem; height: 2rem; } }

	.review-detail { gap: .75rem; padding: .95rem; }
	.review-detail header { gap: .5rem; }
	.review-detail header small { font-weight: 650; white-space: nowrap; }
	.review-detail .review-enlarge { border-radius: .65rem; }
	.review-detail .review-prediction { justify-content: flex-start; gap: .55rem; padding: .55rem .65rem; }
	.review-prediction > .review-icon { flex: none; color: #6540e8; width: 1.05rem; height: 1.05rem; align-self: flex-start; }
	.review-prediction strong { display: block; font-size: .88rem; }
	.review-prediction span { display: inline-block; border-radius: 999px; margin-top: .14rem; background: color-mix(in srgb, #ae8aff 25%, var(--surface)); color: var(--text); font-weight: 650; }
	.review-prediction > small { margin-inline-start: auto; align-self: end; background: var(--surface); padding: .2rem .4rem; border-radius: .45rem; color: var(--muted); text-align: center; }
	.review-prediction small b { color: var(--blue); }
	.review-detail label { font-size: .82rem; }
	.review-required { color: var(--negative, #bc2033); }
	.review-optional { font-weight: 400; }
	.review-detail :is(select, textarea) { min-height: 2.1rem; padding: .4rem .55rem; border-radius: .5rem; font-size: .82rem; }
	.review-detail textarea { min-height: 3.8rem; }
	.review-actions { grid-template-columns: minmax(0, .85fr) minmax(0, 1.15fr); }
	.review-actions button { min-height: 2.45rem; padding: .35rem .45rem; font-weight: 750; }
	.review-actions .primary { display: flex; align-items: center; justify-content: center; gap: .35rem; }
	.review-actions .review-icon { width: 1rem; height: 1rem; flex: none; }

	.review-gallery {
		column-gap: .8rem;
		row-gap: 1rem;
	}
	.review-gallery article {
		padding: .35rem;
		border-radius: .7rem;
		background: color-mix(in srgb, var(--selection) 28%, var(--surface));
		box-shadow: 0 1px 3px #102a5610;
	}
	.review-gallery .current-capture {
		outline: 2px solid var(--blue);
		outline-offset: 2px;
		box-shadow: 0 0 0 5px color-mix(in srgb, var(--blue) 12%, transparent);
	}
	.review-gallery .review-thumb {
		border-radius: .55rem;
	}
	.review-gallery .review-select {
		inset: .65rem .65rem auto auto;
		margin: 0;
	}
	.review-gallery article > strong {
		padding-inline: .25rem;
		line-height: 1.3;
	}
	.review-gallery article > div {
		padding: .15rem .25rem .1rem;
	}
	.review-gallery article .review-classification {
		border-radius: 999px;
		padding: .16rem .42rem;
		background: #ebe5ff;
		color: #4221a9;
		font-weight: 650;
	}
	.review-gallery article .review-classification[data-label='adenoma'] {
		background: #f9ddf0;
		color: #69134d;
	}
	.review-gallery article .review-classification[data-label='hiperplasico'] {
		background: #dbebff;
		color: #0849ac;
	}
	.review-gallery article b {
		background: #e4e9f1;
		color: #111c34;
		font-variant-numeric: tabular-nums;
	}
	@media (forced-colors: active) {
		.review-gallery .current-capture { outline-color: Highlight; }
	}

	.review-tabs { padding: .35rem .65rem 0; border-bottom: 1px solid var(--line); }
	.review-tabs button { background: transparent; box-shadow: none; }
	.review-tabs .review-export { border-color: color-mix(in srgb, var(--blue) 48%, var(--surface)); color: var(--blue); }
	.review-filters { gap: .55rem; padding: .65rem .85rem; }
	.review-filters :is(input, select) {
		border: 1px solid color-mix(in srgb, var(--control-border) 48%, var(--surface));
		border-radius: .5rem;
		background-color: var(--surface);
		box-shadow: none;
	}
	.review-filters :is(input, select):hover { border-color: var(--control-border); }
	.review-filters :is(input, select):focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
	.review-search { position: relative; min-width: 0; }
	.review-search .review-icon { position: absolute; inset-inline-start: .55rem; top: 50%; transform: translateY(-50%); width: 1rem; height: 1rem; pointer-events: none; color: var(--muted); }
	.review-search input { padding-inline-start: 1.85rem; }
	@media (forced-colors: active) {
		.review-filters :is(input, select) { border-color: CanvasText; }
		.review-filters :is(input, select):focus-visible { outline-color: Highlight; }
	}

	.review-pagination {
		padding: .85rem 1rem 1rem;
		gap: .65rem 1rem;
	}
	.review-pagination nav { gap: .35rem; margin-inline-start: auto; }
	.review-pagination nav button {
		display: grid;
		place-items: center;
		min-height: 1.85rem;
		min-width: 1.85rem;
		padding: 0 .3rem;
		border: 0;
		border-radius: .5rem;
		background: color-mix(in srgb, var(--selection) 55%, var(--surface));
		color: var(--text);
		box-shadow: none;
		font-weight: 700;
	}
	.review-pagination nav button.primary { background: var(--blue); color: var(--on-accent); }
	.review-pagination nav button:is(:first-child, :last-child) { background: transparent; font-size: 1.25rem; }
	.review-pagination nav button:not(:disabled):not(.primary):hover { background: var(--selection); }
	.review-pagination nav span { padding-inline: .25rem; }
	.review-pagination nav button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
	@media (forced-colors: active) {
		.review-pagination nav button.primary { background: Highlight; color: HighlightText; }
	}
	.review-detail :is(select, textarea, .review-actions button:not(.primary)) {
		border: 1px solid color-mix(in srgb, var(--control-border) 48%, var(--surface));
		background-color: var(--surface);
		box-shadow: none;
	}
	.review-detail .review-actions .primary { border-color: transparent; }
	.review-detail :is(select, textarea, button):focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}
	@media (forced-colors: active) {
		.review-detail :is(select, textarea, .review-actions button:not(.primary)) { border-color: CanvasText; }
	}

	.review-columns.saved-layout { grid-template-columns:minmax(0,1fr); }
	.review-heading { padding:.85rem 1rem; background:linear-gradient(115deg,var(--surface),var(--selection)); border-radius:14px; }
	.registered-layout { display:grid; gap:1rem; padding:.85rem; }
	.registered-layout.has-selection { grid-template-columns:minmax(0,1fr) minmax(0,2.65fr); }
	.registered-list,.registered-detail { display:grid; align-content:start; gap:.65rem; min-width:0; }
	.has-selection .registered-list { padding-inline-end:.75rem; border-inline-end:1px solid var(--line); }
	.registered-filters { display:grid; grid-template-columns:minmax(0,1.5fr) minmax(0,1fr); gap:.45rem; }
	.registered-filters :is(input,select),.registered-review textarea { width:100%; min-width:0; border:1px solid var(--line); border-radius:9px; }
	.registered-item { display:flex; align-items:center; gap:.6rem; text-align:start; padding:.65rem; border:1px solid var(--line); background:var(--surface); border-radius:10px; }
	.registered-item.chosen,.registered-choices .chosen { border-color:var(--blue); background:var(--selection); color:var(--blue); }
	.registered-item small { display:block; color:var(--muted); }
	.registered-item b,.registered-status { margin-inline-start:auto; padding:.25rem .55rem; border-radius:12px; font-size:.8rem; background:var(--selection); color:var(--blue); }
	.registered-status[data-state="pending"] { background:#fff0d9; color:#824400; }
	.registered-status[data-state="confirmed"] { background:#def6e8; color:#126436; }
	.registered-detail header,.registered-detail footer,.registered-detail footer div { display:flex; justify-content:space-between; align-items:center; gap:.5rem; flex-wrap:wrap; }
	.registered-detail header,.registered-box { padding:.75rem; background:color-mix(in srgb,var(--selection) 35%,var(--surface)); border:1px solid var(--line); border-radius:12px; }
	.registered-detail :is(h2,h3,p) { margin:0; }
	.registered-evidence,.registered-review { display:grid; gap:.75rem; grid-template-columns:minmax(0,1fr) minmax(0,1.15fr); }
	.registered-image { position:relative; }
	.registered-image nav { position:absolute; bottom:.55rem; left:50%; transform:translateX(-50%); display:flex; align-items:center; gap:.5rem; background:#101c2bd9; color:white; border-radius:12px; padding:.2rem; white-space:nowrap; }
	.registered-image nav button { min-height:1.65rem; padding:.1rem .5rem; }
	.registered-box dl { display:grid; grid-template-columns:1fr 1fr; gap:.45rem; font-size:.85rem; margin-bottom:0; }
	.registered-box dd { margin:0; }
	.registered-box progress { width:min(50%,8rem); accent-color:var(--blue); }
	.registered-review { margin-top:.6rem; }
	.registered-review fieldset { border:0; padding:0; margin:0; min-width:0; }
	.registered-choices { display:flex; gap:.35rem; flex-wrap:wrap; }
	.registered-choices button,.registered-detail footer button { border-color:var(--line); border-radius:9px; padding:.35rem .55rem; }
	.registered-review textarea { display:block; min-height:4.1rem; margin-top:.25rem; }
	@media(max-width:1050px) { .registered-layout.has-selection,.registered-evidence,.registered-review { grid-template-columns:minmax(0,1fr); } .has-selection .registered-list { border:0; padding:0; } }

	.registered-detail header { justify-content:flex-start; background:var(--surface); }
	.registered-detail h2 { font-size:1.12rem; }
	.registered-symbol { display:grid; place-items:center; color:var(--blue); background:var(--selection); border-radius:12px; width:2.6rem; height:2.6rem; }
	.registered-suspicion,.registered-detail header a { font-size:.8rem; color:var(--muted); }
	.registered-class,.registered-suspicion b { background:#eae2ff; color:#4b22af; padding:.18rem .55rem; border-radius:999px; font-weight:650; }
	.registered-image .review-enlarge img { aspect-ratio:2.12; }
	.registered-expand { position:absolute; inset:.45rem .45rem auto auto; color:white; background:#111a27b8; padding:.3rem; border-radius:8px; }
	.registered-expand .review-icon { display:block; width:1rem; height:1rem; }
	.registered-box h3 { display:flex; align-items:center; gap:.55rem; font-size:.98rem; }
	.registered-box h3 .review-icon { color:var(--blue); }
	.registered-box dl { gap:0; grid-template-columns:minmax(0,1fr) minmax(0,1fr); }
	.registered-box dl > * { border-top:1px solid var(--line); padding:.35rem .15rem; }
	.registered-box dd { display:flex; align-items:center; gap:.45rem; min-width:0; font-weight:700; }
	.registered-box progress { flex:1; min-width:0; height:.55rem; }
	.registered-review legend { margin-bottom:.3rem; }
	.registered-review legend span { color:var(--negative); }
	.registered-choices button { display:inline-flex; align-items:center; gap:.45rem; }
	.registered-choices .review-icon { width:1rem; height:1rem; }
	.registered-choices [data-choice='pending'] .review-icon { color:var(--blue); }
	.registered-choices [data-choice='confirmed'] .review-icon { color:#008b3c; }
	.registered-choices [data-choice='discarded'] .review-icon { color:#d52039; }
	.registered-note { position:relative; display:block; }
	.registered-note textarea { padding-bottom:1.35rem; }
	.registered-note small { position:absolute; inset:auto .55rem .2rem auto; color:var(--muted); pointer-events:none; }
	.registered-detail footer { border-top:1px solid var(--line); padding-top:.55rem; }

	.review-heading { position:relative; isolation:isolate; overflow:hidden; min-height:82px; background:linear-gradient(105deg,var(--selection),color-mix(in srgb,var(--blue) 8%,var(--surface))); }
	.review-heading-waves,.review-heading-colon { position:absolute; z-index:-1; pointer-events:none; }
	.review-heading-waves { inset:0; width:100%; height:100%; object-fit:fill; }
	.review-heading-colon { inset:auto 8.5% -.5rem auto; width:8.25rem; height:auto; }
	.review-heading .detail-tile-icon { border-radius:50%; background:color-mix(in srgb,var(--blue) 11%,var(--selection)); }
	@media (max-width:680px), (forced-colors:active) { .review-heading-colon,.review-heading-waves { display:none; } }
	:global([data-contrast='high']) :is(.review-heading-colon,.review-heading-waves) { display:none; }
</style>
