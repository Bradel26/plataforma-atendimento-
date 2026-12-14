import type { PerguntaDeReferencia } from './assistente.perguntas';
import type { Plano } from './assistente.plano';

const semAcento = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Compara um plano com o esperado; devolve a lista de divergencias (vazia = correto). */
export function conferePlano(plano: Plano | null, espera: PerguntaDeReferencia['espera']): string[] {
  if (!plano) return ['sem plano'];
  const erros: string[] = [];
  if (plano.entidade !== espera.entidade) erros.push(`entidade ${plano.entidade}`);
  if (espera.metrica !== undefined) {
    const aceitas = Array.isArray(espera.metrica) ? espera.metrica : [espera.metrica];
    if (!aceitas.includes(plano.metrica)) erros.push(`metrica ${plano.metrica}`);
  }
  if (espera.situacao !== undefined && plano.situacao !== espera.situacao) erros.push(`situacao ${plano.situacao}`);
  if (espera.periodoDias !== undefined && plano.periodoDias !== espera.periodoDias) erros.push(`periodo ${plano.periodoDias}`);
  if (espera.busca !== undefined && !semAcento(plano.busca ?? '').includes(espera.busca)) erros.push(`busca ${plano.busca}`);
  return erros;
}
