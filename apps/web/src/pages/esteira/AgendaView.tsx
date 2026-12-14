import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Alerta, Button, EmptyState } from '../../components/ui';
import { SkeletonBloco } from '../../components/ui/Skeleton';
import { ApiError, api } from '../../lib/api';
import type { ItemFollowUp, OrigemLeadStarlink, RespostaFollowUp, SituacaoCadastroStarlink, VinculoLinha, VinculoResumo } from '../../lib/esteiraTypes';
import { ETIQUETA_DA_ORIGEM } from './origemStarlink';
import { TOM_SITUACAO_CADASTRO } from './gavetaVinculo';
import { telefoneLegivel } from '../../lib/telefone';
import { DetalheVinculo } from './DetalheVinculo';
import { parametroDaOperacao, queryDosFiltros, type PropsDaVisao } from './estadoEsteira';
import {
  GRUPOS_FOLLOWUP,
  dataBr,
  estadoDaAgenda,
  pendenciaStarlink,
  prioridadeStarlink,
  rotuloPrazo,
  vendasStarlink,
  type GrupoFollowUp,
  type TomFollowUp,
} from './followUpEsteira';

const resumoDaLinha = (l: VinculoLinha): VinculoResumo => ({ ...l, destinos: {} });

type Tom = TomFollowUp | 'verde' | 'roxo';
// So tons que o tema escuro remapeia em index.css.
const TOM: Record<Tom, string> = {
  vermelho: 'bg-red-50 text-red-700',
  verde: 'bg-emerald-50 text-emerald-700',
  cinza: 'bg-slate-100 text-slate-600',
  roxo: 'bg-violet-50 text-violet-700',
  azul: 'bg-blue-50 text-blue-700',
  ambar: 'bg-amber-50 text-amber-700',
};

