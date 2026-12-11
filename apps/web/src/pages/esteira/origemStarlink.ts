import type { OrigemLeadStarlink } from '../../lib/esteiraTypes';

/** As 7 origens do contato do site de prospecção (manual 2.2), na ordem dele. */
export const ORIGENS_DO_SITE: ReadonlyArray<{ valor: OrigemLeadStarlink; rotulo: string }> = [
  { valor: 'INDICACAO', rotulo: 'Indicação' },
  { valor: 'EVENTO', rotulo: 'Evento' },
  { valor: 'PROSPECCAO_CONSULTOR', rotulo: 'Prospecção comercial (consultor)' },
  { valor: 'PROSPECCAO_SISTEMA', rotulo: 'Prospecção automática sistema' },
  { valor: 'FORMULARIO', rotulo: 'Formulário' },
  { valor: 'VSM', rotulo: 'VSM' },
  { valor: 'ROTA_VISITA', rotulo: 'Rota/visita presencial' },
];

/** Valores antigos da plataforma: não são oferecidos, só exibidos no cartão que já os tem. */
export const ORIGENS_ANTIGAS: readonly OrigemLeadStarlink[] = ['PROSPECCAO_ATIVA', 'INBOUND_SITE'];

/** Etiqueta curta da Agenda, como no Follow-up do site (manual 6: "Prosp. consultor", "Rota/visita"...). */
export const ETIQUETA_DA_ORIGEM: Record<OrigemLeadStarlink, string> = {
  INDICACAO: 'Indicação',
  EVENTO: 'Evento',
  PROSPECCAO_CONSULTOR: 'Prosp. consultor',
  PROSPECCAO_SISTEMA: 'Prosp. sistema',
  FORMULARIO: 'Formulário',
  VSM: 'VSM',
  ROTA_VISITA: 'Rota/visita',
  PROSPECCAO_ATIVA: 'Prospecção',
  INBOUND_SITE: 'Inbound (site)',
};
