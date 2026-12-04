import type { ResumoStarlink } from '../../lib/types';
import { SERIES } from '../../lib/viz';
import { Barras, Painel, TituloSecao } from './blocos';

const pct = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

/**
 * Blocos da Starlink que vieram da aba Dashboard do site de prospecção:
 * pendências dos parceiros no VSM, potencial de vendas, origem do lead e
 * captação por formulário em cada estado.
 */
export function PainelStarlink({ resumo }: { resumo: ResumoStarlink }) {
  const { pendencias: p } = resumo;
  return (
    <section aria-labelledby="sec-starlink" className="flex flex-col gap-3">
      <TituloSecao id="sec-starlink">Starlink: pendências e classificação</TituloSecao>
      <div className="grid gap-4 lg:grid-cols-2">
        <Painel
          titulo="Pendências dos parceiros no VSM"
          descricao={`${p.base} parceiro(s) cadastrado(s) no VSM e ainda na esteira. Quem falta treinar e assinar conta nas duas.`}
        >
          <dl className="grid grid-cols-3 gap-3">
            {[
              { rotulo: 'Falta treinar', valor: p.faltaTreinar },
              { rotulo: 'Falta assinar contrato', valor: p.faltaContrato },
              { rotulo: 'Sem pendência', valor: p.semPendencia },
            ].map((i) => (
              <div key={i.rotulo} className="rounded-xl border border-slate-200 px-4 py-3">
                <dt className="text-[12.5px] font-semibold text-slate-600">{i.rotulo}</dt>
                <dd className="mt-1 text-[26px] font-bold leading-tight tabular-nums text-slate-900">{i.valor}</dd>
              </div>
            ))}
          </dl>
        </Painel>

        <Painel
          titulo="Por potencial de vendas/mês"
          descricao={resumo.semPotencial > 0 ? `${resumo.semPotencial} parceiro(s) ainda sem classificação de potencial.` : undefined}
        >
          <Barras
            larguraRotulo={116}
            cor={SERIES[0]}
            itens={resumo.porPotencial.map((f) => ({ rotulo: f.rotulo, valor: f.total }))}
            vazio="Nenhum parceiro classificado por potencial ainda."
          />
        </Painel>

        <Painel
          titulo="Por origem do lead"
          descricao={resumo.semOrigem > 0 ? `${resumo.semOrigem} parceiro(s) sem origem informada.` : undefined}
        >
          <Barras
            larguraRotulo={116}
            cor={SERIES[0]}
            itens={resumo.porOrigem.map((o) => ({ rotulo: o.rotulo, valor: o.total }))}
            vazio="Nenhum parceiro com origem informada ainda."
          />
        </Painel>

        <Painel
          titulo="Captação por formulário, por estado"
          descricao="Parceiros com origem Formulário. O percentual é a participação no total captado por formulário."
        >
          <Barras
            larguraRotulo={56}
            cor={SERIES[0]}
            itens={resumo.formularioPorUf.map((u) => ({ rotulo: u.uf, valor: u.total, detalhe: pct(u.percentual) }))}
            vazio="Nenhum parceiro captado por formulário ainda."
          />
        </Painel>
      </div>
    </section>
  );
}
