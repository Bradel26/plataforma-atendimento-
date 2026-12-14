import { useCallback, useEffect, useState } from 'react';
import { SemDadosAinda } from '../../components/ui/EstadoDeCarga';
import { CartaoDeAcao, Pilula, SecaoDeCartoes, type UrgenciaCartao } from '../../components/ui/CartaoDeAcao';
import { useAuth } from '../../features/auth/AuthProvider';
import { AtribuirEmLote } from './AtribuirEmLote';
import { RetomadaEmLote } from './RetomadaEmLote';
import { ApiError, api } from '../../lib/api';
import { telefoneLegivel } from '../../lib/telefone';
import { LABEL_TIPO_ATIVIDADE, type ChaveEtapa, type OperacaoDoItem, type TipoAtividade } from '../../lib/types';
import { rotuloDaOperacao } from '../esteira/indicadoresOperacao';

type Ref = { id: string; nome: string };

type ItemParceiro = {
  id: string;
  parceiro: string;
  contato: Ref & { telefone: string | null };
  responsavel: Ref | null;
  /** `id`/`nome` do funil + `codigo` (TIM/STARLINK), que dá o rótulo. */
  operacao: OperacaoDoItem;
  chave: ChaveEtapa | null;
  /** Nome atual da etapa, como a API devolve. */
  etapa: string;
  diasNaEtapa: number;
  ultimaInteracaoEm: string | null;
  motivo?: string | null;
};

type Retorno = {
  id: string;
  titulo: string;
  tipo: TipoAtividade;
  prazo: string;
  atrasado: boolean;
  contato: (Ref & { telefone: string | null }) | null;
  responsavel: Ref | null;
};

type Resposta = {
  diasSemInteracao: number;
  aguardandoRetorno: Retorno[];
  aguardandoDocumentacao: ItemParceiro[];
  precisamDeContato: ItemParceiro[];
  resumoPrecisamDeContato?: { total: number; semResponsavel: number; semConversa: number; somenteSemResponsavel: number; somenteSemConversa: number; semResponsavelENemConversa: number };
  semInteracao: ItemParceiro[];
  reativacao: ItemParceiro[];
};

const data = (iso: string | null) =>
  iso === null ? 'nunca' : new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

const telefoneBonito = (t: string | null | undefined) => {
  const digitos = (t ?? '').replace(/\D/g, '');
  return digitos ? telefoneLegivel(digitos.length <= 11 ? `55${digitos}` : digitos) : null;
};

const TOM_DA_URGENCIA = { alta: 'vermelho', media: 'ambar', ok: 'verde', neutra: 'cinza' } as const;

function CartaoParceiro({ p, urgencia, acao }: { p: ItemParceiro; urgencia: UrgenciaCartao; acao?: string }) {
  const telefone = telefoneBonito(p.contato.telefone);
  return (
    <CartaoDeAcao
      para={`/contatos/${p.contato.id}`}
      urgencia={urgencia}
      titulo={p.parceiro}
      pilulas={
        <>
          <Pilula tom="roxo">{rotuloDaOperacao(p.operacao.codigo, p.operacao.nome)}</Pilula>
          <Pilula tom="azul">{p.etapa}</Pilula>
        </>
      }
      detalhe={p.responsavel?.nome ?? 'Sem responsável'}
      acao={p.motivo && !(p.responsavel === null && p.motivo === 'sem responsável') ? p.motivo : acao}
      direita={
        <>
          <Pilula tom={TOM_DA_URGENCIA[urgencia]}>{p.diasNaEtapa}d na etapa</Pilula>
          {telefone && <span className="text-[13px] font-medium tabular-nums text-slate-900">{telefone}</span>}
          <span className="text-[11.5px] text-slate-500">Última interação: {data(p.ultimaInteracaoEm)}</span>
        </>
      }
    />
  );
}

function CartaoRetorno({ r }: { r: Retorno }) {
  const telefone = telefoneBonito(r.contato?.telefone);
  return (
    <CartaoDeAcao
      para={r.contato ? `/contatos/${r.contato.id}` : undefined}
      urgencia={r.atrasado ? 'alta' : 'ok'}
      titulo={r.contato?.nome ?? 'Sem contato'}
      pilulas={<Pilula tom="azul">{LABEL_TIPO_ATIVIDADE[r.tipo] ?? r.tipo}</Pilula>}
      detalhe={r.responsavel?.nome ?? 'Sem responsável'}
      acao={r.titulo}
      direita={
        <>
          <Pilula tom={r.atrasado ? 'vermelho' : 'verde'}>
            {r.atrasado ? `atrasado desde ${data(r.prazo)}` : `para ${data(r.prazo)}`}
          </Pilula>
          {telefone && <span className="text-[13px] font-medium tabular-nums text-slate-900">{telefone}</span>}
        </>
      }
    />
  );
}

/**
 * Acompanhamentos (no lugar de "Oportunidades", que para a operacao de
 * credenciamento soava como venda): os parceiros que precisam de alguma acao
 * ou retorno, separados pelo motivo e do mais urgente para o menos.
 */
