// Roda no GitHub Actions: coleta, descarta o que não é atualizado há 30 dias e gera o site.
import { readFile } from "node:fs/promises";
import { clienteYoutube } from "./youtube.mjs";
import { coletar } from "./coletor.mjs";
import { carregar, salvar } from "./armazem.mjs";
import { exportar } from "./exportar.mjs";

const chave = process.env.YOUTUBE_API_KEY;
if (!chave) throw new Error("Falta o segredo YOUTUBE_API_KEY no repositório.");
const config = JSON.parse(await readFile(new URL("./config.json", import.meta.url), "utf8"));
const base = await carregar();

try { console.log(await coletar(clienteYoutube(chave), config, base, salvar)); }
catch (e) {
  if (!e.cota || !Object.keys(base.videos).length) throw e;
  console.log("Cota da API acabou; publico o que já há.");
}

const limite = Date.now() - 30 * 864e5;
for (const [id, c] of Object.entries(base.canais)) if (!(c.atualizadoEm > limite)) delete base.canais[id];
for (const [id, v] of Object.entries(base.videos)) if (!base.canais[v.canalId]) delete base.videos[id];
await salvar(base);
console.log(await exportar(base, config));
