import { localDoMunicipio } from '../campo/mapa/mapa';
import { dataDoDia, diaCivil } from './followup';
import { PENDENCIAS_VSM, STATUS_COMERCIAL, STATUS_VSM_SITE } from './starlink';

/**
 * Como nasce um cartão Starlink criado na plataforma (Novo parceiro, Prospecção),
 * igual à ficha nova do site de prospecção (manual, item 4.3): "Aguardando contato",
 * Status VSM "Não cadastrado ainda", pendência "Não cadastrado Vivensis" (origem
 * Outros), data do lead = hoje e microrregião do município (padrão IBGE).
 * O espelho não passa por aqui: os cartões dele recebem os valores do site.
 */
export function camposDeFichaNovaStarlink(local: { cidade?: string | null | undefined; uf?: string | null | undefined }, agora: Date, codigoRev?: string) {
  return {
    statusComercial: STATUS_COMERCIAL.AGUARDANDO,
    statusVsm: STATUS_VSM_SITE.NAO_CADASTRADO,
    pendenciaVsm: PENDENCIAS_VSM.NAO_CADASTRADO_VIVENSIS,
    microrregiao: localDoMunicipio(local.uf, local.cidade)?.microrregiao ?? null,
    dataLead: dataDoDia(diaCivil(agora)),
    ...(codigoRev ? { codigoRev } : {}),
  };
}
