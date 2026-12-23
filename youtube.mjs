// Cliente mínimo da YouTube Data API v3. A chave vai no cabeçalho, nunca na URL nem em mensagens de erro.
export function clienteYoutube(chave, buscar = fetch) {
  return async function api(recurso, parametros) {
    const url = `https://www.googleapis.com/youtube/v3/${recurso}?${new URLSearchParams(parametros)}`;
    const r = await buscar(url, { headers: { "x-goog-api-key": chave }, signal: AbortSignal.timeout(30000) });
    const corpo = await r.json().catch(() => ({}));
    if (!r.ok) {
      const erro = new Error(`YouTube ${recurso}: ${r.status} ${corpo.error?.errors?.[0]?.reason ?? ""}`.trim());
      erro.status = r.status;
      erro.cota = /quota|rateLimit/i.test(corpo.error?.errors?.[0]?.reason ?? "");
      throw erro;
    }
    return corpo;
  };
}
