// ─────────────────────────────────────────────────────
// NUBE — todo lo que antes vivía solo en el navegador de cada persona
// (localStorage) ahora se guarda en Supabase, para que todos vean lo mismo:
//   · Exclusiones / adjudicados (cuentas a pagar y cheques)  → cf_exclusiones
//   · Fuente "Cuentas a pagar" prendida/apagada               → cf_config
//   · Cobros y pagos cargados a mano                          → cf_manuales
//   · Cheques agregados a mano                                → cf_cheques_manuales
//   · Cotización USD de Modo B                                → cf_config
//   · "✓ Pagado" de Financiera                                → fin_pagados (ya existía)
//
// La base manda: al abrir la página (y al volver a la pestaña) se reemplaza
// lo que haya en el navegador por lo que tiene la base. localStorage queda
// solo como copia para mostrar algo mientras llega la respuesta.
//
// Si no se puede leer o guardar en la base, aparece un aviso rojo arriba —
// antes esos errores quedaban solo en la consola y nadie se enteraba.
//
// Se carga después de app.js y app-patches.js y reemplaza sus funciones de
// guardado por nombre (mismo criterio que usa app-patches.js).
// ─────────────────────────────────────────────────────

// ── Aviso de error visible ───────────────────────────
function nubeAviso(msg){
  let el = document.getElementById('nube-aviso');
  if (!el) {
    el = document.createElement('div');
    el.id = 'nube-aviso';
    el.setAttribute('role', 'alert');
    el.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:9999;background:#b3261e;color:#fff;' +
      'font:600 13px/1.4 system-ui,sans-serif;padding:10px 16px;display:flex;gap:12px;align-items:center;justify-content:center;flex-wrap:wrap';
    document.body.appendChild(el);
  }
  el.innerHTML = '';
  const txt = document.createElement('span');
  txt.textContent = msg;
  const btn = document.createElement('button');
  btn.textContent = 'Recargar';
  btn.style.cssText = 'background:#fff;color:#b3261e;border:none;border-radius:4px;padding:4px 10px;font:600 12px system-ui,sans-serif;cursor:pointer';
  btn.onclick = () => location.reload();
  const cerrar = document.createElement('button');
  cerrar.textContent = '×';
  cerrar.title = 'Cerrar';
  cerrar.style.cssText = 'background:none;color:#fff;border:none;font-size:18px;cursor:pointer;line-height:1';
  cerrar.onclick = () => el.remove();
  el.append(txt, btn, cerrar);
}
function nubeErrorGuardar(e){
  console.warn('[Supabase] No se pudo guardar:', e && e.message);
  nubeAviso('⚠ No se pudo guardar el último cambio en la base — los demás no lo van a ver. Revisá la conexión y volvé a hacerlo.');
  // Volver a lo que tiene la base, para no mostrar algo que no quedó guardado.
  setTimeout(nubeCargar, 0);
}

// Las escrituras van en fila, una atrás de la otra, para que se apliquen en
// el mismo orden en que se hicieron (p. ej. agregar y enseguida borrar).
let _nubeCola = Promise.resolve();
function nubeEscribir(fn){
  _nubeCola = _nubeCola.then(async () => {
    try {
      const res = await fn();
      if (res && res.error) throw res.error;
      return res;
    } catch(e) { nubeErrorGuardar(e); return null; }
  });
  return _nubeCola;
}

// Foto de lo último que se sabe que está en la base (para mandar solo lo que cambió).
let _nubeExcl = new Set();            // "co|tipo|id"
const _nubeSrc = { tfc: true, tf: true };
let _nubeLista = false;               // true después de la primera carga desde la base

const exclKey = (co, tipo, id) => `${co}|${tipo}|${id}`;

// ── Mapeos fila de la base ⇄ objeto en memoria ───────
function filaAManual(r){
  const [y, m, d] = String(r.fecha).split('-').map(Number);
  return { id: Number(r.id), co: r.company, type: r.tipo, date: new Date(y, m - 1, d), importe: Number(r.importe), label: r.label || '' };
}
function filaAChequeManual(r){
  return { id: Number(r.id), co: r.company, numero: r.numero || '', recibidoDe: r.recibido_de || '',
           librador: r.librador || '', cuit: r.cuit || '', fecha: r.fecha, importe: Number(r.importe) };
}
function chequeManualAFila(m){
  return { company: m.co, numero: m.numero || null, recibido_de: m.recibidoDe || null, librador: m.librador || null,
           cuit: m.cuit || null, fecha: m.fecha, importe: m.importe };
}

