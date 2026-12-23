import { readFile, writeFile, rename, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ARQUIVO = fileURLToPath(new URL("./data/base.json", import.meta.url));
export const IDEIAS = fileURLToPath(new URL("./data/ideias.json", import.meta.url));
export const vazia = () => ({ canais: {}, videos: {}, cursor: 0, ultimaColeta: null });

export async function carregar(arquivo = ARQUIVO, inicial = vazia()) {
  try {
    return JSON.parse(await readFile(arquivo, "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return inicial;
    throw e; // base corrompida: parar é melhor do que sobrescrever
  }
}

// Em fila: coleta e análise podem querer gravar ao mesmo tempo.
let fila = Promise.resolve();
export function salvar(base, arquivo = ARQUIVO) {
  const gravar = async () => {
    await mkdir(path.dirname(arquivo), { recursive: true });
    await writeFile(`${arquivo}.tmp`, JSON.stringify(base));
    await rename(`${arquivo}.tmp`, arquivo);
  };
  return (fila = fila.then(gravar, gravar));
}
