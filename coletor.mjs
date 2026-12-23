const lotes = (lista, n = 50) => Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, i * n + n));

export function segundos(iso = "") {
  const [, d, h, m, s] = iso.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/) ?? [];
  return (+d || 0) * 86400 + (+h || 0) * 3600 + (+m || 0) * 60 + (+s || 0);
}

export const mediana = lista => {
  const o = [...lista].sort((a, b) => a - b), m = o.length >> 1;
  return !o.length ? 0 : o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
};

// Descobre canais novos procurando os vídeos mais vistos de cada termo. Roda um rodízio para poupar cota.
export async function descobrir(api, config, base, agora = Date.now()) {
  // Um idioma por vez, passando por todos os nichos, para cada coleta trazer variedade.
  const idiomas = [...new Set(Object.values(config.nichos).flatMap(n => Object.keys(n.busca)))];
  const termos = idiomas.flatMap(idioma => Object.entries(config.nichos).flatMap(([nicho, n]) => (n.busca[idioma] ?? []).map(q => ({ nicho, q, idioma }))));
  const achados = {};
  for (let i = 0; i < Math.min(config.maxBuscasPorColeta, termos.length); i++) {
    const { nicho, q, idioma } = termos[(base.cursor ?? 0) % termos.length];
    const r = await api("search", {
      part: "snippet", type: "video", order: "viewCount", videoDuration: "medium", maxResults: 50, q,
      relevanceLanguage: idioma,
      publishedAfter: new Date(agora - config.diasDescoberta * 864e5).toISOString(),
    });
    base.cursor = (base.cursor ?? 0) + 1;
    for (const item of r.items ?? []) {
      const id = item.snippet?.channelId;
      if (id && !base.canais[id]) {
        achados[id] = nicho;
        // Vale para vídeos que não declaram idioma.
        if (idioma !== "en") (base.idiomaCanal ??= {})[id] = idioma;
      }
    }
  }
  return achados;
}

// Atualiza canais (novos e já conhecidos) com os últimos 50 envios de cada um.
export async function atualizarCanais(api, config, base, nichoPorId, { semLimite = false } = {}) {
  let atualizados = 0;
  for (const ids of lotes(Object.keys(nichoPorId))) {
    const r = await api("channels", { part: "snippet,statistics,contentDetails", id: ids.join(","), maxResults: 50 });
    for (const c of r.items ?? []) {
      const inscritos = Number(c.statistics?.subscriberCount ?? 0);
      if (!semLimite && !base.canais[c.id] && inscritos > config.maxInscritos) continue;
      const playlist = c.contentDetails?.relatedPlaylists?.uploads;
      if (!playlist) continue;
      let envios;
      try {
        envios = await api("playlistItems", { part: "contentDetails", playlistId: playlist, maxResults: 50 });
      } catch (e) {
        if (e.status === 404) continue; // canal sem envios públicos
        throw e;
      }
      const idsVideos = (envios.items ?? []).map(i => i.contentDetails.videoId);
      const detalhes = idsVideos.length
        ? await api("videos", { part: "snippet,statistics,contentDetails", id: idsVideos.join(",") })
        : { items: [] };
      const longos = (detalhes.items ?? []).filter(v => segundos(v.contentDetails?.duration) >= config.minMinutos * 60);
      const tipico = mediana(longos.map(v => Number(v.statistics?.viewCount ?? 0)));
      const coletadoAntes = base.canais[c.id]?.atualizadoEm;
      base.canais[c.id] = {
        ...base.canais[c.id],
        id: c.id, nome: c.snippet.title, avatar: c.snippet.thumbnails?.default?.url ?? "",
        nicho: base.canais[c.id]?.nicho ?? nichoPorId[c.id], inscritos, criadoEm: c.snippet.publishedAt, mediana: tipico, atualizadoEm: Date.now(),
      };
      for (const v of longos) {
        const views = Number(v.statistics?.viewCount ?? 0);
        // Guarda as últimas leituras de views para saber o que está acelerando.
        const antigo = base.videos[v.id];
        let historico = antigo?.historico ?? (antigo && coletadoAntes ? [[coletadoAntes, antigo.views]] : []);
        if (historico.length && Date.now() - historico.at(-1)[0] < 12 * 36e5) historico = historico.slice(0, -1);
        historico = [...historico, [Date.now(), views]].slice(-8);
        base.videos[v.id] = {
          historico,
          id: v.id, canalId: c.id, titulo: v.snippet.title, data: v.snippet.publishedAt,
          thumb: v.snippet.thumbnails?.medium?.url ?? "",
          idioma: (v.snippet.defaultAudioLanguage ?? v.snippet.defaultLanguage ?? "").slice(0, 2),
          segundos: segundos(v.contentDetails.duration), views,
          multiplicador: tipico ? +(views / tipico).toFixed(1) : 0,
        };
      }
      atualizados++;
    }
  }
  return atualizados;
}

export async function coletar(api, config, base, salvar) {
  // Os atualizados há mais tempo vêm primeiro; o limite protege a cota quando a base crescer.
  const antigos = Object.values(base.canais).filter(c => !c.oculto).sort((a, b) => (a.atualizadoEm ?? 0) - (b.atualizadoEm ?? 0));
  try {
    const novos = await descobrir(api, config, base);
    const vagas = Math.max(0, (config.maxCanaisPorColeta ?? Infinity) - Object.keys(novos).length);
    const conhecidos = Object.fromEntries(antigos.slice(0, vagas).map(c => [c.id, c.nicho]));
    const total = await atualizarCanais(api, config, base, { ...novos, ...conhecidos });
    base.ultimaColeta = new Date().toISOString();
    return { canais: total };
  } finally {
    await salvar(base); // o que foi coletado antes de a cota acabar não se perde
  }
}
