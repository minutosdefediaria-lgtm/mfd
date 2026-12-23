// Base de demonstração, 100% fictícia, usada enquanto não houver coleta real.
import { mediana } from "./coletor.mjs";

const CANAIS = ["Sonar Zero", "Pedra Sobre Pedra", "Hipótese Nove", "Linha Torta", "Troco Contado", "Fauna em Escala",
  "Maré Baixa", "Obra Sem Guindaste", "Depois do Talvez", "Atlas de Bolso", "Juros da História", "Pata e Régua"];
const TEMAS = ["o navio que afundou parado", "a ponte erguida sem cimento", "a noite que durou um mês",
  "a cidade sem estrada", "a moeda de uma tonelada", "o voo sem pouso"];

export function demonstracao(config, agora = Date.now()) {
  let s = 7;
  const rand = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const nichos = Object.keys(config.nichos);
  const base = { canais: {}, videos: {}, cursor: 0, ultimaColeta: null, demo: true };
  CANAIS.forEach((nome, i) => (base.canais[`demo-c${i}`] = { id: `demo-c${i}`, nome, avatar: "", nicho: nichos[i % nichos.length], inscritos: Math.round(3000 + rand() * 4e5) }));
  for (let i = 0; i < 240; i++) {
    const c = `demo-c${Math.floor(rand() * CANAIS.length)}`;
    base.videos[`demo-v${i}`] = {
      id: `demo-v${i}`, canalId: c, titulo: `Exemplo ${i + 1}: ${TEMAS[i % TEMAS.length]}`, thumb: "", idioma: "pt",
      data: new Date(agora - rand() ** 2 * 180 * 864e5).toISOString(),
      segundos: 420 + Math.floor(rand() * 1500), views: Math.round(20000 + rand() ** 3 * 6e6),
    };
  }
  for (const c of Object.values(base.canais)) {
    const l = Object.values(base.videos).filter(v => v.canalId === c.id);
    c.mediana = mediana(l.map(v => v.views));
    for (const v of l) v.multiplicador = +(v.views / c.mediana).toFixed(1);
  }
  return base;
}
