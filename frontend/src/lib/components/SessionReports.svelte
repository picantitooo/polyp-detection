<script lang="ts">
	import { onMount } from 'svelte';
	import waves from '$lib/assets/illustrations/banner-waves.svg';

	import { resolve } from '$app/paths';
	import { useSessions } from '$lib/sessions/context.svelte';
	import { durationSeconds, formatDuration, statusLabel } from '$lib/domain/sessions/session';
	import { addReport, evidenceImage, listEvidence, listFindings, listReports, saveReport, type Evidence, type Finding } from '$lib/sessions/evidence';
	import { createClientId } from '$lib/utils/client-id';
	import { reportLabels, reviewLabels, reviewComplete, type ReviewDecision, type SessionReport } from '$lib/application/sessions/session-report';

	const sessions = useSessions();
	let evidence = $state<Evidence[]>([]);
	let findings = $state<Finding[]>([]);
	let reports = $state<SessionReport[]>([]);
	let draft = $state<SessionReport | null>(null);
	let saving = $state(false);
	let dirty = $state(false);
	let message = $state('');
	let newestFirst = $state(true);
	let confirmFinal = $state(false);
	let listPage = $state(1);
	let query = $state('');
	let filter = $state('');
	let loading = $state(true);
	let failed = $state(false);
	let draftPicker = $state<HTMLDialogElement>(undefined!);

	function exportReportList() {
		const quote = (value: string) => '"' + (/^[=+@\-\t\r\n]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"';
		const data = [['Informe', 'Sesión', 'Fecha de generación', 'Estado'], ...rows.map(item =>
			[item.id, item.session.id, item.createdAt, reportLabels[item.status]])];
		const url = URL.createObjectURL(new Blob(['\uFEFF', data.map(row => row.map(quote).join(';')).join('\r\n')], {type:'text/csv;charset=utf-8'}));
		const link = document.createElement('a');
		link.href = url;
		link.download = 'informes-endosight.csv';
		link.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
	let rows = $derived(reports.filter((item) =>
		(!filter || item.status === filter) && `${item.id} ${item.session.id}`.toLowerCase().includes(query.trim().toLowerCase())
	).sort((a, b) => (newestFirst ? -1 : 1) * a.createdAt.localeCompare(b.createdAt)));
	let listPages = $derived(Math.max(1, Math.ceil(rows.length / 8)));
	let currentListPage = $derived(Math.min(listPage, listPages));
	let listRows = $derived(rows.slice((currentListPage - 1) * 8, currentListPage * 8));
	let session = $derived(draft?.session);
	let captures = $derived(evidence.filter((item) => draft?.evidenceIds.includes(item.id))
		.sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt)));
	let reviews = $derived(findings.filter((item) => draft?.reviewIds?.includes(item.id)));
	let reviewedCount = $derived(captures.filter((item) =>
		(draft?.validations[item.id]?.decision ?? 'pending') !== 'pending').length);
	let highlighted = $derived(captures.filter((item) => {
		const group = reviews.find((review) => review.evidenceIds.includes(item.id));
		return !group || captures.find((capture) => group.evidenceIds.includes(capture.id))?.id === item.id;
	}).slice(0, 5));
	let enlarged = $state<Evidence | null>(null);
	let viewer = $state<HTMLDialogElement>(undefined!);

	onMount(() => {
		const showList = (event: Event) => {
			if (!draft) return;
			event.preventDefault();
			closeReport();
		};
		window.addEventListener('endosightreportslist', showList);
		return () => window.removeEventListener('endosightreportslist', showList);
	});

	onMount(() => {
		Promise.all([listEvidence(), listFindings(), listReports()])
			.then(async ([items, saved, stored]) => {
				evidence = items;
				findings = saved;
				const existing = new Set(stored.map((report) => report.session.id));
				for (const source of sessions.records) {
					if (source.status !== 'finished' || existing.has(source.id)) continue;
					const now = new Date().toISOString();
					try {
						await addReport({
							id: 'INF-' + createClientId(), session: { ...source },
							evidenceIds: items.filter((item) => item.sessionId === source.id).map((item) => item.id),
							reviewIds: saved.filter((item) => item.sessionId === source.id).map((item) => item.id),
							validations: {}, observations: '', createdAt: now, updatedAt: now, status: 'draft'
						});
					} catch (error) {
						if (!(error instanceof DOMException && error.name === 'ConstraintError')) throw error;
					}
				}
				reports = await listReports();
			})
			.catch(() => (failed = true))
			.finally(() => (loading = false));
	});

	function selectReport(report: SessionReport) {
		if (saving || (dirty && !window.confirm('¿Descartar los cambios que no se han guardado?'))) return;
		draft = structuredClone($state.snapshot(report));
		dirty = false;
		confirmFinal = false;
		message = '';
	}

	async function persist(report: SessionReport, status = report.status) {
		if (saving) return;
		saving = true;
		const next: SessionReport = { ...report, status, updatedAt: new Date().toISOString() };
		try {
			await saveReport($state.snapshot(next));
			reports = [...reports.filter((item) => item.id !== next.id), next];
			draft = next;
			dirty = false;
			confirmFinal = false;
			message = 'Informe guardado.';
		} catch {
			message = 'No se pudo guardar el informe en este navegador.';
		} finally {
			saving = false;
		}
	}

	function closeReport() {
		if (saving || (dirty && !window.confirm('¿Descartar los cambios que no se han guardado?'))) return;
		draft = null;
		dirty = false;
		message = '';
	}

	let editor: HTMLDialogElement;
 let editing = $state<Evidence | null>(null);
 let decision = $state<ReviewDecision>('pending');
 let note = $state('');
 let captureIndex = $derived(captures.findIndex(item => item.id === editing?.id));
 let noteLimit = $derived(Math.max(500, editing ? draft?.validations[editing.id]?.note.length ?? 0 : 0));
 function stepCapture(offset: number) {
  const next = captures[captureIndex + offset];
  if (!editing || !next) return;
  const saved = draft?.validations[editing.id];
  if ((decision !== (saved?.decision ?? 'pending') || note !== (saved?.note ?? '')) &&
      !window.confirm('¿Cambiar de captura y descartar los cambios sin aplicar?')) return;
  loadReview(next);
 }
 function loadReview(item: Evidence) {
  editing = item;
  decision = draft?.validations[item.id]?.decision ?? 'pending';
  note = draft?.validations[item.id]?.note ?? '';
 }
 function openReview(item: Evidence) {
  loadReview(item);
  editor.showModal();
 }
 function validate(id: string, changes: Partial<SessionReport['validations'][string]>) {
		if (!draft || draft.status === 'final' || saving) return;
		const prior = draft.validations[id] ?? { decision: 'pending', note: '' };
		draft.validations[id] = { ...prior, ...changes };
		draft.status = 'draft';
		dirty = true;
		confirmFinal = false;
	}

	function openCapture(item: Evidence) {
		enlarged = item;
		viewer.showModal();
	}

	function label(value: string) {
		return value === 'hiperplasico' ? 'Hiperplásico' : value === 'adenoma' ? 'Adenoma' : value;
	}
