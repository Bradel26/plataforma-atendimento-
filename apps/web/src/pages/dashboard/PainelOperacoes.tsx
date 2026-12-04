import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { ESTADO, SERIES } from '../../lib/viz';
import type { PainelOperacao } from '../../lib/types';
import { partesDoPainel, rotuloDaOperacao, rotuloDoMes } from '../esteira/indicadoresOperacao';
import { BarraEmpilhada, Barras, ColunasAgrupadas, TituloSecao } from './blocos';
import { PainelStarlink } from './PainelStarlink';

const ESTADOS_RESUMIDOS = 8;

/**
 * Visao geral dos parceiros, uma metade por operacao (SUGESTOES.docx,
 * Dashboard). Cada metade responde "quantos parceiros temos e em que
 * situacao" — o tempo e os gargalos ficam na Area da Gestao, para as duas
 * telas nao repetirem numero.
 *
 * Organizacao sem esteira nao ve nada aqui: a secao some em vez de mostrar
 * zeros que nao significam nada para ela.
 */
export function PainelOperacoes({ desde }: { desde: string }) {
  const [operacoes, setOperacoes] = useState<PainelOperacao[] | null>(null);
  const [todosEstados, setTodosEstados] = useState<Record<string, boolean>>({});

  useEffect(() => {
    void api
      .get<{ operacoes: PainelOperacao[] }>(`/credenciamentos/painel?desde=${encodeURIComponent(desde)}`)
      .then((r) => setOperacoes(r.operacoes))
      .catch(() => setOperacoes([]));
  }, [desde]);

  if (!operacoes || operacoes.length === 0) return null;

  return (
    <>
      <section aria-labelledby="sec-parceiros" className="flex flex-col gap-3">
        <TituloSecao id="sec-parceiros">Parceiros por operação</TituloSecao>
        <div className={`grid gap-4 ${operacoes.length > 1 ? 'lg:grid-cols-2' : ''}`}>
          {operacoes.map((o) => {
            const nome = rotuloDaOperacao(o.operacao, o.funil.nome);
            const p = partesDoPainel(o);
            return (
              <article key={o.funil.id} className="flex min-w-0 flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-semibold text-slate-800">{nome}</h3>
                    <p className="mt-0.5 text-[12.5px] text-slate-500">{o.novosNoPeriodo} novo(s) no período</p>
                  </div>
                  <div className="text-right">
                    <span className="text-[28px] font-bold leading-none tracking-[-0.02em] text-slate-900">{o.total}</span>
                    <p className="mt-0.5 text-xs text-slate-500">parceiros</p>
                  </div>
                </div>

                <BarraEmpilhada
                  rotuloAcessivel={`${nome}: ${p.ativos} ativos, ${p.pendentes} com cadastro pendente, ${p.emAndamento} em andamento e ${p.saidas} fora da esteira`}
                  partes={[
                    { rotulo: 'Ativos', valor: p.ativos, cor: ESTADO.bom },
                    { rotulo: 'Cadastro pendente', valor: p.pendentes, cor: ESTADO.atencao },
                    { rotulo: 'Em andamento', valor: p.emAndamento, cor: ESTADO.info },
                    { rotulo: 'Saíram da esteira', valor: p.saidas, cor: ESTADO.neutro },
                  ]}
                />

                <div className="grid gap-5 border-t border-slate-100 pt-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-2.5">
                    <p className="text-xs font-semibold text-slate-500">Na esteira, por etapa</p>
                    <Barras
                      larguraRotulo={104}
                      itens={o.porEstagio.map((e) => ({ rotulo: e.nome, valor: e.total }))}
                      vazio="Nenhum parceiro na esteira"
                    />
                  </div>
                  <div className="flex flex-col gap-2.5">
                    <p className="text-xs font-semibold text-slate-500">Por estado</p>
                    <Barras
                      larguraRotulo={40}
                      itens={(todosEstados[o.funil.id] ? o.porUf : o.porUf.slice(0, ESTADOS_RESUMIDOS)).map((u) => ({
                        rotulo: u.rotulo,
                        valor: u.total,
                      }))}
                      vazio="Nenhum parceiro com UF"
                    />
                    {o.porUf.length > ESTADOS_RESUMIDOS && (
                      <button
                        type="button"
                        className="self-start text-xs font-semibold text-slate-600 underline underline-offset-2 hover:text-slate-900"
                        aria-expanded={!!todosEstados[o.funil.id]}
                        onClick={() => setTodosEstados((t) => ({ ...t, [o.funil.id]: !t[o.funil.id] }))}
                      >
                        {todosEstados[o.funil.id] ? 'Mostrar só os 8 maiores' : `Mostrar todos os ${o.porUf.length} estados`}
                      </button>
                    )}
                    {o.porRegiao.length > 1 && (
                      <p className="text-xs text-slate-500">{o.porRegiao.map((r) => `${r.rotulo}: ${r.total}`).join(' · ')}</p>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-2.5 border-t border-slate-100 pt-4">
                  <p className="text-xs font-semibold text-slate-500">Evolução mensal</p>
                  <ColunasAgrupadas
                    legenda={`${nome}: novos parceiros e credenciamentos concluídos por mês`}
                    series={[
                      { rotulo: 'Novos parceiros', cor: SERIES[0] },
                      { rotulo: 'Credenciamentos concluídos', cor: SERIES[1] },
                    ]}
                    pontos={o.evolucaoMensal.map((m) => ({ rotulo: rotuloDoMes(m.mes), valores: [m.leads, m.credenciamentos] }))}
                    vazio="Sem entradas nem credenciamentos nos últimos 12 meses."
                  />
                </div>
              </article>
            );
          })}
        </div>
      </section>
      {operacoes.map((o) => (o.starlink ? <PainelStarlink key={`sl-${o.funil.id}`} resumo={o.starlink} /> : null))}
    </>
  );
}
