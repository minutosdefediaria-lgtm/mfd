// Gera a pasta site/: a versão somente leitura do Filão, para hospedagem estática.
import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { carregar } from "./armazem.mjs";
import { virais } from "./consultas.mjs";

export async function exportar(base, config, destino = new URL("./site/", import.meta.url)) {
  const escolhidos = new Set(virais(base, config).map(v => v.id));
  const videos = Object.fromEntries(Object.entries(base.videos).filter(([id]) => escolhidos.has(id)));
  const canais = {}, idiomaCanal = {};
  for (const v of Object.values(videos)) {
    canais[v.canalId] = base.canais[v.canalId];
    if (base.idiomaCanal?.[v.canalId]) idiomaCanal[v.canalId] = base.idiomaCanal[v.canalId];
  }
  // Os virais já foram escolhidos; o mínimo de vídeos por canal não se aplica à lista reduzida.
  const nichos = Object.fromEntries(Object.entries(config.nichos).map(([n, x]) => [n, { rpm: x.rpm }]));
  const publico = { ...config, nichos, minVideosCanal: 1 };
  await mkdir(destino, { recursive: true });
  await writeFile(new URL("dados.json", destino), JSON.stringify({ base: { canais, videos, idiomaCanal, ultimaColeta: base.ultimaColeta }, config: publico }));
  const origem = new URL("./publico/", import.meta.url);
  for (const nome of ["app.js", "estilo.css", "estatico.js"]) await copyFile(new URL(nome, origem), new URL(nome, destino));
  await copyFile(new URL("./consultas.mjs", import.meta.url), new URL("consultas.js", destino));
  const html = (await readFile(new URL("index.html", origem), "utf8"))
    .replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  <meta name="filao-estatico" content="1">\n  <meta name="robots" content="noindex">')
    .replace('href="/estilo.css"', 'href="estilo.css"').replace('src="/app.js"', 'src="app.js"').replace('class="marca" href="/"', 'class="marca" href="./"');
  await writeFile(new URL("index.html", destino), html);
  return { videos: escolhidos.size, canais: Object.keys(canais).length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const config = JSON.parse(await readFile(new URL("./config.json", import.meta.url), "utf8"));
  console.log(await exportar(await carregar(), config));
}
