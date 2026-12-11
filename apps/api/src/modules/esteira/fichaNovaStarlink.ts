import { localDoMunicipio } from '../campo/mapa/mapa';
import { dataDoDia, diaCivil } from './followup';
import type { OrigemLeadStarlink } from '@prisma/client';
import { PENDENCIAS_VSM, STATUS_COMERCIAL, STATUS_VSM_SITE } from './starlink';

/**
 * Como nasce um cartão Starlink criado na plataforma (Novo parceiro, Prospecção),
 * igual à ficha nova do site de prospecção (manual, item 4.3): "Aguardando contato",
 * Status VSM "Não cadastrado ainda", pendência "Não cadastrado Vivensis" (só origem
 * Outros: VSM e Formulário recebem a pendência das planilhas), data do lead = hoje,
 * microrregião do município (padrão IBGE) e, sem origem, "Prospecção comercial (consultor)"
 * (manual 2.2).
 * O espelho não passa por aqui: os cartões dele recebem os valores do site.
 */
export function camposDeFichaNovaStarlink(
  local: { cidade?: string | null | undefined; uf?: string | null | undefined },
  agora: Date,
  codigoRev?: string,
  origem?: OrigemLeadStarlink,
) {
  const origemLead: OrigemLeadStarlink = origem ?? 'PROSPECCAO_CONSULTOR';
  const outros = origemLead !== 'VSM' && origemLead !== 'FORMULARIO';
  return {
    origemLead,
    statusComercial: STATUS_COMERCIAL.AGUARDANDO,
    statusVsm: STATUS_VSM_SITE.NAO_CADASTRADO,
    pendenciaVsm: outros ? PENDENCIAS_VSM.NAO_CADASTRADO_VIVENSIS : null,
    microrregiao: localDoMunicipio(local.uf, local.cidade)?.microrregiao ?? null,
    dataLead: dataDoDia(diaCivil(agora)),
    ...(codigoRev ? { codigoRev } : {}),
  };
}
