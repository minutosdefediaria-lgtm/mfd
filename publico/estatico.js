// No site publicado não há servidor: as consultas rodam no navegador e as ideias ficam nele.
import { listarVideos, listarCanais, resumir, temas } from "./consultas.js";

const GUARDA = "filao:ideias";
const lerIdeias = () => { try { return JSON.parse(localStorage.getItem(GUARDA)) ?? {}; } catch { return {}; } };

export async function criarApi() {
  const { base, config } = await (await fetch("dados.json", { cache: "no-cache" })).json();
  const rotas = { videos: listarVideos, canais: listarCanais, resumo: resumir, temas };
  return async function api(caminho, corpo) {
    const url = new URL(caminho, "http://x");
    const rota = url.pathname.replace("/api/", "");
    if (rota === "ideias") {
      const ideias = lerIdeias();
      if (!corpo) return Object.values(ideias).sort((a, b) => b.salvoEm - a.salvoEm);
      const atual = ideias[corpo.id];
      if (corpo.remover) delete ideias[corpo.id];
      else {
        const video = atual?.video ?? listarVideos(base, config, new URLSearchParams({ ids: corpo.id })).itens[0];
        if (!video) throw new Error("Vídeo desconhecido.");
        ideias[corpo.id] = { video, salvoEm: atual?.salvoEm ?? Date.now(), anotacao: corpo.anotacao ?? atual?.anotacao ?? "", analise: corpo.analise ?? atual?.analise ?? "" };
      }
      localStorage.setItem(GUARDA, JSON.stringify(ideias));
      return { ok: true };
    }
    if (rota === "status") {
      return { demo: false, temChave: false, coletando: false, iaApi: false, ultimaColeta: base.ultimaColeta, erro: null,
        nichos: Object.keys(config.nichos),
        idiomas: [...new Set(Object.values(base.videos).map(v => v.idioma))].filter(v => config.idiomas.includes(v)).sort() };
    }
    if (rota === "analise") return null;
    if (rotas[rota]) return rotas[rota](base, config, url.searchParams);
    throw new Error("Isso só funciona no Filão do seu computador.");
  };
}
