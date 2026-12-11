/** Geometria do mapa baixada uma vez por sessão (arquivos estáticos de `public/geo`). */
const geometrias = new Map<string, Promise<unknown>>();

export function geometria<T>(arquivo: string): Promise<T> {
  let p = geometrias.get(arquivo);
  if (!p) {
    p = fetch(`/geo/${arquivo}.json`).then((r) => {
      if (!r.ok) throw new Error('Falha ao carregar o mapa');
      return r.json();
    });
    p.catch(() => geometrias.delete(arquivo));
    geometrias.set(arquivo, p);
  }
  return p as Promise<T>;
}
