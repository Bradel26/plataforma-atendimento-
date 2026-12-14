/**
 * Cache em memoria com validade, por chave. Guarda a promessa (pedidos simultaneos
 * da mesma chave fazem uma producao so) e descarta a que falhou, para o proximo
 * pedido tentar de novo. Vive no processo: com mais de uma instancia da API, cada
 * uma tem o seu (a validade curta e o que limita a diferenca).
 */
export function criarCacheComValidade<T>(validadeMs: number, agora: () => number = Date.now) {
  const itens = new Map<string, { expira: number; valor: Promise<T> }>();

  const varrerVencidos = (t: number) => {
    for (const [chave, item] of itens) if (item.expira <= t) itens.delete(chave);
  };

  return {
    obter(chave: string, produzir: () => Promise<T>): Promise<T> {
      const t = agora();
      const guardado = itens.get(chave);
      if (guardado && guardado.expira > t) return guardado.valor;
      varrerVencidos(t);
      const valor = produzir();
      const item = { expira: t + validadeMs, valor };
      itens.set(chave, item);
      valor.catch(() => {
        if (itens.get(chave) === item) itens.delete(chave);
      });
      return valor;
    },
    limpar(): void {
      itens.clear();
    },
  };
}
