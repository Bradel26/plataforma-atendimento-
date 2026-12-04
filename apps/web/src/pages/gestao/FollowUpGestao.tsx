import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import type { Operacao } from '../../lib/esteiraTypes';
import type { IndicadorFollowUp, VencidaDaEquipe } from '../../lib/types';
import { Selo } from '../dashboard/blocos';
import { parametroDaOperacao } from '../esteira/estadoEsteira';
import { consolidarFollowUp, dataBr } from '../esteira/followUpEsteira';

const virgula = (n: number) => n.toFixed(1).replace('.', ',');
const ROTULO: Record<Operacao, string> = { TIM: 'TIM', STARLINK: 'Starlink' };
const LIMITE = 15;

/** Agenda da operação já filtrada pelo parceiro: um clique e o gestor está no card. */
const linkDoCard = (v: VencidaDaEquipe) =>
  `/esteira/${parametroDaOperacao(v.operacao)}?visao=agenda&busca=${encodeURIComponent(v.nome)}`;

/**
 * Follow-up na Área da Gestão: o que cobrar. O Dashboard mostra quantos estão em cada
 * grupo; aqui ficam as ações vencidas há mais tempo (com link para o card) e quem
 * acumula vencidas. Mesmo escopo da Agenda (carteira e operações do usuário).
 */
export function FollowUpGestao({ operacao, desde, ate }: { operacao: Operacao | null; desde: string; ate: string }) {
  const [vencidas, setVencidas] = useState<VencidaDaEquipe[] | null>(null);
  const [indicadores, setIndicadores] = useState<IndicadorFollowUp[] | null>(null);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    let vivo = true;
    setErro(false);
    const q = new URLSearchParams({ limite: String(LIMITE) });
    if (operacao) q.set('operacao', operacao);
    const periodo = new URLSearchParams({ desde, ate: `${ate}T23:59:59` });
    Promise.all([
      api.get<{ itens: VencidaDaEquipe[] }>(`/esteiras/follow-up/vencidas?${q.toString()}`),
      api.get<{ operacoes: IndicadorFollowUp[] }>(`/credenciamentos/follow-up?${periodo.toString()}`),
    ])
      .then(([v, i]) => {
        if (!vivo) return;
        setVencidas(v.itens);
        setIndicadores(i.operacoes);
      })
      .catch(() => vivo && setErro(true));
    return () => {
      vivo = false;
    };
  }, [operacao, desde, ate]);

  // Sem nenhuma operação visível (sem acesso à esteira), a seção some.
  if (indicadores && indicadores.length === 0) return null;

  const daOperacao = indicadores?.filter((o) => !operacao || o.operacao === operacao) ?? [];
  const op = daOperacao.length ? consolidarFollowUp(daOperacao) : null;
  const comVencidas = (op?.responsaveis ?? []).filter((r) => r.vencidas > 0 || r.semAcao > 0);

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white" aria-labelledby="gestao-followup-vencidas">
        <div className="px-5 py-4">
          <h3 id="gestao-followup-vencidas" className="text-[15px] font-semibold text-slate-800">
            Follow-up: ações vencidas há mais tempo
          </h3>
          <p className="mt-0.5 text-[12.5px] text-slate-500">
            {op ? `${op.vencidas} vencida(s) agora` : 'Carregando…'} · as {LIMITE} mais atrasadas; clique para abrir o card na Agenda
          </p>
        </div>
        {erro ? (
          <p className="px-5 pb-5 text-sm text-red-700">Não foi possível carregar o follow-up.</p>
        ) : !vencidas ? null : vencidas.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-slate-500">Nenhuma ação vencida. Todos os agendamentos estão em dia.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="border-y border-slate-200 bg-slate-50 text-[11.5px] text-slate-500">
                <tr>
                  {['Parceiro', 'Responsável', 'Próxima ação', 'Era para', 'Atraso'].map((h) => (
                    <th key={h} className="whitespace-nowrap px-4 py-2.5 font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {vencidas.map((v) => (
                  <tr key={v.id}>
                    <td className="px-4 py-2.5">
                      <Link to={linkDoCard(v)} className="font-bold text-blue-700 hover:underline">
                        {v.nome}
                      </Link>
                      <span className="block text-xs text-slate-500">{ROTULO[v.operacao]} · {v.etapa}</span>
                    </td>
                    <td className="px-4 py-2.5">{v.responsavel?.nome ?? 'Sem responsável'}</td>
                    <td className="max-w-[260px] truncate px-4 py-2.5" title={v.proximaAcao ?? undefined}>{v.proximaAcao ?? '—'}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">{dataBr(v.proximaAcaoEm)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <Selo tom="grave">{v.diasAtraso ?? 0} dia(s)</Selo>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white" aria-labelledby="gestao-followup-quem">
        <div className="px-5 py-4">
          <h3 id="gestao-followup-quem" className="text-[15px] font-semibold text-slate-800">Follow-up: quem acumula pendências</h3>
          <p className="mt-0.5 text-[12.5px] text-slate-500">Dono do card; contatos registrados no período por quem registrou</p>
        </div>
        {!op ? null : comVencidas.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-slate-500">Ninguém com ação vencida ou parceiro sem ação agendada.</p>
        ) : (
          <table className="w-full text-left text-[13px]">
            <thead className="border-y border-slate-200 bg-slate-50 text-[11.5px] text-slate-500">
              <tr>
                {['Responsável', 'Vencidas', 'Atraso médio', 'Sem ação', 'Contatos'].map((h) => (
                  <th key={h} className="whitespace-nowrap px-4 py-2.5 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {comVencidas.map((r) => (
                <tr key={r.id ?? 'sem-responsavel'}>
                  <td className="px-4 py-2.5 font-medium text-slate-800">{r.nome}</td>
                  <td className="px-4 py-2.5">{r.vencidas > 0 ? <Selo tom="grave">{r.vencidas}</Selo> : <span className="text-slate-500">0</span>}</td>
                  <td className="px-4 py-2.5 tabular-nums">{r.atrasoMedio === null ? '—' : `${virgula(r.atrasoMedio)} dias`}</td>
                  <td className="px-4 py-2.5 tabular-nums">{r.semAcao}</td>
                  <td className="px-4 py-2.5 tabular-nums">{r.contatos}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
