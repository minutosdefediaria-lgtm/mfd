import http from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { clienteYoutube } from "./youtube.mjs";
import { clienteGemini } from "./gemini.mjs";
import { coletar, atualizarCanais } from "./coletor.mjs";
import * as armazem from "./armazem.mjs";
import { demonstracao } from "./dados.mjs";
import { listarVideos, listarCanais, resumir, temas } from "./consultas.mjs";

const ARQUIVOS = { "/": ["index.html", "text/html"], "/app.js": ["app.js", "text/javascript"], "/estilo.css": ["estilo.css", "text/css"] };

export async function criarServidor({ config, base, api, analisar = null, salvar = armazem.salvar, ideias = {}, salvarIdeias = d => armazem.salvar(d, armazem.IDEIAS) }) {
  const demo = demonstracao(config);
  const visivel = () => (Object.keys(base.videos).length ? base : demo);
  let ocupado = false, ultimoErro = null;

  // Uma escrita na base por vez.
  async function exclusivo(tarefa) {
    if (ocupado) throw Object.assign(new Error("Já há uma coleta em andamento."), { http: 409 });
    if (!api) throw Object.assign(new Error("Falta a YOUTUBE_API_KEY no arquivo filao/.env."), { http: 503 });
    ocupado = true;
    try { return await tarefa(); }
    finally { ocupado = false; }
  }

  const coletarAgora = () => exclusivo(async () => {
    ultimoErro = null;
    try { return await coletar(api, config, base, salvar); }
    catch (e) { ultimoErro = e.cota ? "A cota diária da API acabou. Tente amanhã." : e.message; throw e; }
  });

  let analisando = false;

  async function analise(id) {
    const video = Object.hasOwn(base.videos, id) ? base.videos[id] : null;
    if (!video) throw Object.assign(new Error("Vídeo de demonstração ou desconhecido."), { http: 404 });
    base.analises ??= {};
    if (base.analises[id]) return base.analises[id];
    if (!analisar) throw Object.assign(new Error("Falta a GEMINI_API_KEY no arquivo filao/.env. Cole a chave e reinicie o servidor."), { http: 503 });
    if (analisando) throw Object.assign(new Error("Já há uma análise em andamento. Espere ela terminar."), { http: 409 });
    analisando = true;
    try {
      const c = base.canais[video.canalId];
      const item = listarVideos(base, config, new URLSearchParams({ ids: id, todos: "1" })).itens[0];
      const r = await analisar({ ...video, id, canal: c?.nome ?? "", nicho: c?.nicho ?? "", multiplicador: item?.multiplicador ?? 1 });
      base.analises[id] = r;
      await salvar(base);
      return r;
    } finally { analisando = false; }
  }

  // Ideias do usuário ficam em arquivo próprio e guardam uma cópia do vídeo, caso ele saia da base.
  const itemDe = id => Object.hasOwn(base.videos, id) ? listarVideos(base, config, new URLSearchParams({ ids: id, todos: "1" })).itens[0] : null;
  const listarIdeias = () => Object.values(ideias).sort((a, b) => b.salvoEm - a.salvoEm)
    .map(i => ({ ...i, video: itemDe(i.video.id) ?? i.video }));

  async function guardarIdeia({ id, anotacao, analise, remover }) {
    const chave = String(id ?? "");
    const atual = Object.hasOwn(ideias, chave) ? ideias[chave] : null;
    if (remover) {
      if (atual) { delete ideias[chave]; await salvarIdeias(ideias); }
      return { ok: true };
    }
    const video = atual?.video ?? itemDe(chave);
    if (!video) throw Object.assign(new Error("Vídeo de demonstração ou desconhecido."), { http: 404 });
    const texto = (novo, antigo = "") => typeof novo === "string" ? novo.slice(0, 50000) : antigo;
    ideias[chave] = { video, salvoEm: atual?.salvoEm ?? Date.now(), anotacao: texto(anotacao, atual?.anotacao), analise: texto(analise, atual?.analise) };
    await salvarIdeias(ideias);
    return { ok: true };
  }

  async function raiox(entrada, escolhido) {
    const texto = String(entrada ?? "").trim();
    const id = texto.match(/UC[\w-]{22}/)?.[0];
    const handle = texto.match(/@[\w.-]{3,}/)?.[0];
    if (!id && !handle) throw Object.assign(new Error("Cole o link com @nome ou o ID do canal."), { http: 400 });
    return exclusivo(async () => {
      const r = await api("channels", { part: "id", ...(id ? { id } : { forHandle: handle }) });
      const canalId = r.items?.[0]?.id;
      if (!canalId) throw Object.assign(new Error("Canal não encontrado."), { http: 404 });
      const valido = Object.hasOwn(config.nichos, escolhido ?? "") ? escolhido : null;
      const nicho = valido ?? base.canais[canalId]?.nicho;
      if (!nicho) throw Object.assign(new Error("Canal novo: escolha o nicho, ele define a estimativa de receita."), { http: 400 });
      await atualizarCanais(api, config, base, { [canalId]: nicho }, { semLimite: true });
      await salvar(base);
      if (valido && base.canais[canalId]) { base.canais[canalId].nicho = valido; await salvar(base); }
      const c = base.canais[canalId];
      if (!c) throw Object.assign(new Error("Esse canal não tem vídeos públicos."), { http: 404 });
      const recentes = Object.values(base.videos).filter(v => v.canalId === canalId && Date.now() - Date.parse(v.data) <= 30 * 864e5);
      const views30d = recentes.reduce((s, v) => s + v.views, 0);
      const fator = config.fatorRpmIdioma?.[recentes.find(v => v.idioma)?.idioma] ?? 1;
      const [min, max] = config.nichos[c.nicho].rpm.map(r => r * fator);
      return { canal: c, videos30d: recentes.length, views30d, receitaMin: Math.round((views30d / 1000) * min), receitaMax: Math.round((views30d / 1000) * max) };
    });
  }

  const servidor = http.createServer(async (req, res) => {
    const json = (status, corpo) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(corpo));
    };
    try {
      // Só atende o próprio computador, inclusive contra páginas que apontem um domínio para 127.0.0.1.
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? "")) return json(403, { erro: "Host não permitido." });
      const url = new URL(req.url, "http://localhost");
      const rota = url.pathname;

      if (req.method === "POST") {
        // Exigir JSON impede que outro site dispare coletas por formulário.
        if (!req.headers["content-type"]?.startsWith("application/json")) return json(415, { erro: "Envie JSON." });
        let texto = "";
        for await (const parte of req) {
          texto += parte;
          if (texto.length > (rota === "/api/ideias" ? 200000 : 2000)) return json(413, { erro: "Pedido grande demais." });
        }
        const corpo = JSON.parse(texto || "{}");
        if (rota === "/api/ideias") return json(200, await guardarIdeia(corpo));
        if (rota === "/api/coletar") return json(200, await coletarAgora());
        if (rota === "/api/analisar") return json(200, await analise(String(corpo.id ?? "")));
        if (rota === "/api/raiox") return json(200, await raiox(corpo.canal, corpo.nicho));
        if (rota === "/api/ocultar") {
          if (ocupado) return json(409, { erro: "Espere a coleta terminar." });
          if (!Object.hasOwn(base.canais, corpo.canalId)) return json(404, { erro: "Canal de demonstração ou desconhecido." });
          base.canais[corpo.canalId].oculto = corpo.ocultar !== false;
          await salvar(base);
          return json(200, { ok: true });
        }
        return json(404, { erro: "Não encontrado." });
      }
      if (req.method !== "GET") return json(405, { erro: "Método não suportado." });

      if (rota === "/api/status") {
        const b = visivel();
        return json(200, { demo: b === demo, temChave: !!api, iaApi: !!analisar && !!config.analiseApi, coletando: ocupado, ultimaColeta: base.ultimaColeta, erro: ultimoErro,
          nichos: Object.keys(config.nichos), idiomas: [...new Set([...Object.values(b.videos).map(v => v.idioma), ...Object.values(b.idiomaCanal ?? {})])].filter(v => config.idiomas.includes(v)).sort() });
      }
      if (rota === "/api/analise") return json(200, base.analises?.[url.searchParams.get("id")] ?? null);
      if (rota === "/api/ocultos") return json(200, Object.values(base.canais).filter(c => c.oculto).map(c => ({ canalId: c.id, nome: c.nome })));
      if (rota === "/api/ideias") return json(200, listarIdeias());
      if (rota === "/api/videos") return json(200, listarVideos(visivel(), config, url.searchParams));
      if (rota === "/api/resumo") return json(200, resumir(visivel(), config, url.searchParams));
      if (rota === "/api/temas") return json(200, temas(visivel(), config, url.searchParams));
      if (rota === "/api/canais") return json(200, listarCanais(visivel(), config, url.searchParams));

      const arq = ARQUIVOS[rota];
      if (!arq) return json(404, { erro: "Não encontrado." });
      res.writeHead(200, { "content-type": `${arq[1]}; charset=utf-8` });
      res.end(await readFile(new URL(`./publico/${arq[0]}`, import.meta.url)));
    } catch (e) {
      json(e.http ?? (e instanceof SyntaxError ? 400 : 502), { erro: e.cota ? "A cota diária da API acabou. Tente amanhã." : e.message });
    }
  });
  servidor.coletarAgora = coletarAgora;
  return servidor;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { process.loadEnvFile(new URL("./.env", import.meta.url)); } catch (e) { if (e.code !== "ENOENT") throw e; }
  const config = JSON.parse(await readFile(new URL("./config.json", import.meta.url), "utf8"));
  const base = await armazem.carregar();
  const ideias = await armazem.carregar(armazem.IDEIAS, {});
  const chave = process.env.YOUTUBE_API_KEY;
  const chaveIA = process.env.GEMINI_API_KEY;
  const servidor = await criarServidor({ config, base, ideias, api: chave ? clienteYoutube(chave) : null, analisar: chaveIA ? clienteGemini(chaveIA, config.modeloIA) : null });
  const porta = Number(process.env.PORT) || 4317;
  servidor.listen(porta, "127.0.0.1", () => console.log(`Filão em http://127.0.0.1:${porta}`));

  // Atualização automática: enquanto o servidor estiver aberto, coleta uma vez por dia.
  let tentativa = 0;
  const conferir = () => {
    const velha = Date.now() - Date.parse(base.ultimaColeta ?? 0) > 864e5 || !base.ultimaColeta;
    if (!chave || !velha || Date.now() - tentativa < 6 * 36e5) return;
    tentativa = Date.now();
    servidor.coletarAgora().catch(e => console.error(e.message));
  };
  conferir();
  setInterval(conferir, 36e5);
}
