import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import type { IndicadorFollowUp } from '../../lib/types';
import { ESTADO } from '../../lib/viz';
import { consolidarFollowUp, operacoesDoFollowUp } from '../esteira/followUpEsteira';
import { Barras, BarraEmpilhada, Indicador, Selo, TituloSecao } from './blocos';

const virgula = (n: number) => n.toFixed(1).replace('.', ',');
const ROTULO: Record<IndicadorFollowUp['operacao'], string> = { TIM: 'TIM', STARLINK: 'Starlink' };

/**
 * Follow-up dos parceiros: quantos estao em cada grupo da Agenda (sem filtros de tela,
 * entao bate com ela), contatos registrados na janela do Dashboard e tempo sem contato,
 * por operacao e por responsavel. Sem operacoes visiveis a secao some, como `PainelOperacoes`.
 */
export function FollowUpPainel({ desde, so, titulo = 'Follow-up dos parceiros' }: { desde: string; so?: IndicadorFollowUp['operacao']; titulo?: string }) {
  const [operacoes, setOperacoes] = useState<IndicadorFollowUp[] | null>(null);
  const [escolha, setEscolha] = useState<'TODAS' | IndicadorFollowUp['operacao']>('TODAS');

  useEffect(() => {
    void api
      .get<{ operacoes: IndicadorFollowUp[] }>(`/credenciamentos/follow-up?desde=${encodeURIComponent(desde)}`)
      .then((r) => setOperacoes(operacoesDoFollowUp(r.operacoes, so)))
      .catch(() => setOperacoes([]));
  }, [desde, so]);

  if (!operacoes || operacoes.length === 0) return null;

  const escolhida = escolha === 'TODAS' ? null : operacoes.find((o) => o.operacao === escolha);
  const op = escolhida ?? consolidarFollowUp(operacoes);
  const emAcomp = op.vencidas + op.paraHoje + op.proximas + op.futuras + op.parados;
  const comAcao = emAcomp - op.parados;
  const cobertura = emAcomp ? Math.round((comAcao / emAcomp) * 100) : 0;
  const contatosTotal = Object.values(op.contatosPorTipo).reduce((s, v) => s + v, 0);
  const opcoes: Array<{ v: typeof escolha; t: string }> =
    operacoes.length > 1
      ? [{ v: 'TODAS', t: 'TIM + Starlink' }, ...operacoes.map((o) => ({ v: o.operacao, t: ROTULO[o.operacao] }))]
      : [];
  const botao = ({ v, t }: { v: typeof escolha; t: string }) => (
    <button
      type="button"
      key={v}
      onClick={() => setEscolha(v)}
      aria-pressed={escolha === v}
      className={`rounded-md px-3 py-1.5 text-[13px] font-semibold transition ${escolha === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
    >
      {t}
    </button>
  );

  return (
    <section aria-labelledby="sec-followup" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TituloSecao id="sec-followup">{titulo}</TituloSecao>
        {opcoes.length > 0 && <div className="inline-flex gap-1 rounded-lg bg-slate-100 p-1">{opcoes.map(botao)}</div>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Indicador rotulo="Vencidas" valor={op.vencidas} selo={op.vencidas > 0 ? <Selo tom="grave">atrasadas</Selo> : undefined} detalhe="ação com data no passado" />
        <Indicador rotulo="Para hoje" valor={op.paraHoje} selo={op.paraHoje > 0 ? <Selo tom="atencao">hoje</Selo> : undefined} detalhe="ação marcada para hoje" />
        <Indicador rotulo="Próximos 7 dias" valor={op.proximas} detalhe="ação agendada em breve" />
        <Indicador rotulo="Futuros (+7 dias)" valor={op.futuras} detalhe="agendados para depois" />
        <Indicador rotulo="Parados" valor={op.parados} selo={op.parados > emAcomp / 3 ? <Selo tom="atencao">muitos</Selo> : undefined} detalhe="sem próxima ação agendada" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <article className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="text-[13px] font-semibold text-slate-700">Cobertura de follow-up</h3>
          <span className="text-[28px] font-bold leading-tight tracking-[-0.02em] text-slate-900">{cobertura}%</span>
          <BarraEmpilhada
            rotuloAcessivel={`${comAcao} parceiros com próxima ação agendada e ${op.parados} sem`}
            partes={[
              { rotulo: 'Com próxima ação', valor: comAcao, cor: ESTADO.bom },
              { rotulo: 'Sem ação (parados)', valor: op.parados, cor: ESTADO.neutro },
            ]}
          />
          <p className="text-xs text-slate-500">
            <b>{op.encerrados + emAcomp}</b> na carteira = <b>{emAcomp}</b> em acompanhamento + <b>{op.encerrados}</b> encerrados
          </p>
        </article>

        <article className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="text-[13px] font-semibold text-slate-700">Contatos registrados no período</h3>
          <span className="text-[28px] font-bold leading-tight tracking-[-0.02em] text-slate-900">{contatosTotal}</span>
          <Barras larguraRotulo={72} itens={Object.entries(op.contatosPorTipo).map(([rotulo, valor]) => ({ rotulo, valor }))} vazio="Nenhum contato no período" />
        </article>

        <article className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="text-[13px] font-semibold text-slate-700">Tempo sem contato</h3>
          <span className="text-[28px] font-bold leading-tight tracking-[-0.02em] text-slate-900">
            {op.diasMedioSemContato === null ? '—' : virgula(op.diasMedioSemContato)} <span className="text-base font-semibold text-slate-500">dias em média</span>
          </span>
          <p className="text-[12.5px] text-slate-500">Entre os parados (sem ação agendada): <b className="text-slate-800">{op.diasMedioSemContatoParados === null ? '—' : `${virgula(op.diasMedioSemContatoParados)} dias`}</b></p>
          <p className="text-[12.5px] text-slate-500">Parceiro nunca contatado entra como mais frio no topo da fila de Parados.</p>
        </article>
      </div>

      <article className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-[13px]">
          <caption className="px-5 pb-1 pt-4 text-left text-[13px] font-semibold text-slate-700">Por responsável (dono do card; contatos por quem registrou)</caption>
          <thead>
            <tr className="text-[11px] uppercase text-slate-500">
              <th className="px-5 py-2 font-semibold">Responsável</th>
              <th className="px-3 py-2 font-semibold">Vencidas</th>
              <th className="px-3 py-2 font-semibold">Hoje</th>
              <th className="px-3 py-2 font-semibold">Atraso médio</th>
              <th className="px-3 py-2 font-semibold">Contatos no período</th>
              <th className="px-3 py-2 font-semibold">Sem ação</th>
            </tr>
          </thead>
          <tbody>
            {op.responsaveis.map((r) => (
              <tr key={r.id ?? 'sem-responsavel'} className="border-t border-slate-100">
                <td className="px-5 py-2.5 font-medium text-slate-800">{r.nome}</td>
                <td className="px-3 py-2.5">{r.vencidas > 0 ? <Selo tom="grave">{r.vencidas}</Selo> : <span className="text-slate-500">0</span>}</td>
                <td className="px-3 py-2.5 tabular-nums">{r.paraHoje}</td>
                <td className="px-3 py-2.5 tabular-nums">{r.atrasoMedio === null ? '—' : `${virgula(r.atrasoMedio)} dias`}</td>
                <td className="px-3 py-2.5 tabular-nums">{r.contatos}</td>
                <td className="px-3 py-2.5 tabular-nums">{r.semAcao}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </article>
    </section>
  );
}