// ── Carga desde la base (reemplaza lo del navegador) ─
async function nubeLeer(){
  const [ex, cfg, man, chq, pag] = await Promise.all([
    sb.from('cf_exclusiones').select('company,tipo,item_id'),
    sb.from('cf_config').select('key,value'),
    sb.from('cf_manuales').select('*').order('id'),
    sb.from('cf_cheques_manuales').select('*').order('id'),
    sb.from('fin_pagados').select('client_id'),
  ]);
  for (const r of [ex, cfg, man, chq, pag]) if (r.error) throw r.error;
  return { ex: ex.data, cfg: Object.fromEntries(cfg.data.map(r => [r.key, r.value])), man: man.data, chq: chq.data, pag: pag.data };
}

function nubeAplicar(d){
  for (const co of ['tfc','tf']) { excl[co].prov = new Set(); excl[co].chq = new Set(); }
  _nubeExcl = new Set();
  for (const r of d.ex) {
    if (!excl[r.company] || !excl[r.company][r.tipo]) continue;
    excl[r.company][r.tipo].add(r.item_id);
    _nubeExcl.add(exclKey(r.company, r.tipo, r.item_id));
  }
  for (const co of ['tfc','tf']) {
    const v = d.cfg[`src_prov_${co}`];
    srcOn[co].prov = (v === false) ? false : true;
    _nubeSrc[co] = srcOn[co].prov;
    const c = d.cfg[`cotiz_${co}`];
    _mbCotiz[co] = (typeof c === 'number' && c > 0) ? c : null;
    const inp = document.getElementById(`mb-cotiz-${co}`);
    if (inp && document.activeElement !== inp) inp.value = _mbCotiz[co] ?? '';
  }
  manuals = d.man.map(filaAManual);
  _manId = manuals.reduce((mx, m) => Math.max(mx, m.id), 0);
  _manualChqs = d.chq.map(filaAChequeManual);
  _manualChqId = _manualChqs.reduce((mx, m) => Math.max(mx, m.id), 0);
  _finPagados.clear();
  d.pag.forEach(r => _finPagados.add(r.client_id));

  // Copia local (solo para mostrar algo rápido la próxima vez que se abra).
  _origSaveOverrides(); saveCotiz(); saveManualChqs(); saveFinPagados();
}

function nubeRender(){
  try { ['tfc','tf'].forEach(co => { if (typeof updateProvBtn === 'function') updateProvBtn(co); }); } catch(e){}
  try { renderAll(); } catch(e){ console.warn('[nube] renderAll', e); }
  try { renderFinanciera(); } catch(e){}
  try { ['tfc','tf'].forEach(co => renderModoB(co)); } catch(e){}
  try { renderResumen(); } catch(e){}
  try { if (document.getElementById('ov-panel')?.classList.contains('open') && document.getElementById('chq-man-co')) renderAddChqPanelBody(); } catch(e){}
}

async function nubeCargar(){
  try {
    await _nubeCola;                              // que terminen de guardarse los cambios pendientes
    const d = await nubeLeer();
    if (!_nubeLista) await nubeMigrarLocal(d);   // primera vez en este navegador
    nubeAplicar(_nubeLista ? d : await nubeLeer());
    _nubeLista = true;
    const av = document.getElementById('nube-aviso');
    if (av && /conectar/.test(av.textContent)) av.remove();
    nubeRender();
  } catch(e) {
    console.warn('[Supabase] No se pudo leer de la base:', e && e.message);
    nubeAviso('⚠ No se pudo conectar con la base — lo que ves puede estar desactualizado y los cambios no se van a guardar.');
  }
}

