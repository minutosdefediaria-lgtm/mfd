const DIA = 864e5;
const semAcento = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const POR_PAGINA = 24;

function enriquecer(v, base, config, agora) {
  const canal = base.canais[v.canalId];
  // Título em devanágari marcado como inglês é híndi.
  const idioma = /[\u0900-\u097F]/.test(v.titulo) ? "hi" : v.idioma || base.idiomaCanal?.[v.canalId] || "";
  const fator = config.fatorRpmIdioma?.[idioma] ?? 1;
  const [min, max] = (config.nichos[canal.nicho]?.rpm ?? [1, 3]).map(r => r * fator);
  return {
    ...v, idioma, canal: canal.nome, nicho: canal.nicho, inscritos: canal.inscritos, canalCriadoEm: canal.criadoEm,
    // Piso na mediana: canal quase sem público gerava multiplicadores de milhares.
    rpmMin: +min.toFixed(1), rpmMax: +max.toFixed(1),
    multiplicador: +(v.views / Math.max(canal.mediana, config.medianaMinima ?? 1)).toFixed(1),
    receitaMin: Math.round((v.views / 1000) * min), receitaMax: Math.round((v.views / 1000) * max),
    viewsDia: Math.round(v.views / Math.max(1, (agora - Date.parse(v.data)) / DIA)),
  };
}

function filtrar(base, config, p, agora) {
  const q = semAcento((p.get("q") ?? "").trim());
  const dias = Number(p.get("dias")) || 0;
  const faixa = { curto: [0, 900], medio: [900, 1800], longo: [1800, Infinity] }[p.get("duracao")];
  const minReceita = Number(p.get("minReceita")) || 0;
  const ids = p.has("ids") ? new Set(p.get("ids").split(",")) : null;
  const padrao = config.idiomasPadrao ?? config.idiomas;
  const envios = {};
  for (const v of Object.values(base.videos)) envios[v.canalId] = (envios[v.canalId] ?? 0) + 1;
  const lista = Object.values(base.videos)
    .filter(v => base.canais[v.canalId] && !base.canais[v.canalId].oculto)
    .map(v => enriquecer(v, base, config, agora))
    .filter(v =>
      (ids ? ids.has(v.id) : p.get("todos") === "1" || (v.multiplicador >= config.multiplicadorViral && v.views >= config.minViews && envios[v.canalId] >= (config.minVideosCanal ?? 1))) &&
      // Sem idioma escolhido, vale a lista do config.json; vídeo sem idioma declarado passa.
      (ids || p.get("idioma") || !v.idioma || !padrao?.length || padrao.includes(v.idioma)) &&
      (!p.get("nicho") || v.nicho === p.get("nicho")) &&
      (p.get("perfil") !== "pequeno" || v.inscritos < 100000) &&
      (p.get("perfil") !== "novo" || agora - Date.parse(v.canalCriadoEm) <= 365 * DIA) &&
      (!p.get("idioma") || v.idioma === p.get("idioma")) &&
      (!p.get("canal") || v.canalId === p.get("canal")) &&
      (!dias || agora - Date.parse(v.data) <= dias * DIA) &&
      (!faixa || (v.segundos >= faixa[0] && v.segundos < faixa[1])) &&
      (v.receitaMin + v.receitaMax) / 2 >= minReceita &&
      (!q || semAcento(`${v.titulo} ${v.canal}`).includes(q)));
  const ordens = {
    receita: (a, b) => b.receitaMin + b.receitaMax - a.receitaMin - a.receitaMax,
    views: (a, b) => b.views - a.views,
    recentes: (a, b) => Date.parse(b.data) - Date.parse(a.data),
    ritmo: (a, b) => b.viewsDia - a.viewsDia,
    fora: (a, b) => b.multiplicador - a.multiplicador,
  };
  // Embaralhar com semente: a ordem se mantém entre uma página e outra.
  if (p.get("ordem") === "aleatorio") {
    const semente = p.get("semente") ?? "";
    const sorte = new Map(lista.map(v => [v.id, [...semente + v.id].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0]));
    return lista.sort((a, b) => sorte.get(a.id) - sorte.get(b.id));
  }
  return lista.sort(ordens[p.get("ordem")] ?? ordens.fora);
}

export function listarVideos(base, config, p, agora = Date.now()) {
  const lista = filtrar(base, config, p, agora);
  const pagina = Math.max(1, Math.floor(Number(p.get("pagina")) || 1));
  return { total: lista.length, itens: lista.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA) };
}

export function listarCanais(base, config, p, agora = Date.now()) {
  const porCanal = new Map();
  // Reaproveita os filtros dos vídeos e agrupa o resultado por canal.
  for (const v of filtrar(base, config, p, agora)) (porCanal.get(v.canalId) ?? porCanal.set(v.canalId, []).get(v.canalId)).push(v);
  const lista = [...porCanal].map(([id, vs]) => ({
    ...base.canais[id], virais: vs.length,
    views: vs.reduce((s, v) => s + v.views, 0),
    virais30d: vs.filter(v => agora - Date.parse(v.data) <= 30 * DIA).length,
  })).sort((a, b) => b.virais - a.virais || b.views - a.views);
  const pagina = Math.max(1, Math.floor(Number(p.get("pagina")) || 1));
  return { total: lista.length, itens: lista.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA) };
}

// Números do topo e contagem por nicho. Os nichos ignoram o nicho já escolhido.
export function resumir(base, config, p, agora = Date.now()) {
  const semNicho = new URLSearchParams(p);
  semNicho.delete("nicho");
  const nichos = {};
  for (const v of filtrar(base, config, semNicho, agora)) nichos[v.nicho] = (nichos[v.nicho] ?? 0) + 1;
  const tudo = filtrar(base, config, new URLSearchParams(), agora);
  return {
    videos: tudo.length,
    canais: new Set(tudo.map(v => v.canalId)).size,
    receita: tudo.reduce((s, v) => s + (v.receitaMin + v.receitaMax) / 2, 0),
    fortes: tudo.filter(v => v.multiplicador >= 10).length,
    semana: tudo.filter(v => agora - Date.parse(v.data) <= 7 * DIA).length,
    nichos: Object.entries(nichos).sort((a, b) => b[1] - a[1]),
  };
}