export function AcompanhamentosTab() {
  const { temPerfil } = useAuth();
  const [dados, setDados] = useState<Resposta | null>(null);
  const [dias, setDias] = useState(7);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      const r = await api.get<{ acompanhamentos: Resposta }>(`/credenciamentos/acompanhamentos?dias=${dias}`);
      setDados(r.acompanhamentos);
      setErro(null);
    } catch (e) {
      setErro(e instanceof ApiError ? e.message : 'Falha ao carregar os acompanhamentos');
    }
  }, [dias]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (!dados) return <SemDadosAinda erro={erro} aoTentar={() => void carregar()} rotulo="Carregando acompanhamentos" />;

  const atrasados = dados.aguardandoRetorno.filter((r) => r.atrasado);
  const noPrazo = dados.aguardandoRetorno.filter((r) => !r.atrasado);
  const nada =
    dados.aguardandoRetorno.length +
      dados.aguardandoDocumentacao.length +
      dados.precisamDeContato.length +
      dados.semInteracao.length +
      dados.reativacao.length ===
    0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-slate-600">Quem precisa de uma ação sua agora, do mais urgente para o menos.</p>
        <label
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700"
          title="Parceiros sem nenhuma conversa há mais dias que este número entram em 'Sem interação'"
        >
          Sem interação há
          <input
            type="number"
            min={1}
            max={180}
            value={dias}
            onChange={(e) => setDias(Math.max(1, Number(e.target.value) || 1))}
            className="w-12 bg-transparent text-right tabular-nums outline-none"
            aria-label="Dias sem interação"
          />
          dias
        </label>
      </div>

      {nada && <p className="text-sm text-slate-500">Nada pendente por aqui. Tudo em dia.</p>}

      <SecaoDeCartoes titulo="Retornos atrasados" dica="você marcou um retorno e a data já passou" total={atrasados.length} tom="vermelho">
        {atrasados.map((r) => (
          <CartaoRetorno key={r.id} r={r} />
        ))}
      </SecaoDeCartoes>
      {dados.resumoPrecisamDeContato && dados.precisamDeContato.length > 0 && (
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600">
          <strong className="font-semibold text-slate-800">Precisam de contato: {dados.resumoPrecisamDeContato.total}</strong> —{' '}
          {dados.resumoPrecisamDeContato.somenteSemResponsavel} só sem responsável, {dados.resumoPrecisamDeContato.somenteSemConversa} só
          sem conversa e {dados.resumoPrecisamDeContato.semResponsavelENemConversa} sem os dois. Só conversa com o cliente conta como
          interação; tarefas e notas do CRM não contam.
        </p>
      )}
      <SecaoDeCartoes
        titulo="Precisam de contato"
        dica="na esteira sem responsável ou sem nenhuma conversa"
        total={dados.precisamDeContato.length}
        tom="vermelho"
      >
        {dados.precisamDeContato.map((p) => (
          <CartaoParceiro key={p.id} p={p} urgencia="alta" acao="Definir um responsável e iniciar a conversa" />
        ))}
      </SecaoDeCartoes>
      {temPerfil('ADMIN', 'SUPERVISOR') && dados.precisamDeContato.length > 0 && (
        <AtribuirEmLote itens={dados.precisamDeContato} aoConcluir={() => void carregar()} />
      )}
      <SecaoDeCartoes
        titulo="Aguardando documentação"
        dica="parados na etapa de pendência, esperando enviar documentos"
        total={dados.aguardandoDocumentacao.length}
        tom="ambar"
      >
        {dados.aguardandoDocumentacao.map((p) => (
          <CartaoParceiro key={p.id} p={p} urgencia="media" />
        ))}
      </SecaoDeCartoes>
      <SecaoDeCartoes
        titulo={`Sem interação há ${dados.diasSemInteracao}+ dias`}
        dica="pararam de responder e continuam na esteira"
        total={dados.semInteracao.length}
        tom="ambar"
      >
        {dados.semInteracao.map((p) => (
          <CartaoParceiro key={p.id} p={p} urgencia="media" />
        ))}
      </SecaoDeCartoes>
      {temPerfil('ADMIN', 'SUPERVISOR') && dados.semInteracao.length > 0 && (
        <RetomadaEmLote itens={dados.semInteracao} aoConcluir={() => void carregar()} />
      )}
      <SecaoDeCartoes titulo="Retornos agendados" dica="marcados e ainda dentro do prazo" total={noPrazo.length} tom="verde">
        {noPrazo.map((r) => (
          <CartaoRetorno key={r.id} r={r} />
        ))}
      </SecaoDeCartoes>
      <SecaoDeCartoes
        titulo="Precisam de reativação"
        dica="TIM descredenciados e Starlink em Nurture que ainda podem voltar"
        total={dados.reativacao.length}
        tom="cinza"
      >
        {dados.reativacao.map((p) => (
          <CartaoParceiro key={p.id} p={p} urgencia="neutra" />
        ))}
      </SecaoDeCartoes>
    </div>
  );
}