// ── Migración única: lo que este navegador tenía guardado solo para sí
// se sube a la base (sin pisar ni duplicar lo que ya esté ahí), para que
// no se pierda al pasar a la base como única fuente. ─────────────────
const NUBE_MIGRADO = 'cf_nube_migrado_v1';
async function nubeMigrarLocal(d){
  if (localStorage.getItem(NUBE_MIGRADO)) return;

  // Cheques a mano: se insertan los que no estén (mismo n°, fecha e importe)
  // y se anota el id nuevo, porque las exclusiones de estos cheques usan el id.
  const remapChq = {};
  let chqSubidos = 0;
  const enBaseChq = new Map(d.chq.map(r => [`${r.company}|${r.numero || ''}|${r.fecha}|${Math.round(r.importe)}`, r.id]));
  for (const m of _manualChqs) {
    const k = `${m.co}|${m.numero || ''}|${m.fecha}|${Math.round(m.importe)}`;
    let idBase = enBaseChq.get(k);
    if (idBase == null) {
      const { data, error } = await sb.from('cf_cheques_manuales').insert(chequeManualAFila(m)).select('id').single();
      if (error) throw error;
      idBase = data.id; chqSubidos++;
      enBaseChq.set(k, idBase);
    }
    remapChq[`${m.co}_man_${m.id}`] = `${m.co}_man_${idBase}`;
  }

  // Exclusiones / adjudicados.
  const enBaseEx = new Set(d.ex.map(r => exclKey(r.company, r.tipo, r.item_id)));
  const nuevasEx = [];
  for (const co of ['tfc','tf']) for (const tipo of ['prov','chq']) {
    for (let id of excl[co][tipo]) {
      if (tipo === 'chq' && /_man_/.test(id)) {
        if (!remapChq[id]) continue;               // exclusión de un cheque a mano que ya no existe
        id = remapChq[id];
      }
      if (!enBaseEx.has(exclKey(co, tipo, id))) nuevasEx.push({ company: co, tipo, item_id: id });
    }
  }
  if (nuevasEx.length) {
    const { error } = await sb.from('cf_exclusiones').upsert(nuevasEx, { ignoreDuplicates: true });
    if (error) throw error;
  }

  // Cobros/pagos a mano: se insertan los que no estén (misma empresa, tipo, fecha, importe y descripción).
  const enBaseMan = new Set(d.man.map(r => `${r.company}|${r.tipo}|${r.fecha}|${Math.round(r.importe)}|${r.label || ''}`));
  const nuevosMan = manuals
    .map(m => ({ company: m.co, tipo: m.type, fecha: dKey(m.date), importe: m.importe, label: m.label || null }))
    .filter(r => !enBaseMan.has(`${r.company}|${r.tipo}|${r.fecha}|${Math.round(r.importe)}|${r.label || ''}`));
  if (nuevosMan.length) {
    const { error } = await sb.from('cf_manuales').insert(nuevosMan);
    if (error) throw error;
  }

  // Cotización y fuente apagada: solo si la base todavía no tiene un valor.
  const cfg = [];
  for (const co of ['tfc','tf']) {
    if (!(`cotiz_${co}` in d.cfg) && _mbCotiz[co] > 0) cfg.push({ key: `cotiz_${co}`, value: _mbCotiz[co] });
    if (!(`src_prov_${co}` in d.cfg) && srcOn[co].prov === false) cfg.push({ key: `src_prov_${co}`, value: false });
  }
  if (cfg.length) {
    const { error } = await sb.from('cf_config').upsert(cfg);
    if (error) throw error;
  }

  // "✓ Pagado": solo los que corresponden a compromisos que existen hoy
  // (las marcas van atadas al orden de las filas del Excel; una marca vieja
  // podría caer sobre otro compromiso).
  const idsComp = new Set((st.tfc.compromisos || []).map(c => c.id));
  const enBasePag = new Set(d.pag.map(r => r.client_id));
  const nuevosPag = [..._finPagados].filter(id => idsComp.has(id) && !enBasePag.has(id)).map(id => ({ client_id: id }));
  if (nuevosPag.length) {
    const { error } = await sb.from('fin_pagados').upsert(nuevosPag, { ignoreDuplicates: true });
    if (error) throw error;
  }

  localStorage.setItem(NUBE_MIGRADO, new Date().toISOString());
  console.info('[nube] Migración local → base:', { cheques: chqSubidos, exclusiones: nuevasEx.length,
    manuales: nuevosMan.length, config: cfg.length, pagados: nuevosPag.length });
}

// ── Guardado: exclusiones y fuente prendida/apagada ──
// saveOverrides() se llama desde todos los lugares de app.js que cambian
// exclusiones, adjudicados o la fuente — se compara contra la última foto de
// la base y se manda solo la diferencia.
const _origSaveOverrides = saveOverrides;
saveOverrides = function(){
  _origSaveOverrides();
  if (!_nubeLista) return;

  const actual = new Set();
  for (const co of ['tfc','tf']) for (const tipo of ['prov','chq'])
    for (const id of excl[co][tipo]) actual.add(exclKey(co, tipo, id));
  const altas = [...actual].filter(k => !_nubeExcl.has(k));
  const bajas = [..._nubeExcl].filter(k => !actual.has(k));
  _nubeExcl = actual;

  if (altas.length) {
    const filas = altas.map(k => { const [company, tipo, ...rest] = k.split('|'); return { company, tipo, item_id: rest.join('|') }; });
    nubeEscribir(() => sb.from('cf_exclusiones').upsert(filas, { ignoreDuplicates: true }));
  }
  for (const k of bajas) {
    const [company, tipo, ...rest] = k.split('|');
    nubeEscribir(() => sb.from('cf_exclusiones').delete().eq('company', company).eq('tipo', tipo).eq('item_id', rest.join('|')));
  }

  for (const co of ['tfc','tf']) {
    if (srcOn[co].prov !== _nubeSrc[co]) {
      _nubeSrc[co] = srcOn[co].prov;
      const value = srcOn[co].prov;
      nubeEscribir(() => sb.from('cf_config').upsert({ key: `src_prov_${co}`, value, updated_at: new Date().toISOString() }));
    }
  }
};

