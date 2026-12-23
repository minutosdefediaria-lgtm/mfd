# Filão

Encontra vídeos longos que renderam muito acima da mediana do próprio canal. Roda só no seu computador.

## Ligar a busca real
1. No Google Cloud Console, crie um projeto, ative **YouTube Data API v3** e crie uma **chave de API**.
2. Copie `.env.example` para `.env` e cole a chave depois de `YOUTUBE_API_KEY=`. Não envie a chave a ninguém.
3. `node servidor.mjs` e abra http://127.0.0.1:4317

No Windows, também dá para clicar duas vezes em `Abrir Filao.cmd`.

A coleta roda ao abrir o servidor, se a última tiver mais de um dia, e pelo botão **Coletar agora**.

## Análise no app do Gemini (grátis)

No vídeo, clique em "Analisar no Gemini (grátis)": o pedido é copiado e o Gemini abre; cole e envie. A resposta fica lá, não é salva no Filão.

## Análise pela API do Gemini (paga para algumas contas)

O botão "Analisar com IA" só aparece com `"analiseApi": true` no `config.json`. Se o Google negar a faixa grátis ao projeto (erro 403), é preciso ativar a cobrança.
1. Em https://aistudio.google.com/apikey crie uma chave de API.
2. Acrescente no `.env` uma linha `GEMINI_API_KEY=` seguida da chave e reinicie o servidor.
3. Abra um vídeo e clique em **Analisar com IA**.

O Gemini recebe o link e assiste ao vídeo. Só vídeos públicos. Cada análise fica salva em `data/base.json`. Na faixa grátis há limite diário (até 8 h de vídeo, além dos limites por minuto) e o Google usa o conteúdo enviado para melhorar os produtos dele. O modelo fica em `modeloIA`, no `config.json`.

## Minhas ideias

Abra um vídeo e clique em **Salvar nas minhas ideias** para anotar e colar a análise. Tudo fica em `data/ideias.json`; para ter uma cópia, copie esse arquivo.

## Publicar de graça (GitHub Pages)

O site publicado é só de consulta: busca, filtros, temas e análise no Gemini. As ideias ficam no navegador de quem visita. Raio-X, coleta manual e ocultar canal continuam só no computador.

1. Crie um repositório **público** vazio no GitHub e envie este projeto. `.env` e `data/` ficam de fora.
2. Em **Settings → Secrets and variables → Actions**, crie o segredo `YOUTUBE_API_KEY`.
3. Em **Settings → Pages**, escolha **GitHub Actions** como origem.
4. Em **Actions → Atualizar o Filão → Run workflow**. Depois ele roda uma vez por dia.

O GitHub desliga agendamentos de repositórios sem atividade por 60 dias; se acontecer, reative na aba Actions.

## Como decide
- **Descoberta:** busca os vídeos mais vistos dos últimos 30 dias para cada termo de `config.json`.
- **Acompanhamento:** relê os 50 envios mais recentes de cada canal conhecido.
- **Viral:** pelo menos 2× a mediana desses envios e 50 mil views, em canal com 4 ou mais vídeos longos. A mediana tem piso de 5 mil. Os idiomas que aparecem estão na lista `idiomas`. Tudo ajustável em `config.json`.
- **Receita:** views ÷ 1.000 × faixa de RPM do nicho. São palpites seus em `config.json`, não dados do canal.
- **Canal sem rosto:** não dá para detectar automaticamente. Use **Ocultar este canal**.

## Limites
- A cota padrão da API é diária. Se acabar, reduza `maxBuscasPorColeta`.
- Canais que caírem na busca fora do nicho entram mesmo assim.
- As condições da API do YouTube limitam por quanto tempo os dados podem ser guardados. Leia antes de oferecer isto a outras pessoas.
