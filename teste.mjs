import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { criarServidor } from "./servidor.mjs";
import { segundos, mediana } from "./coletor.mjs";
import { vazia } from "./armazem.mjs";
import { clienteGemini, ESQUEMA } from "./gemini.mjs";

const config = JSON.parse(await readFile(new URL("./config.json", import.meta.url), "utf8"));
const canalId = `UC${"a".repeat(22)}`;

// YouTube simulado: um canal com quatro vídeos longos (um estourado) e um curto.
const chamadas = [];
async function apiFalsa(recurso, p) {
  chamadas.push(recurso);
  if (recurso === "search") return { items: [{ snippet: { channelId: canalId } }] };
  if (recurso === "channels") return { items: [{ id: canalId, snippet: { title: "Canal Teste" }, statistics: { subscriberCount: "900" }, contentDetails: { relatedPlaylists: { uploads: "UU" } } }] };
  if (recurso === "playlistItems") return { items: ["a", "b", "c", "d", "curto"].map(videoId => ({ contentDetails: { videoId } })) };
  return { items: p.id.split(",").map(id => ({
    id, snippet: { title: `Vídeo ${id}`, publishedAt: new Date().toISOString(), defaultAudioLanguage: "en-US" },
    statistics: { viewCount: id === "d" ? "900000" : "100000" }, contentDetails: { duration: id === "curto" ? "PT45S" : "PT10M" },
  })) };
}

async function subir(t, api, analisar) {
  const base = vazia();
  const s = await criarServidor({ config, base, api, analisar, salvar: async () => {}, salvarIdeias: async () => {} });
  await new Promise(ok => s.listen(0, "127.0.0.1", ok));
  t.after(() => s.close());
  const raiz = `http://127.0.0.1:${s.address().port}`;
  const get = async p => (await fetch(raiz + p)).json();
  const post = (p, corpo, tipo = "application/json") => fetch(raiz + p, { method: "POST", headers: { "content-type": tipo }, body: JSON.stringify(corpo) });
  return { base, get, post };
}

test("conversões", () => {
  assert.equal(segundos("PT1H2M3S"), 3723);
  assert.equal(segundos("P1DT1S"), 86401);
  assert.equal(mediana([1, 9, 3, 5]), 4);
});

test("coleta, marca o viral e ignora vídeo curto", async t => {
  const { base, get, post } = await subir(t, apiFalsa);
  assert.equal((await get("/api/status")).demo, true);
  assert.equal((await post("/api/coletar", {})).status, 200);
  assert.equal(Object.keys(base.videos).length, 4);
  const virais = await get("/api/videos");
  assert.deepEqual(virais.itens.map(v => [v.id, v.multiplicador]), [["d", 9]]);
  assert.equal((await get("/api/videos?todos=1")).total, 4);
  assert.equal((await get("/api/canais")).itens[0].virais, 1);
  assert.equal((await get("/api/videos?q=VIDEO")).total, 1);
  await post("/api/ocultar", { canalId });
  assert.equal((await get("/api/videos?todos=1")).total, 0);
  assert.equal((await get("/api/ocultos"))[0].canalId, canalId);
  await post("/api/ocultar", { canalId, ocultar: false });
  assert.equal((await get("/api/videos?todos=1")).total, 4);
});

test("raio-x e proteções", async t => {
  const { post } = await subir(t, apiFalsa);
  assert.equal((await post("/api/raiox", { canal: "youtube.com/@teste" })).status, 400);
  const r = await (await post("/api/raiox", { canal: "youtube.com/@teste", nicho: "Terror" })).json();
  assert.equal(r.views30d, 1200000);
  assert.equal((await post("/api/raiox", { canal: "xx" })).status, 400);
  assert.equal((await post("/api/coletar", {}, "text/plain")).status, 415);
});

test("sem chave, a coleta explica o que falta", async t => {
  const { post } = await subir(t, null);
  const r = await post("/api/coletar", {});
  assert.equal(r.status, 503);
  assert.match((await r.json()).erro, /YOUTUBE_API_KEY/);
});

const exemplo = esquema => esquema.type === "string" ? "x" : esquema.type === "array" ? [exemplo(esquema.items)]
  : Object.fromEntries(Object.entries(esquema.properties).map(([k, v]) => [k, exemplo(v)]));
const resposta = (status, corpo) => ({ ok: status < 400, status, json: async () => corpo });
const saida = valor => resposta(200, { steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify(valor) }] }] });

test("análise: manda o link, guarda o resultado e não repete o pedido", async t => {
  const pedidos = [];
  const analisar = clienteGemini("segredo", "modelo-x", async (url, o) => { pedidos.push({ url, ...o }); return saida(exemplo(ESQUEMA)); });
  const { post, get } = await subir(t, apiFalsa, analisar);
  await post("/api/coletar", {});
  assert.equal(await get("/api/analise?id=d"), null);
  assert.equal((await (await post("/api/analisar", { id: "d" })).json()).resumo, "x");
  assert.equal((await post("/api/analisar", { id: "d" })).status, 200);
  assert.equal(pedidos.length, 1);
  assert.equal(JSON.parse(pedidos[0].body).input[1].uri, "https://www.youtube.com/watch?v=d");
  assert.ok(!pedidos[0].url.includes("segredo"));
  assert.equal((await get("/api/analise?id=d")).modelo, "modelo-x");
  assert.equal((await post("/api/analisar", { id: "__proto__" })).status, 404);
});

test("análise: erros não vazam a chave nem guardam resposta incompleta", async () => {
  const video = { id: "d" };
  await assert.rejects(clienteGemini("segredo", "m", async () => resposta(400, { error: { message: "chave segredo inválida" } }))(video), e => !e.message.includes("segredo"));
  await assert.rejects(clienteGemini("k", "m", async () => resposta(429, {}))(video), e => e.http === 429);
  await assert.rejects(clienteGemini("k", "m", async () => saida({ resumo: "x" }))(video), /incompleta/);
});

test("minhas ideias: salva texto, mantém a cópia do vídeo e remove", async t => {
  const { base, get, post } = await subir(t, apiFalsa);
  await post("/api/coletar", {});
  assert.equal((await post("/api/ideias", { id: "__proto__" })).status, 404);
  await post("/api/ideias", { id: "d", anotacao: "fazer versão curta" });
  await post("/api/ideias", { id: "d", analise: "x".repeat(5000) });
  delete base.videos.d;
  const [ideia] = await get("/api/ideias");
  assert.equal(ideia.anotacao, "fazer versão curta");
  assert.equal(ideia.analise.length, 5000);
  assert.equal(ideia.video.titulo, "Vídeo d");
  await post("/api/ideias", { id: "d", remover: true });
  assert.deepEqual(await get("/api/ideias"), []);
});
