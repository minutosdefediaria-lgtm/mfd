const DIA = 864e5;
const semAcento = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const POR_PAGINA = 24;

function ganhoPorDia(historico = []) {
  if (historico.length < 2) return null;
  const [[t0, v0], [t1, v1]] = historico.slice(-2);
  return Math.max(0, Math.round((v1 - v0) / Math.max(0.5, (t1 - t0) / DIA)));
}

function enriquecer({ historico, ...v }, base, config, agora) {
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
    ganhoDia: ganhoPorDia(historico),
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
    acelerando: (a, b) => (b.ganhoDia ?? -1) - (a.ganhoDia ?? -1),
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

// Palavras que não dizem o assunto do vídeo, nos idiomas coletados.
const VAZIAS = new Set(("were been does gets what when your with that this from would have will they them their there than then into about just like " +
  "como para você voce sobre mais quando porque esse essa este esta todo toda pode poder seria " +
  "cómo tus una pero cuando pudieras sobre todos todas pour avec dans tout tous pouvais votre cette sans " +
  "wenn dein eine einen über dass wird nicht neden nasıl için olsaydı daha " +
  "happens happened could every ever never only even more most explained documentary story history video full part years " +
  "documentario documentaire documental belgesel erklärt animation").split(" ").map(semAcento));

// Tema = par de palavras que aparece em vídeos virais de pelo menos três canais diferentes.
export function temas(base, config, p, agora = Date.now()) {
  const pares = new Map();
  for (const v of filtrar(base, config, p, agora)) {
    const palavras = [...new Set(semAcento(v.titulo).split(/[^\p{L}\p{M}\p{N}]+/u).filter(x => x.length >= 4 && !/^\d+$/.test(x) && !VAZIAS.has(x)))].slice(0, 14).sort();
    palavras.forEach((a, i) => palavras.slice(i + 1).forEach(b => {
      const chave = `${a} + ${b}`;
      (pares.get(chave) ?? pares.set(chave, []).get(chave)).push(v);
    }));
  }
  const usados = new Set(), itens = [];
  const candidatos = [...pares].map(([tema, videos]) => ({ tema, videos, canais: new Set(videos.map(v => v.canalId)).size, views: videos.reduce((s, v) => s + v.views, 0) }))
    .filter(t => t.canais >= 3).sort((a, b) => b.canais - a.canais || b.views - a.views);
  for (const t of candidatos) {
    if (t.videos.filter(v => usados.has(v.id)).length > t.videos.length / 2) continue;
    t.videos.forEach(v => usados.add(v.id));
    // Um exemplo por canal primeiro, para mostrar que o tema se repete.
    const porCanal = [...new Map([...t.videos].sort((a, b) => a.views - b.views).map(v => [v.canalId, v])).values()].reverse();
    itens.push({ tema: t.tema, canais: t.canais, total: t.videos.length, views: t.views, exemplos: porCanal.slice(0, 4) });
    if (itens.length === 30) break;
  }
  return { total: itens.length, itens };
}

// Todos os virais, de qualquer idioma: é o que vai para o site publicado.
export const virais = (base, config, agora = Date.now()) =>
  filtrar(base, { ...config, idiomas: [], idiomasPadrao: [] }, new URLSearchParams(), agora);