function Pilula({ tom, children, titulo }: { tom: Tom; children: React.ReactNode; titulo?: string }) {
  return (
    <span title={titulo} className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${TOM[tom]}`}>
      {children}
    </span>
  );
}

/** Rotulo de um valor de coluna enum (vem da estrutura da API; sem rotulo, nulo). */
type RotuloDe = (coluna: string, valor: unknown) => string | null;

/** Etiquetas de situacao do parceiro, em linguagem do dia a dia (so o que vem preenchido). */
function etiquetasDe(l: VinculoLinha, rotuloDe: RotuloDe): Array<{ tom: Tom; texto: string }> {
  const v = l.valores;
  const lista: Array<{ tom: Tom; texto: string }> = [{ tom: 'azul', texto: l.etapa.nome }];
  // A origem do contato (etiqueta curta, como no Follow-up do site) diz mais que a captação; esta só sem aquela.
  const origem = typeof v.origemLead === 'string' ? (ETIQUETA_DA_ORIGEM[v.origemLead as OrigemLeadStarlink] ?? rotuloDe('origemLead', v.origemLead)) : null;
  if (origem) lista.push({ tom: 'roxo', texto: origem });
  else if (v.tipoCaptacao === 'LEAD_INBOUND') lista.push({ tom: 'roxo', texto: 'Formulário' });
  else if (v.tipoCaptacao === 'PROSPECCAO_ATIVA') lista.push({ tom: 'verde', texto: 'Prospecção ativa' });
  const potencial = rotuloDe('faixaPotencial', v.faixaPotencial);
  if (potencial) lista.push({ tom: 'ambar', texto: `Potencial ${potencial}` });
  if (v.vsm === true) lista.push({ tom: 'azul', texto: 'VSM' });
  if (v.prontoVenda === true) lista.push({ tom: 'verde', texto: 'Pronto para vender' });
  const situacaoCadastro = typeof v.situacaoCadastro === 'string' ? v.situacaoCadastro : null;
  if (situacaoCadastro) {
    const rotulo = rotuloDe('situacaoCadastro', situacaoCadastro) ?? situacaoCadastro;
    const tomSituacao: Tom = TOM_SITUACAO_CADASTRO[situacaoCadastro as SituacaoCadastroStarlink] ?? 'roxo';
    lista.push({ tom: tomSituacao, texto: rotulo });
  }
  const pendenciaDoSite = typeof v.pendenciaVsm === 'string' ? v.pendenciaVsm.trim() : '';
  if (pendenciaDoSite) lista.push({ tom: /sem pend[eê]ncia|conclu[ií]d|aprovad/i.test(pendenciaDoSite) ? 'verde' : 'ambar', texto: pendenciaDoSite });
  const pendencia = l.operacao === 'STARLINK' ? pendenciaStarlink(v) : null;
  if (pendencia) lista.push(pendencia);
  if (l.operacao === 'STARLINK') lista.push(...vendasStarlink(v));
  const dep = { TIM: 'Aguarda a TIM', PARCEIRO: 'Aguarda o parceiro', BRADEL: 'Aguarda a Bradel' }[String(v.dep)];
  if (dep) lista.push({ tom: 'cinza', texto: dep });
  if (v.vendaLiberada === true) lista.push({ tom: 'verde', texto: 'Venda liberada' });
  if (v.treinamento === 'PENDENTE') lista.push({ tom: 'ambar', texto: 'Treinamento pendente' });
  // "Formulário" pode vir da captação e da origem: uma etiqueta so.
  return lista.filter((e, i) => lista.findIndex((x) => x.texto === e.texto) === i);
}

function CartaoAgenda({
  l,
  grupo,
  aoAbrir,
  rotuloDe,
}: {
  l: ItemFollowUp;
  grupo: GrupoFollowUp;
  aoAbrir: (l: ItemFollowUp) => void;
  rotuloDe: RotuloDe;
}) {
  const local = [l.parceiro.cidade, l.parceiro.uf].filter(Boolean).join(' · ');
  const digitos = (l.parceiro.telefone ?? '').replace(/\D/g, '');
  const telefone = digitos ? telefoneLegivel(digitos.length <= 11 ? `55${digitos}` : digitos) : null;
  const prazo = rotuloPrazo(l);
  // Starlink, como na linha do site de prospecção: status comercial na linha e prioridade ao lado do prazo.
  const statusComercial = l.operacao === 'STARLINK' && typeof l.valores.statusComercial === 'string' ? l.valores.statusComercial : null;
  const prioridade = l.operacao === 'STARLINK' ? prioridadeStarlink(l.valores) : null;
  return (
    <li>
      <button
        type="button"
        onClick={() => aoAbrir(l)}
        aria-label={`Abrir ${l.parceiro.nome}`}
        className={`anel-de-foco flex w-full items-start justify-between gap-4 rounded-xl border border-slate-200 border-l-4 ${grupo.borda} bg-white px-4 py-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.05)] transition hover:-translate-y-px hover:shadow-md`}
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[14.5px] font-bold text-slate-900">{l.parceiro.nome}</span>
            {etiquetasDe(l, rotuloDe).map((e) => (
              <Pilula key={e.texto} tom={e.tom}>{e.texto}</Pilula>
            ))}
          </span>
          <span className="mt-1 block truncate text-xs text-slate-500">
            {[local, statusComercial, l.responsavel?.nome ?? 'Sem responsável'].filter(Boolean).join(' · ')}
          </span>
          {l.proximaAcao && (
            <span className="mt-1.5 block truncate text-[13px] text-slate-800">
              <span className="mr-1.5 text-[9px] text-slate-500" aria-hidden="true">▸</span>
              {l.proximaAcao}
            </span>
          )}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1.5">
          <Pilula tom={prazo.tom}>{prazo.texto}</Pilula>
          {prioridade && <Pilula tom={prioridade.tom}>{prioridade.texto}</Pilula>}
          {l.parado && (
            <Pilula tom="vermelho" titulo="Ficou mais tempo nesta etapa do que o combinado">
              {l.diasNaEtapa}d parado na etapa
            </Pilula>
          )}
          {telefone && <span className="text-[13px] font-medium tabular-nums text-slate-900">{telefone}</span>}
          <span className="text-[11.5px] text-slate-500" title="Data do último contato registrado">
            {l.ultimoContatoEm ? `Último contato: ${dataBr(l.ultimoContatoEm)}` : 'Sem contato registrado'} · {l.diasNaEtapa}d na etapa
          </span>
        </span>
      </button>
    </li>
  );
}

function Grupo({
  grupo,
  itens,
  aoAbrir,
  rotuloDe,
}: {
  grupo: GrupoFollowUp;
  itens: ItemFollowUp[];
  aoAbrir: (l: ItemFollowUp) => void;
  rotuloDe: RotuloDe;
}) {
  const idTitulo = useId();
  if (!itens.length) return null;
  return (
    <section aria-labelledby={idTitulo} className="flex flex-col gap-2.5">
      <h2 id={idTitulo} className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">
        {grupo.titulo}
        <Pilula tom={grupo.tom}>{itens.length}</Pilula>
        <span className="text-xs font-normal text-slate-500">{grupo.dica}</span>
      </h2>
      <ul className="flex flex-col gap-2.5">
        {itens.map((l) => (
          <CartaoAgenda key={l.id} l={l} grupo={grupo} aoAbrir={aoAbrir} rotuloDe={rotuloDe} />
        ))}
      </ul>
    </section>
  );
}

/**
 * Agenda = follow-up da esteira: cada parceiro cai em exatamente um grupo pela data da
 * proxima acao (Vencidas, Para hoje, Proximos 7 dias, Agendamentos futuros ou Parados,
 * sem acao agendada). Encerrados (saidas) ficam fora e so entram na linha de conciliacao.
 * Os grupos vem prontos do servidor; clicar num cartao abre a gaveta.
 */
export function AgendaView({ operacao, estrutura, filtros }: PropsDaVisao) {
  const base = `/esteiras/${parametroDaOperacao(operacao)}`;
  const query = useMemo(() => queryDosFiltros(filtros).toString(), [filtros]);
  const [dados, setDados] = useState<RespostaFollowUp | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [aberto, setAberto] = useState<VinculoResumo | null>(null);

  useEffect(() => {
    let ativo = true;
    setErro(null);
    setCarregando(true);
    api
      .get<RespostaFollowUp>(`${base}/follow-up${query ? `?${query}` : ''}`)
      .then((r) => ativo && setDados(r))
      .catch((e) => ativo && setErro(e instanceof ApiError ? e.message : 'Falha ao carregar a agenda'))
      .finally(() => ativo && setCarregando(false));
    return () => {
      ativo = false;
    };
  }, [base, query, tentativa]);

  const recarregar = useCallback(() => setTentativa((t) => t + 1), []);
  const fechar = useCallback(() => setAberto(null), []);
  const abrir = useCallback((l: ItemFollowUp) => setAberto(resumoDaLinha(l)), []);

  const rotuloDe = useCallback<RotuloDe>(
    (coluna, valor) =>
      typeof valor === 'string' ? (estrutura.colunas.find((c) => c.chave === coluna)?.opcoes?.find((o) => o.valor === valor)?.rotulo ?? null) : null,
    [estrutura.colunas],
  );
  const estado = dados
    ? estadoDaAgenda(
        dados,
        GRUPOS_FOLLOWUP.reduce((s, g) => s + dados[g.chave].length, 0),
        query !== '',
      )
    : null;

  return (
    <div className="flex flex-col gap-5">
      {erro && (
        <Alerta>
          <span className="flex flex-wrap items-center justify-between gap-2">
            {erro}
            <Button variante="neutro" tamanho="sm" onClick={recarregar}>Tentar de novo</Button>
          </span>
        </Alerta>
      )}
      {!dados && carregando ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <SkeletonBloco className="h-20" />
          <SkeletonBloco className="h-20" />
          <SkeletonBloco className="h-20" />
        </div>
      ) : dados && estado?.tipo === 'vazia' ? (
        <EmptyState titulo="Nenhum parceiro por aqui" descricao="Cadastre um novo parceiro para acompanhá-lo nesta agenda." />
      ) : dados && estado ? (
        <>
          <p className="text-[13px] text-slate-600">
            <b>{dados.baseTotal}</b> na carteira · <b>{dados.total}</b> em acompanhamento · <b>{dados.encerrados}</b> encerrados{' '}
            <span className="opacity-70">(desistência, descredenciado, nurture, descartado)</span>
            {estado.tipo === 'grupos' && estado.mostrando !== null && (
              <>
                {' '}
                · <b>mostrando {estado.mostrando}</b> com os filtros
              </>
            )}
          </p>
          {dados.total > 0 && dados.contagem.vencidas === 0 && dados.contagem.paraHoje === 0 && dados.contagem.proximas === 0 && dados.contagem.parados === 0 && (
            <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">Tudo em dia 🎉</p>
          )}
          {estado.tipo === 'todosEncerrados' ? (
            <EmptyState
              titulo="Todos os parceiros desta carteira estão encerrados"
              descricao="Encerrados (desistência, descredenciado, nurture, descartado) saem da agenda. Para vê-los, use a Lista com o filtro de situação."
            />
          ) : estado.tipo === 'semResultadoNosFiltros' ? (
            <EmptyState titulo="Nenhum parceiro com os filtros aplicados" descricao="Ajuste ou limpe os filtros para ver a agenda." />
          ) : (
            GRUPOS_FOLLOWUP.map((g) => <Grupo key={g.chave} grupo={g} itens={dados[g.chave]} aoAbrir={abrir} rotuloDe={rotuloDe} />)
          )}
        </>
      ) : null}
      <DetalheVinculo vinculo={aberto} operacao={operacao} estrutura={estrutura} aoFechar={fechar} aoMudar={recarregar} />
    </div>
  );
}
