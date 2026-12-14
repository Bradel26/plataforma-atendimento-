/**
 * Planilhas da pasta de rede (manual 13) na tela: tipos da resposta de
 * `GET /campo/planilhas` e textos. Puro, testável.
 */

export type ExecucaoPlanilha = {
  id: string;
  iniciadaEm: string;
  terminadaEm: string | null;
  simulacao: boolean;
  arquivo: 'CONSOLIDADO' | 'VIVENSIS';
  nomeArquivo: string;
  linhas: number;
  criados: number;
  atualizados: number;
  semMudanca: number;
  naoEncontrados: number;
  pendencias: Array<{ linha: number; nome: string | null; motivo: string; candidatos?: string[] }>;
  campos: Record<string, number>;
  exemplos: Array<{ cartao: string | null; nome: string | null; campo: string; de: unknown; para: unknown }>;
  erro: string | null;
};

export type EstadoPlanilhas = {
  configurado: boolean;
  agenteConfigurado: boolean;
  gravando: boolean;
  execucoes: ExecucaoPlanilha[];
};

export const NOME_DO_ARQUIVO: Record<ExecucaoPlanilha['arquivo'], string> = {
  CONSOLIDADO: 'Consolidado oficial',
  VIVENSIS: 'Vivensis',
};

/** Nome legível do campo ("starlink.vendasVsm" → "Vendas VSM"); desconhecido fica como veio. */
const CAMPOS: Record<string, string> = {
  'conta.razaoSocial': 'Razão social',
  'conta.cnpj': 'CNPJ',
  'conta.nomeFantasia': 'Nome fantasia',
  'conta.inscricaoEstadual': 'Inscrição estadual',
  'conta.telefone': 'Telefone',
  'conta.email': 'E-mail',
  'conta.cep': 'CEP',
  'conta.logradouro': 'Endereço',
  'conta.numero': 'Número',
  'conta.complemento': 'Complemento',
  'conta.cidade': 'Cidade (empresa)',
  'conta.uf': 'UF (empresa)',
  'contato.cidade': 'Cidade',
  'contato.uf': 'UF',
  'starlink.idVsm': 'ID VSM',
  'starlink.inscricaoEstadual': 'Inscrição estadual (ficha)',
  'starlink.respNome': 'Responsável: nome',
  'starlink.respCargo': 'Responsável: cargo',
  'starlink.respTelefone': 'Responsável: telefone',
  'starlink.respWhatsapp': 'Responsável: WhatsApp',
  'starlink.respEmail': 'Responsável: e-mail',
  'starlink.produtos': 'Produtos',
  'starlink.lojaFisica': 'Loja física',
  'starlink.qtdFiliais': 'Filiais',
  'starlink.trabalhaTelecom': 'Trabalha com telecom',
  'starlink.equipeTecnica': 'Equipe técnica',
  'starlink.expAntenas': 'Experiência com antenas',
  'starlink.dataCadastro': 'Cadastro feito em',
  'starlink.situacaoCadastro': 'Situação do cadastro',
  'starlink.situacaoCadastroObs': 'Situação do cadastro (texto)',
  'starlink.statusVsm': 'Status VSM',
  'starlink.vivensisStatus': 'Status Vivensis',
  'starlink.vsm': 'Cadastrado no VSM',
  'starlink.pendenciaVsm': 'Pendência VSM',
  'starlink.cnpjApto': 'CNPJ apto',
  'starlink.treinamento': 'Treinamento',
  'starlink.parceiro': 'Parceiro',
  'starlink.contrato': 'Contrato',
  'starlink.origemLead': 'Origem',
  'starlink.origemContato': 'Origem (texto)',
  'starlink.vendasVsm': 'Vendas VSM',
  'starlink.instalacoesVsm': 'Instalações VSM',
  'starlink.jaVendeu': 'Já fez venda',
};

export const nomeDoCampo = (campo: string) => CAMPOS[campo] ?? campo;

/** Valor de exemplo para a tabela: data ISO vira dd/mm/aaaa, booleano vira Sim/Não, vazio vira "—". */
export function valorDoExemplo(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Sim' : 'Não';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T00:00:00(\.000)?Z$/.test(v)) {
    const [a, m, d] = v.slice(0, 10).split('-');
    return `${d}/${m}/${a}`;
  }
  return String(v);
}

/** Resumo de um envio numa linha ("324 linhas · 3 novas · 12 atualizadas · 2 pendências"). */
export function resumoDoEnvio(e: ExecucaoPlanilha): string {
  if (e.erro) return `Erro: ${e.erro}`;
  if (!e.terminadaEm) return 'Em andamento';
  const partes = [`${e.linhas} linha${e.linhas === 1 ? '' : 's'}`];
  if (e.criados) partes.push(`${e.criados} nova${e.criados === 1 ? '' : 's'}`);
  partes.push(`${e.atualizados} atualizada${e.atualizados === 1 ? '' : 's'}`);
  if (e.naoEncontrados) partes.push(`${e.naoEncontrados} sem ficha`);
  if (e.pendencias.length) partes.push(`${e.pendencias.length} pendência${e.pendencias.length === 1 ? '' : 's'}`);
  return partes.join(' · ');
}

/** Campos alterados do envio, do mais frequente ao menos. */
export function camposDoEnvio(e: ExecucaoPlanilha): Array<{ campo: string; nome: string; vezes: number }> {
  return Object.entries(e.campos)
    .map(([campo, vezes]) => ({ campo, nome: nomeDoCampo(campo), vezes }))
    .sort((a, b) => b.vezes - a.vezes || a.nome.localeCompare(b.nome));
}

/** Horas sem envio que já merecem aviso (o agente roda de 30 em 30 min, seg a sáb, 07:30–19:30). */
const HORAS_DE_SILENCIO = 30;

/**
 * Aviso do topo: agente não configurado, último envio com erro ou nenhum envio há
 * mais de 30 horas (o agente só envia quando o arquivo muda, então silêncio em
 * fim de semana é normal; o aviso só diz para conferir o computador).
 */
export function avisoDasPlanilhas(estado: EstadoPlanilhas, agora: Date): string | null {
  if (!estado.configurado || !estado.agenteConfigurado) return 'O agente da pasta de rede ainda não está configurado na plataforma.';
  const ultima = estado.execucoes[0];
  if (!ultima) return 'Nenhuma planilha recebida ainda: confira se o agente está instalado no computador da rede.';
  if (ultima.erro) return `O último envio falhou: ${ultima.erro}`;
  const horas = (agora.getTime() - new Date(ultima.iniciadaEm).getTime()) / 3_600_000;
  if (horas > HORAS_DE_SILENCIO) return `Nenhuma planilha nova há ${Math.floor(horas)} horas: confira se o computador do agente está ligado e com a pasta de rede acessível.`;
  return null;
}