// ── Guardado: cobros y pagos a mano ──────────────────
// Mientras la base no responde, lo nuevo tiene un id provisorio negativo.
// Si se borra antes de que llegue la respuesta, se borra de la base apenas
// se crea (las escrituras van en fila, así que el insert ya terminó).
let _idProv = 0;
const _manualesBorrados = new Set();
const _origAddManual = addManual;
addManual = function(){
  const antes = manuals.length;
  _origAddManual();
  if (manuals.length === antes) return;           // no pasó la validación
  const m = manuals[manuals.length - 1];
  const prov = m.id = --_idProv;
  if (_panelOpen) renderPanelBody();
  nubeEscribir(async () => {
    const res = await sb.from('cf_manuales').insert({
      company: m.co, tipo: m.type, fecha: dKey(m.date), importe: m.importe, label: m.label || null
    }).select('id').single();
    if (res.error) return res;
    const idBase = Number(res.data.id);
    if (_manualesBorrados.has(prov)) return sb.from('cf_manuales').delete().eq('id', idBase);
    m.id = idBase; _origSaveOverrides(); if (_panelOpen) renderPanelBody();
    return res;
  });
};
const _origRemoveManual = removeManual;
removeManual = function(id){
  _origRemoveManual(id);
  if (id < 0) { _manualesBorrados.add(id); return; }
  nubeEscribir(() => sb.from('cf_manuales').delete().eq('id', id));
};

// ── Guardado: cheques a mano ─────────────────────────
const _chequesBorrados = new Set();
const _origAddManualChq = addManualChq;
addManualChq = function(){
  const antes = _manualChqs.length;
  _origAddManualChq();
  if (_manualChqs.length === antes) return;
  const m = _manualChqs[_manualChqs.length - 1];
  const prov = m.id = --_idProv;
  if (document.getElementById('chq-man-co')) renderAddChqPanelBody();
  renderAll();
  nubeEscribir(async () => {
    const res = await sb.from('cf_cheques_manuales').insert(chequeManualAFila(m)).select('id').single();
    if (res.error) return res;
    const idBase = Number(res.data.id);
    if (_chequesBorrados.has(prov)) return sb.from('cf_cheques_manuales').delete().eq('id', idBase);
    m.id = idBase;
    saveManualChqs();
    if (document.getElementById('chq-man-co')) renderAddChqPanelBody();
    renderAll();
    return res;
  });
};
const _origDeleteManualChq = deleteManualChq;
deleteManualChq = function(id){
  const m = _manualChqs.find(x => x.id === id);
  _origDeleteManualChq(id);
  if (!m) return;
  if (id < 0) { _chequesBorrados.add(id); return; }
  nubeEscribir(() => sb.from('cf_cheques_manuales').delete().eq('id', id));
  // Si estaba adjudicado, sacar también la exclusión.
  const exId = `${m.co}_man_${id}`;
  if (excl[m.co].chq.delete(exId)) saveOverrides();
};

// ── Guardado: cotización USD de Modo B ───────────────
// El input guarda en cada tecla; a la base se manda cuando se deja de tipear.
const _cotizTimer = {};
const _origSetModoBCotizacion = setModoBCotizacion;
setModoBCotizacion = function(co, value){
  _origSetModoBCotizacion(co, value);
  clearTimeout(_cotizTimer[co]);
  _cotizTimer[co] = setTimeout(() => {
    const v = _mbCotiz[co];
    nubeEscribir(() => v == null
      ? sb.from('cf_config').delete().eq('key', `cotiz_${co}`)
      : sb.from('cf_config').upsert({ key: `cotiz_${co}`, value: v, updated_at: new Date().toISOString() }));
  }, 700);
};

// ── "✓ Pagado": mismo guardado que ya existía, pero si falla se avisa ──
syncFinPagadoToSupabase = function(id, pagado){
  return nubeEscribir(() => pagado
    ? sb.from('fin_pagados').upsert({ client_id: id })
    : sb.from('fin_pagados').delete().eq('client_id', id));
};

// ── Arranque y actualización al volver a la pestaña ──
// Se espera a que app.js termine de traer los Excels de la base (los
// compromisos de Financiera hacen falta para la migración de "Pagado").
(async function nubeArranque(){
  for (let i = 0; i < 50 && !(st.tfc.compromisos && st.tfc.compromisos.length) && !localStorage.getItem(NUBE_MIGRADO); i++) {
    await new Promise(r => setTimeout(r, 100));
  }
  await nubeCargar();
})();

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !_nubeLista) return;
  // No refrescar mientras alguien está cargando algo en un formulario.
  const enFormulario = document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
  if (_panelOpen || document.getElementById('ov-panel')?.classList.contains('open') || enFormulario) return;
  nubeCargar();
});
