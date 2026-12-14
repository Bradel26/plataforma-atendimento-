/**
 * Consultor de cada território, a regra geral do site de prospecção (`responsavelPara`
 * em listas.ts dela): padrão por estado, com exceções por microrregião. É o que ela
 * mostra no filtro "Consultor" dos pendentes. Manter igual à dela.
 */

const POR_UF: Record<string, string> = { PA: 'Luis Carlos', MA: 'Ronaldo', TO: 'Mateus', GO: 'Leandro' };

/** Chave da microrregião sem acento, caixa, espaço ou pontuação ("Tucumã–São Félix do Xingu" → "tucumasaofelixdoxingu"). */
const chave = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const POR_MICRORREGIAO: Record<string, string> = {
  // PA com Leandro
  tucurui: 'Leandro',
  parauapebas: 'Leandro',
  maraba: 'Leandro',
  paragominas: 'Leandro',
  // PA com Mateus
  redencao: 'Mateus',
  tucumasaofelixdoxingu: 'Mateus',
  xinguara: 'Mateus',
  // TO com Ronaldo
  araguaina: 'Ronaldo',
  araguatins: 'Ronaldo',
  tocantinopolis: 'Ronaldo',
};

/** Nome do consultor do território; vazio fora de PA, MA, TO e GO. */
export function responsavelDoTerritorio(uf: string | null | undefined, microrregiao: string | null | undefined): string {
  const mr = chave(microrregiao ?? '');
  if (mr && POR_MICRORREGIAO[mr]) return POR_MICRORREGIAO[mr];
  return POR_UF[(uf ?? '').trim().toUpperCase()] ?? '';
}