</script>

{#snippet fileIcon()}
	<svg class="detail-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h9l5 5v13H5zM14 3v6h5M8 13h8m-8 4h8" /></svg>
{/snippet}
{#snippet listIcon(path: string)}
	<svg class="detail-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={path} /></svg>
{/snippet}
{#snippet statistic(label: string, value: number, icon: string, tone: string)}
	<div data-tone={tone}><span class="report-list-icon">{@render listIcon(icon)}</span><div><dt>{label}</dt><dd>{loading || failed ? '—' : value}</dd></div></div>
{/snippet}

<div class="session-reports report-single-view">
	{#if !draft}
	<section class="report-picker" aria-labelledby="reports-heading">
		<header class="reports-list-banner">
			<img src={waves} alt="" class="reports-list-waves" />
			<span class="report-list-icon">{@render fileIcon()}</span>
			<div><h1 id="reports-heading">Informes</h1><p>Consulta, revisa y exporta los informes de asistencia endoscópica.</p></div>
		</header>
		<dl class="report-stats">
			{@render statistic('Total de informes', reports.length, 'm2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5', 'total')}
			{@render statistic('Borradores', reports.filter((item) => item.status === 'draft').length, 'm4 16 12-12a2 2 0 0 1 4 4L8 20H4zM14 6l4 4', 'draft')}
			{@render statistic('Finalizados', reports.filter((item) => item.status === 'final').length, 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 12l3 3 5-6', 'final')}
		</dl>
		<div class="report-filters">
			<div>{@render listIcon('M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z')}<input type="search" aria-label="Buscar por código de informe o sesión" placeholder="Buscar por código de informe o sesión…" bind:value={query} oninput={() => (listPage = 1)} /></div>
			<div>{@render listIcon('M3 4h7l10 10-6 6L3 9zM7 8h.01')}
			<select aria-label="Filtrar por estado del informe" bind:value={filter} onchange={() => (listPage = 1)}>
				<option value="">Todos los estados</option><option value="draft">Borrador</option><option value="reviewed">Revisado</option><option value="final">Finalizado</option>
			</select>
			</div>
			<div>{@render listIcon('M3 5h18v16H3zM7 3v4m10-4v4M3 10h18')}
			<select aria-label="Ordenar por fecha de generación" bind:value={newestFirst} onchange={() => (listPage = 1)}>
				<option value={true}>Más recientes primero</option><option value={false}>Más antiguos primero</option>
			</select>
			</div>
			<button class="primary list-action" disabled={loading || failed} onclick={() => draftPicker.showModal()}>{@render listIcon('M12 4v16M4 12h16')} Nuevo informe</button>
			<button class="list-action list-export" aria-label="Exportar listado de informes en CSV" disabled={!rows.length} onclick={exportReportList}>{@render listIcon('M12 3v12m-5-5 5 5 5-5M4 20h16')} Exportar</button>
		</div>
		{#if loading}<p class="report-list-empty" role="status">Cargando informes…</p>
		{:else if failed}<p class="error" role="alert">No se pudieron leer los informes guardados.</p>
		{:else if listRows.length}
			<div class="table-wrap report-table-wrap">
				<table class="sessions-table report-table">
					<colgroup><col class="report-col-identity" /><col class="report-col-session" /><col class="report-col-date" /><col class="report-col-state" /><col /></colgroup>
					<thead><tr><th scope="col">Informe</th><th scope="col">Sesión</th><th scope="col">Fecha de generación</th><th scope="col">Estado</th><th scope="col">Acciones</th></tr></thead>
					<tbody>
						{#each listRows as item (item.id)}
							<tr>
								<th scope="row"><div class="report-identity"><span class="report-list-icon">{@render fileIcon()}</span><strong title={item.id}>{item.id.slice(0, 12)}</strong></div></th>
								<td><a class="session-pill report-session-link" href={resolve('/sessions/[id]', { id: item.session.id })}>Sesión {item.session.id.slice(0, 8)}</a></td>
								<td><span class="report-generation">{@render listIcon('M3 5h18v16H3zM7 3v4m10-4v4M3 10h18')}<time datetime={item.createdAt}>{new Date(item.createdAt).toLocaleString('es-PE')}</time></span></td>
								<td><span class="session-pill report-status" data-status={item.status}>{#if item.status === 'final'}{@render listIcon('M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM8 12l3 3 5-6')}{/if}{reportLabels[item.status]}</span></td>
								<td><div class="report-row-actions"><button class="report-detail-button" aria-label={`Ver detalle del informe de la sesión ${item.session.id.slice(0, 8)}`} onclick={() => selectReport(item)}>{@render listIcon('M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z')}Ver detalle</button><details><summary aria-label="Más acciones">⋮</summary><button onclick={() => selectReport(item)}>Abrir informe</button></details></div></td>
							</tr>
						{/each}
					</tbody>
				</table>
				<p class="report-table-count" role="status">Mostrando {listRows.length} de {rows.length} informes</p>
			</div>
		{:else}
			<div class="report-list-empty" role="status">
				<strong>{reports.length ? 'No hay resultados' : 'Aún no hay informes'}</strong>
				<p class="muted">{reports.length ? 'Cambia la búsqueda o el filtro de estado.' : 'Los informes se crean automáticamente para las sesiones finalizadas.'}</p>
			</div>
		{/if}
		{#if listPages > 1}
			<nav class="history-footer" aria-label="Páginas de informes">
				<button disabled={currentListPage === 1} onclick={() => (listPage = currentListPage - 1)}>Anterior</button>
				<span role="status">Página {currentListPage} de {listPages}</span>
				<button disabled={currentListPage === listPages} onclick={() => (listPage = currentListPage + 1)}>Siguiente</button>
			</nav>
		{/if}
		{#if message}<p role="status">{message}</p>{/if}
	</section>
	{:else}
	{#if message}<p class="report-edit" role="status">{message}</p>{/if}

	<article class="report-document" aria-labelledby="report-title">
		{#if session && draft}
			<header class="report-document-header">
				<div class="detail-heading"><span class="detail-tile-icon">{@render fileIcon()}</span><div><h2 id="report-title">Informe {draft.id.slice(0, 12)}</h2><p class="muted"><a href={resolve('/sessions/[id]', { id: session.id })}>Sesión {session.id.slice(0, 8)}</a> · {session.sourceType === 'camera' ? 'Capturadora' : 'Archivo de video'} · {new Date(draft.createdAt).toLocaleString('es-PE')}</p></div></div>
				<span class="session-pill" class:session-finished={draft.status === 'final'}>{reportLabels[draft.status]}</span>
				<div class="report-top-actions"><button class="button primary report-print" onclick={() => window.print()} disabled={dirty || saving || loading || failed}>Imprimir / Guardar como PDF</button></div>
			</header>
			<div class="panel report-sheet">
			<div class="report-detail-banner"><img src={waves} alt="" /><span class="detail-tile-icon">{@render fileIcon()}</span><div><h3>Informe de asistencia endoscópica</h3><p>Resumen, hallazgos y evidencias del procedimiento.</p></div></div>
			<div class="report-brand print-brand">
				<div class="detail-heading"><span class="detail-tile-icon">{@render fileIcon()}</span><div><strong>EndoSight</strong><small>Asistencia endoscópica</small></div></div>
				<div><b>Informe de colonoscopia</b><span>N.º {draft.id}</span><time datetime={draft.createdAt}>{new Date(draft.createdAt).toLocaleString('es-PE')}</time></div>
			</div>
			<div class="report-overview report-procedure">
				<section class="report-block">
					<h3>Datos del procedimiento</h3>
					<dl><dt>Tipo</dt><dd>Colonoscopia</dd><dt>Inicio</dt><dd>{session.startedAt ? new Date(session.startedAt).toLocaleString('es-PE') : 'No iniciado'}</dd><dt>Finalización</dt><dd>{session.finishedAt ? new Date(session.finishedAt).toLocaleString('es-PE') : 'No disponible'}</dd><dt>Duración</dt><dd>{formatDuration(durationSeconds(session))}</dd><dt>Fuente</dt><dd>{session.sourceType === 'camera' ? 'Cámara / capturadora' : 'Archivo de video'}</dd><dt>Estado</dt><dd><span class="session-pill" class:session-finished={session.status === 'finished'}>{statusLabel(session.status)}</span></dd></dl>
				</section>
				<section class="report-block report-ai">
					<h3>{@render fileIcon()} Hallazgos (detección por IA)</h3>
					<div class="findings-banner session-findings-metrics">
						<div>Total de capturas<strong>{loading || failed ? '—' : captures.length}</strong></div>
						<div>Hiperplásico<strong>{loading || failed ? '—' : captures.filter((item) => item.label === 'hiperplasico').length}</strong></div>
						<div>Adenoma<strong>{loading || failed ? '—' : captures.filter((item) => item.label === 'adenoma').length}</strong></div>
					</div>
				</section>
			</div>
			{#if loading}<p role="status">Cargando evidencias y revisiones…</p>
			{:else if failed}<p class="error" role="alert">No se pudieron leer las evidencias y revisiones de este navegador.</p>
			{:else}
				<div class="report-capture-layout">
				<section class="report-block">
					<h3>{@render fileIcon()} Revisión de capturas</h3><p>{reviewedCount} de {captures.length} capturas revisadas</p>{#if draft.status !== 'final' && reviewedCount < captures.length}<button class="report-edit" onclick={() => { const next = captures.find(item => (draft?.validations[item.id]?.decision ?? 'pending') === 'pending'); if (next) openReview(next); }}>Revisar siguiente pendiente</button>{/if}
					{#if captures.length}
						<div class="table-wrap">
							<table class="sessions-table capture-review-table">
								<thead><tr><th scope="col">#</th><th scope="col">Predicción IA</th><th scope="col">Confianza</th><th scope="col">Detección</th><th scope="col">Tiempo en señal</th><th scope="col" colspan="2">Revisión médica</th></tr></thead>
								<tbody>{#each captures as item, index (item.id)}
									<tr>
										<td>{index + 1}</td><td><span class="session-pill">{label(item.label)}</span></td>
										<td><span>{Math.round(item.confidence * 100)} %</span><progress aria-label="Confianza de clasificación" max="1" value={item.confidence}></progress></td><td><span>{Math.round(item.detectionConfidence * 100)} %</span><progress aria-label="Puntuación de detección" max="1" value={item.detectionConfidence}></progress></td>
										<td><span class="mobile-time">Señal · </span>{item.videoSeconds === null ? '—' : `${item.videoSeconds.toFixed(2)} s`}</td>
										<td>
											<span class="capture-state" class:pending={!draft.validations[item.id] || draft.validations[item.id].decision === 'pending'}>{reviewLabels[draft.validations[item.id]?.decision ?? 'pending']}</span>
											{#if draft.validations[item.id]?.note}<p class="print-capture-ref">{draft.validations[item.id].note}</p>{/if}
											</td><td>{#if draft.status !== 'final'}<button class="report-edit" onclick={() => openReview(item)}>Revisar</button>{:else}<button class="report-edit" onclick={() => openCapture(item)}>Ver captura</button>{/if}
										</td>
									</tr>
								{/each}</tbody>
							</table>
						</div>
					{:else}<p class="muted">Esta sesión no tiene detecciones guardadas.</p>{/if}
				</section>
				{#if captures.length}
					<section class="report-block">
						<h3>{@render fileIcon()} Evidencia destacada</h3>
						<div class="report-captures report-quad">
							{#each highlighted as item (item.id)}
								<div><button class="finding-preview" aria-label="Ampliar captura" onclick={() => openCapture(item)}><img src={evidenceImage(item)} alt="" /></button><span class="capture-caption">#{captures.indexOf(item) + 1}{item.videoSeconds === null ? '' : ' · ' + item.videoSeconds.toFixed(2) + ' s'}</span></div>
							{/each}
						</div>
						<a class="text-link report-evidence-link" href={resolve('/sessions/[id]', { id: session.id }) + '?tab=evidence'}>Ver todas las evidencias ({captures.length}) →</a>
					</section>
				{/if}
				</div>
				<div class="report-summary-layout"><section class="report-block report-review">
					<h3>{@render fileIcon()} Conclusión</h3>
					<p>Se incluyeron {captures.length} capturas de detección. La IA sugirió {captures.filter((item) => item.label === 'hiperplasico').length} como hiperplásico y {captures.filter((item) => item.label === 'adenoma').length} como adenoma. Estas cifras contabilizan capturas, no lesiones únicas.</p>
					<p class="report-validation"><strong>Validación del informe:</strong> {reviewedCount} revisadas y {captures.length - reviewedCount} pendientes. Revisiones agrupadas de la sesión: {reviews.length}.</p>
					{#each reviews as review (review.id)}
						<p><strong>{review.decision}</strong> · {review.evidenceIds.length} capturas{review.note ? ' — ' + review.note : ''}</p>
					{/each}
					{#if draft.observations}<p><strong>Observaciones del informe:</strong> {draft.observations}</p>{/if}
					{#if draft.status !== 'final'}
						<label class="report-edit">Observaciones del informe<textarea id="report-observations" placeholder="Añadir observaciones (opcional)" value={draft.observations} maxlength="2000" disabled={saving} oninput={(event) => {
							if (!draft) return;
							draft.observations = event.currentTarget.value;
							draft.status = 'draft';
							dirty = true;
							confirmFinal = false;
						}}></textarea></label>
					{/if}
					<p>Los resultados presentados corresponden a un sistema de asistencia basado en inteligencia artificial y no sustituyen la evaluación ni el criterio del especialista.</p>
				</section>
				<section class="report-block report-trace">
					<h3>{@render listIcon('m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5')} Notas y trazabilidad</h3>
					<dl>
						<dt>Modelo de detección</dt><dd>No disponible</dd>
						<dt>Modelo de clasificación</dt><dd>No disponible</dd>
						<dt>Generación</dt><dd>{@render listIcon('M3 5h18v16H3zM7 3v4m10-4v4M3 10h18')}<time datetime={draft.createdAt}>{new Date(draft.createdAt).toLocaleString('es-PE')}</time></dd>
						<dt>ID de sesión</dt><dd>{@render listIcon('M8 7h12v14H8zM16 7V3H4v14h4')}<span>{session.id}</span></dd>
					</dl>
				</section></div>
				{#if draft.status !== 'final'}
					<p class="report-edit" role="status">{dirty ? 'Cambios por guardar' : 'Cambios guardados'} · {captures.length !== draft.evidenceIds.length ? 'Faltan capturas vinculadas.' : !reviewComplete(draft) ? 'Revisa todas las capturas para marcar el informe como revisado.' : draft.status !== 'reviewed' ? 'Marca el informe como revisado para finalizarlo.' : 'Puedes finalizar el informe.'}</p><div class="actions report-edit">
						<button class:primary={dirty} disabled={saving || !dirty} onclick={() => draft && persist(draft)}>Guardar cambios</button>
						<button class:primary={!dirty && draft.status === 'draft' && reviewComplete(draft)} disabled={saving || draft.status === 'reviewed' || captures.length !== draft.evidenceIds.length || !reviewComplete(draft)} onclick={() => draft && persist(draft, 'reviewed')}>Marcar revisado</button>
						<button class:primary={draft.status === 'reviewed'} disabled={saving || draft.status !== 'reviewed' || dirty || captures.length !== draft.evidenceIds.length} onclick={() => (confirmFinal = true)}>Finalizar informe</button>
						{#if confirmFinal}
							<p>Al finalizar, se cerrará la edición de este informe.</p>
							<button class="primary" disabled={saving} onclick={() => draft && persist(draft, 'final')}>Confirmar finalización</button>
							<button onclick={() => (confirmFinal = false)}>Cancelar</button>
						{/if}
					</div>
				{/if}
			{/if}
			</div>
		{:else}
			<h2 id="report-title">Informe de colonoscopia</h2><p class="muted">Selecciona una sesión para ver su resumen.</p>
		{/if}
	</article>
	{/if}
</div>
<dialog class="finding-viewer" bind:this={viewer} aria-label="Captura de evidencia" onclose={() => (enlarged = null)}>
	<button onclick={() => viewer.close()}>Cerrar</button>
	{#if enlarged}<img src={evidenceImage(enlarged)} alt="Recorte de la región marcada por la IA" />{/if}
</dialog>

<dialog class="review-dialog capture-review-dialog" bind:this={editor} aria-labelledby="review-title" onclose={() => editing = null}>
	{#if editing}
		<header>
			<div class="capture-review-title"><span class="detail-tile-icon">{@render listIcon('M3 4h18v16H3zM3 17l5-5 4 4 4-5 5 6M8 8h.1')}</span><div><h2 id="review-title">Revisar captura</h2><p>Evalúa la detección y registra tu observación.</p></div></div>
			<div class="capture-review-navigation">
				<button aria-label="Captura anterior" disabled={captureIndex <= 0} onclick={() => stepCapture(-1)}>‹</button>
				<span aria-live="polite">Captura {captureIndex + 1} de {captures.length}</span>
				<button aria-label="Captura siguiente" disabled={captureIndex >= captures.length - 1} onclick={() => stepCapture(1)}>›</button>
				<button aria-label="Cerrar revisión" onclick={() => editor.close()}>×</button>
			</div>
		</header>
		<div class="capture-editor-body">
			<section class="capture-review-evidence">
				<div class="capture-review-image">
					<img src={evidenceImage(editing)} alt="Captura seleccionada para revisión" />
					<button aria-label="Ampliar captura" onclick={() => editing && openCapture(editing)}>{@render listIcon('M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6')}</button>
				</div>
				<div class="capture-prediction">
					<h3>{@render listIcon('m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z')} Predicción de la IA</h3>
					<div class="capture-prediction-values">
						<strong class="session-pill">{label(editing.label)}</strong>
						<div><span>Clasificación</span><strong>{Math.round(editing.confidence * 100)} %</strong><progress aria-label="Confianza de clasificación" max="1" value={editing.confidence}></progress></div>
						<div><span>Detección</span><strong>{Math.round(editing.detectionConfidence * 100)} %</strong><progress aria-label="Puntuación de detección" max="1" value={editing.detectionConfidence}></progress></div>
					</div>
				</div>
			</section>
			<section class="capture-medical">
				<h3>{@render listIcon('M4 3v6a5 5 0 0 0 10 0V3m-9 0H2m12 0h2M9 14v3a4 4 0 0 0 8 0v-3m0 0a2 2 0 1 0 .01 0z')} Revisión médica</h3>
				<div class="capture-medical-fields">
					<fieldset><legend>Decisión <span aria-hidden="true">*</span></legend><div class="capture-choices">
						{#each [{value:'pending',text:'Pendiente',icon:'M12 4a8 8 0 1 0 .01 0zM12 9a3 3 0 1 0 .01 0z'},{value:'confirmed',text:'Confirmar',icon:'M12 3a9 9 0 1 0 .01 0zM8 12l3 3 5-6'},{value:'discarded',text:'Descartar',icon:'M12 3a9 9 0 1 0 .01 0zM9 9l6 6m0-6-6 6'}] as option (option.value)}
							{@const checked = decision === option.value || (option.value === 'confirmed' && (decision === 'adenoma' || decision === 'hiperplasico'))}
							<label class:chosen={checked} data-choice={option.value}><input class="visually-hidden" type="radio" name="capture-decision" checked={checked} onchange={() => decision = option.value as ReviewDecision}/>{@render listIcon(option.icon)}{option.text}</label>
						{/each}
					</div></fieldset>
					{#if decision === 'confirmed' || decision === 'adenoma' || decision === 'hiperplasico'}
						<label>Clasificación revisada<select bind:value={decision}><option value="confirmed">Confirmar predicción de la IA</option><option value="adenoma">Corregir a adenoma</option><option value="hiperplasico">Corregir a hiperplásico</option></select></label>
					{/if}
					<label class="capture-observation">Observación de esta captura<span class="capture-note-field"><textarea maxlength={noteLimit} bind:value={note} placeholder="Agrega una observación clínica (opcional)…"></textarea><small class="capture-note-count">{note.length}/{noteLimit}</small></span></label>
				</div>
			</section>
		</div>
		<footer>
			<span class="capture-signal-time">{@render listIcon('M12 3a9 9 0 1 0 .01 0zM12 7v5l4 2')} Tiempo en señal: {editing.videoSeconds === null ? 'No disponible' : formatDuration(Math.floor(editing.videoSeconds))}</span>
			<button onclick={() => editor.close()}>Cancelar</button>
			<button class="primary" onclick={() => {if(editing) validate(editing.id,{decision,note}); editor.close();}}>{@render listIcon('m4 12 5 5L20 6')} Aplicar al borrador</button>
		</footer>
	{/if}
</dialog>

<dialog class="review-dialog report-draft-picker" bind:this={draftPicker} aria-labelledby="draft-picker-title">
	<header><h2 id="draft-picker-title">Nuevo informe</h2><button aria-label="Cerrar" onclick={() => draftPicker.close()}>×</button></header>
	<div class="report-draft-options">
		<p>EndoSight prepara un borrador al finalizar una sesión. Selecciona una sesión para completar su informe.</p>
		{#each reports.filter(item => item.status === 'draft') as item (item.id)}
			<button onclick={() => { draftPicker.close(); selectReport(item); }}>Sesión {item.session.id.slice(0, 8)} · {item.id.slice(0,12)}</button>
		{:else}<a class="button primary" href={resolve('/sessions/new')}>Nueva sesión</a>{/each}
	</div>
</dialog>
<style>
	.report-picker .reports-list-banner { border: 0; border-radius: 0; background: linear-gradient(100deg,var(--surface),var(--selection)); }
	.report-picker .reports-list-banner > .report-list-icon { border-radius: 22px; }
	.report-picker .report-stats > div { position: relative; isolation: isolate; overflow: hidden; }
	.report-picker .report-stats > div::after { content:''; position:absolute; inset:auto -7% -55% auto; width:60%; height:100%; background:color-mix(in srgb,var(--blue) 10%,transparent); border-radius:70% 30% 0 0; transform:rotate(-16deg); z-index:-1; }
	.report-picker .report-stats > [data-tone='final']::after { background:color-mix(in srgb,var(--positive) 10%,transparent); }
	.report-picker .report-filters { grid-template-columns:minmax(0,1.85fr) minmax(0,1fr) minmax(0,1.1fr) auto auto; gap:.75rem; }
	.report-picker .report-filters :is(input,select) { font-size:.92rem; padding-inline-start:2.65rem; }
	.report-filters > div > svg { left:.85rem; }
	.report-filters .list-action { display:inline-flex; justify-content:center; align-items:center; gap:.45rem; border-radius:10px; min-height:46px; white-space:nowrap; }
	.report-filters .list-export { border-color:var(--blue); color:var(--blue); background:var(--surface); }
	.report-session-link { color:var(--blue); text-decoration:none; }
	.report-session-link:hover { text-decoration:underline; }
	.report-status[data-status='final'] { display:inline-flex; align-items:center; gap:.35rem; }
	.report-status :global(svg) { width:1rem; height:1rem; }
	.report-draft-picker { width:min(32rem,calc(100vw - 32px)); }
	.report-draft-options { display:grid; gap:.65rem; padding:1rem; }
	@media(max-width:1100px) { .report-picker .report-filters { grid-template-columns:repeat(2,minmax(0,1fr)); } .report-filters > div:first-child { grid-column:1/-1; } }
	@media(max-width:480px) { .report-picker .report-filters { grid-template-columns:1fr; } }

	.report-detail-banner { position:relative; isolation:isolate; overflow:hidden; display:flex; gap:1rem; align-items:center; padding:1rem; margin-bottom:.85rem; border-radius:13px; background:var(--selection); }
	.report-detail-banner img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; z-index:-1; }
	.report-detail-banner :is(h3,p) { margin:0; }
	.report-detail-banner h3 { font-size:1.3rem; }
	.report-top-actions { display:flex; align-items:center; gap:.65rem; flex-wrap:wrap; margin-inline-start:auto; }
	.report-top-actions button { border-radius:9px; }
	.report-capture-layout,.report-summary-layout { display:grid; grid-template-columns:minmax(0,1.8fr) minmax(0,1fr); gap:.85rem; margin-bottom:.85rem; }
	.report-summary-layout { grid-template-columns:repeat(2,minmax(0,1fr)); }
	.report-capture-layout .report-block,.report-summary-layout .report-block { min-width:0; }
	.report-capture-layout .report-block .capture-review-table { min-width:0; font-size:.77rem; }
	.capture-review-table :is(th,td) { padding:.45rem .35rem; }
	.capture-review-table progress { display:block; width:min(4.5rem,100%); height:.4rem; accent-color:var(--blue); }
	.capture-state { display:inline-block; background:var(--selection); border-radius:999px; padding:.14rem .4rem; }
	.capture-state.pending { background:#fff0d8; color:#783c05; }
	.report-document .report-captures.report-quad { grid-template-columns:repeat(2,minmax(0,1fr)); gap:.45rem; }
	.report-quad > div { position:relative; }
	.report-document .report-quad .finding-preview { aspect-ratio:2.2; height:auto; min-height:0; border-radius:.65rem; }
	.capture-caption { position:absolute; inset:auto auto .35rem .35rem; background:#121827c9; color:white; padding:.15rem .38rem; border-radius:999px; font-size:.72rem; pointer-events:none; }
	.report-evidence-link { display:block; text-align:center; }
	.report-validation { background:var(--selection); padding:.6rem; border-radius:8px; }
	@media screen { .report-document { width:min(100%,92rem); } }
	@media(max-width:1180px) { .report-capture-layout,.report-summary-layout { grid-template-columns:minmax(0,1fr); } }
	@media print { .report-detail-banner,.report-top-actions { display:none; } .report-capture-layout,.report-summary-layout { display:block; } .capture-review-table progress { display:none; } }

	.report-summary-layout .report-trace { padding: .65rem .9rem .8rem; }
	.report-trace h3 { display: flex; align-items: center; gap: .5rem; margin: 0 0 .25rem; font-size: 1rem; font-weight: 800; }
	.report-trace dl { display: grid; grid-template-columns: minmax(0, 38%) minmax(0, 1fr); gap: 0; margin: 0; font-size: .79rem; }
	.report-trace :is(dt, dd) { padding: .18rem .35rem; margin: 0; line-height: 1.35; border-top: 1px solid color-mix(in srgb, var(--line) 65%, transparent); }
	.report-trace dt { font-weight: 750; }
	.report-trace dd { display: flex; align-items: flex-start; gap: .5rem; min-width: 0; overflow-wrap: anywhere; }
	.report-trace dd :global(svg) { width: .85rem; height: .85rem; flex: none; color: var(--text); }

	.capture-review-dialog { width: min(1450px, calc(100vw - 48px)); border-radius: 22px; box-shadow: 0 18px 56px #10244866; }
	.capture-review-dialog::backdrop { background: #182d5580; backdrop-filter: blur(5px); }
	.capture-review-dialog :is(header, footer) { background: color-mix(in srgb, var(--selection) 55%, var(--surface)); padding: 1rem 1.4rem; }
	.capture-review-title, .capture-review-navigation, .capture-signal-time { display: flex; align-items: center; gap: .8rem; }
	.capture-review-title :is(h2, p) { margin: 0; }
	.capture-review-title h2 { font-size: clamp(1.3rem, 2vw, 1.85rem); }
	.capture-review-title p { color: var(--muted); margin-top: .25rem; }
	.capture-review-navigation button { min-width: 2.6rem; border-color: var(--line); font-size: 1.3rem; }
	.capture-review-dialog .capture-editor-body { grid-template-columns: minmax(0, 1.18fr) minmax(0, 1fr); gap: 1.4rem; padding: 1.4rem; }
	.capture-review-image { position: relative; }
	.capture-review-image img { height: clamp(175px, 40dvh, 410px); margin: 0; object-fit: contain; }
	.capture-review-image button { position: absolute; inset: .65rem .65rem auto auto; padding: .5rem; background: #0b1527d9; color: white; border: 0; }
	.capture-prediction, .capture-medical { border: 1px solid var(--line); border-radius: 14px; background: color-mix(in srgb, var(--selection) 35%, var(--surface)); }
	.capture-prediction { padding: .8rem 1rem; margin-top: .7rem; }
	.capture-review-dialog h3 { display: flex; align-items: center; gap: .55rem; margin: 0; }
	.capture-prediction-values { display: grid; grid-template-columns: 1fr 1fr 1fr; align-items: center; gap: .7rem; margin-top: .6rem; }
	.capture-prediction-values > div strong { display: block; }
	.capture-prediction-values progress { width: 100%; accent-color: var(--blue); }
	.capture-prediction-values > .session-pill { justify-self: start; }
	.capture-medical h3 { padding: .9rem 1rem; background: var(--selection); border-radius: 14px 14px 0 0; }
	.capture-medical-fields { padding: 1rem; }
	.capture-medical fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }
	.capture-medical legend { font-weight: 750; }
	.capture-medical legend span { color: var(--negative, #b42332); }
	.capture-choices { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: .5rem; margin-top: .55rem; }
	.capture-choices label { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; margin: 0; padding: .6rem .3rem; background: var(--surface); border: 1px solid var(--line); border-radius: 10px; cursor: pointer; }
	.capture-choices label.chosen { border-color: var(--blue); color: var(--blue); background: var(--selection); }
	.capture-choices label:focus-within { outline: 2px solid var(--focus); outline-offset: 2px; }
	.capture-medical textarea { min-height: 8rem; resize: vertical; }
	.capture-note-count { justify-self: end; color: var(--muted); }
	.capture-signal-time { margin-inline-end: auto; }
	.capture-review-dialog footer .primary { display: inline-flex; align-items: center; gap: .45rem; }
	@media(max-width:850px) { .capture-review-dialog .capture-editor-body { grid-template-columns: 1fr; padding: .85rem; } .capture-review-dialog header { flex-wrap: wrap; } }
	@media(max-width:480px) { .capture-review-dialog { width: calc(100vw - 20px); } .capture-review-dialog :is(header,footer) { padding: .75rem; } .capture-signal-time { width: 100%; } }

	.capture-review-dialog .capture-medical { background: color-mix(in srgb, var(--selection) 28%, var(--surface)); }
	.capture-medical h3 { padding: .85rem 1.1rem; font-weight: 800; font-size: 1.2rem; }
	.capture-medical-fields { padding: 1.15rem; }
	.capture-choices { gap: .65rem; }
	.capture-choices label { min-height: 2.85rem; flex-wrap: nowrap; gap: .5rem; font-size: .86rem; }
	.capture-choices label :global(svg) { width: 1.15rem; height: 1.15rem; flex: none; }
	.capture-choices [data-choice='pending'] :global(svg) { color: var(--blue); }
	.capture-choices [data-choice='confirmed'] :global(svg) { color: #008a36; }
	.capture-choices [data-choice='discarded'] :global(svg) { color: #d5243d; }
	.capture-review-dialog .capture-observation { margin: 1.65rem 0 0; gap: .45rem; font-weight: 700; }
	.capture-note-field { position: relative; display: block; }
	.capture-note-field textarea { display: block; min-height: 9.5rem; padding: .65rem .75rem 1.65rem; border: 1px solid var(--control-border); border-radius: 9px; background: var(--surface); font-weight: 400; }
	.capture-note-field .capture-note-count { position: absolute; inset: auto .75rem .45rem auto; font-weight: 400; pointer-events: none; }
	.capture-review-dialog footer button { min-height: 2.55rem; border-radius: .65rem; }
	@media(max-width:420px) { .capture-choices label { flex-wrap: wrap; gap: .25rem; } .capture-medical-fields { padding: .75rem; } }
	.capture-review-dialog .capture-medical-fields :is(select, textarea) {
		border: 1px solid color-mix(in srgb, var(--control-border) 48%, var(--surface));
		border-radius: 9px;
		box-shadow: none;
	}
	.capture-review-dialog .capture-medical-fields :is(select, textarea):focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}
	@media (forced-colors: active) {
		.capture-review-dialog .capture-medical-fields :is(select, textarea) { border-color: CanvasText; }
	}
</style>
