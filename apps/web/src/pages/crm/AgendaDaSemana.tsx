import { useCallback, useEffect, useState } from 'react';
import { SemDadosAinda } from '../../components/ui/EstadoDeCarga';
import { Link } from 'react-router-dom';
import { Alerta, Button, Card } from '../../components/ui';
import { CartaoDeAcao, Pilula, SecaoDeCartoes, type TomPilula, type UrgenciaCartao } from '../../components/ui/CartaoDeAcao';
import { useAuth } from '../../features/auth/AuthProvider';
import { ApiError, api } from '../../lib/api';
import { LABEL_TIPO_ATIVIDADE, type TipoAtividade } from '../../lib/types';
import { AgendarRetorno } from './AgendarRetorno';

/**
 * Agenda da semana (item E.5) — a agenda embutida no dashboard da demonstracao.
 *
 * Tres coisas nesta tela sao decisao, e nao acabamento:
 *
 * 1. **A faixa de atrasadas vem primeiro.** Agenda que mostra so segunda a
 *    domingo esconde o que venceu antes — e e o trabalho mais urgente que existe.
 * 2. **Tarefa sem prazo aparece contada a parte.** Ela nao cabe em dia nenhum, e
 *    joga-la em "hoje" faria a tela afirmar um compromisso que ninguem marcou. A
 *    tarefa que a etapa do funil exige (item 3.1) nasce assim.
 * 3. **O fuso e o do navegador.** O offset vai na consulta; sem ele, a tarefa de
 *    sabado as 22h apareceria no domingo, e ninguem entenderia por que ela sumiu.
 */

type ItemAgenda = {
  id: string;
  titulo: string;
  tipo: string;
  prazo: string | null;
  concluidoEm: string | null;
  serieId?: string | null;
  obrigatoria?: boolean;
  responsavel?: { id: string; nome: string } | null;
  contato?: { id: string; nome: string } | null;
  oportunidade?: { id: string; titulo: string } | null;
};

type Resposta = {
  inicio: string;
  agenda: {
    atrasadas: ItemAgenda[];
    dias: Array<{ dia: string; itens: ItemAgenda[] }>;
    semPrazo: ItemAgenda[];
    totalNaSemana: number;
  };
};

const DIA_MS = 24 * 60 * 60 * 1000;

/** Nome do dia + data, a partir de `AAAA-MM-DD` — sem passar por fuso de novo. */
function rotuloDoDia(iso: string) {
  const [ano, mes, dia] = iso.split('-').map(Number);
  // Meio-dia UTC para o nome do dia nao escorregar pelo fuso do navegador.
  const d = new Date(Date.UTC(ano!, mes! - 1, dia!, 12));
  const nome = d.toLocaleDateString('pt-BR', { weekday: 'short', timeZone: 'UTC' });
  return { nome: nome.replace('.', ''), data: `${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}` };
}

const hora = (iso: string | null) =>
  iso === null ? '' : new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Move `AAAA-MM-DD` em semanas, sem tocar em fuso. */
function somarSemanas(iso: string, semanas: number) {
  const [ano, mes, dia] = iso.split('-').map(Number);
  const base = Date.UTC(ano!, mes! - 1, dia!) + semanas * 7 * DIA_MS;
  return new Date(base).toISOString().slice(0, 10);
}

const hojeLocal = () => {
  const agora = new Date();
  return new Date(agora.getTime() - agora.getTimezoneOffset() * 60 * 1000).toISOString().slice(0, 10);
};

/** Dia local (`AAAA-MM-DD`) de um instante ISO. */
const hojeDe = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60 * 1000).toISOString().slice(0, 10);
};

export function AgendaDaSemana() {
  const [dados, setDados] = useState<Resposta | null>(null);
  const [inicio, setInicio] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [concluindo, setConcluindo] = useState<string | null>(null);
  const { temPerfil } = useAuth();
  /** `/oportunidades/:id` e subrota restrita (nav.ts) — o SUPORTE ve a Agenda mas nao essa rota. */
  const podeAbrirOportunidade = temPerfil('ADMIN', 'SUPERVISOR', 'GESTOR', 'COMERCIAL');

  const carregar = useCallback(async () => {
    const params = new URLSearchParams({ offset: String(new Date().getTimezoneOffset()) });
    if (inicio) params.set('inicio', inicio);
    try {
      const r = await api.get<Resposta>(`/atividades/semana?${params}`);
      setDados(r);
      setErro(null);
    } catch (e) {
      setErro(e instanceof ApiError ? e.message : 'Falha ao carregar a agenda');
    }
  }, [inicio]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const concluir = async (id: string) => {
    const justificativa = window.prompt('Justificativa para concluir esta atividade:');
    if (!justificativa?.trim()) return;
    const resultado = window.prompt('Qual foi o resultado?');
    if (!resultado?.trim()) return;
    setConcluindo(id);
    try {
      await api.post(`/atividades/${id}/concluir`, { justificativa: justificativa.trim(), resultado: resultado.trim() });
      await carregar();
    } catch (e) {
      setErro(e instanceof ApiError ? e.message : 'Falha ao concluir a tarefa');
    } finally {
      setConcluindo(null);
    }
  };

  const cancelar = async (item: ItemAgenda) => {
    const serie = Boolean(item.serieId);
    if (!window.confirm(serie ? 'Cancelar todas as próximas ocorrências desta série?' : 'Cancelar esta ocorrência?')) return;
    try {
      await api.post(`/atividades/${serie ? item.serieId : item.id}/${serie ? 'cancelar-serie' : 'cancelar'}`, {});
      await carregar();
    } catch (e) { setErro(e instanceof ApiError ? e.message : 'Falha ao cancelar a atividade'); }
  };

  const editar = async (item: ItemAgenda) => {
    const titulo = window.prompt('Descrição da atividade:', item.titulo);
    if (titulo === null || !titulo.trim()) return;
    const prazoAtual = item.prazo ? new Date(new Date(item.prazo).getTime() - new Date(item.prazo).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '';
    const prazoTexto = window.prompt('Data e hora (AAAA-MM-DDTHH:mm):', prazoAtual);
    if (prazoTexto === null) return;
    const prazo = new Date(prazoTexto);
    if (Number.isNaN(prazo.getTime())) {
      setErro('Informe uma data e hora válidas no formato AAAA-MM-DDTHH:mm.');
      return;
    }
    const editarSerie = Boolean(item.serieId) && window.confirm('Aplicar a alteração às próximas ocorrências da série? Se escolher Cancelar, a alteração será apenas nesta ocorrência.');
    try {
      if (editarSerie && item.serieId) {
        await api.patch(`/atividades/${item.serieId}/serie`, { titulo: titulo.trim(), prazo: prazo.toISOString() });
      } else {
        await api.patch(`/atividades/${item.id}`, { titulo: titulo.trim(), prazo: prazo.toISOString() });
      }
      await carregar();
    } catch (e) {
      setErro(e instanceof ApiError ? e.message : 'Falha ao editar a atividade');
    }
  };

  if (!dados) {
    return (
      <Card titulo="Agenda da semana">
        <SemDadosAinda erro={erro} aoTentar={() => void carregar()} rotulo="Carregando agenda" />
      </Card>
    );
  }

  const { agenda } = dados;
  const hoje = hojeLocal();
  const abertos = (itens: ItemAgenda[]) => itens.filter((i) => !i.concluidoEm);
  const deHoje = abertos(agenda.dias.find((d) => d.dia === hoje)?.itens ?? []);
  const proximos = abertos(agenda.dias.filter((d) => d.dia > hoje).flatMap((d) => d.itens));
  // Atrasadas desta semana (dias ja passados) somam com as de antes dela.
  const atrasadasNaSemana = abertos(agenda.dias.filter((d) => d.dia < hoje).flatMap((d) => d.itens));
  const atrasadas = [...agenda.atrasadas, ...atrasadasNaSemana];
  const pendentes = atrasadas.length + deHoje.length + proximos.length + agenda.semPrazo.length;
  const diaCurto = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '';
  const semanaDe = rotuloDoDia(dados.inicio).data;

  /** Nome clicavel: da agenda direto para a jornada ou o contato (as rotas ja existem). */
  const vinculo = (item: ItemAgenda) => {
    const classe = 'text-[var(--brand-primary)] underline-offset-2 hover:underline';
    if (item.oportunidade && podeAbrirOportunidade) {
      return (
        <>
          {' · '}
          <Link to={`/jornadas/${item.oportunidade.id}`} className={classe}>
            {item.oportunidade.titulo}
          </Link>
        </>
      );
    }
    if (item.oportunidade) return ` · ${item.oportunidade.titulo}`;
    if (item.contato) {
      return (
        <>
          {' · '}
          <Link to={`/contatos/${item.contato.id}`} className={classe}>
            {item.contato.nome}
          </Link>
        </>
      );
    }
    return null;
  };

  const botao = 'text-xs text-slate-500 underline-offset-2 hover:underline disabled:opacity-50';
  const cartao = (item: ItemAgenda, urgencia: UrgenciaCartao, prazo: string, tom: TomPilula) => (
    <CartaoDeAcao
      key={item.id}
      urgencia={urgencia}
      titulo={item.titulo}
      pilulas={
        <>
          <Pilula tom="azul">{LABEL_TIPO_ATIVIDADE[item.tipo as TipoAtividade] ?? item.tipo}</Pilula>
          {item.obrigatoria && (
            <Pilula tom="cinza" titulo="Tarefa exigida pela etapa do funil">
              etapa
            </Pilula>
          )}
        </>
      }
      detalhe={
        <>
          {item.responsavel?.nome ?? 'Sem responsável'}
          {vinculo(item)}
        </>
      }
      direita={
        <>
          <Pilula tom={tom}>{prazo}</Pilula>
          <span className="flex gap-3">
            <button type="button" onClick={() => void editar(item)} className={botao}>
              editar
            </button>
            <button type="button" onClick={() => void concluir(item.id)} disabled={concluindo === item.id} className={botao}>
              concluir
            </button>
            <button type="button" onClick={() => void cancelar(item)} className={botao}>
              cancelar
            </button>
          </span>
        </>
      }
    />
  );

  return (
    <div className="space-y-6">
      {erro && <Alerta>{erro}</Alerta>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-slate-600">
          O que você precisa fazer: primeiro o que já passou da data, depois hoje e os próximos dias. Semana de {semanaDe}.
        </p>
        <span className="flex items-center gap-1">
          <Button variante="neutro" onClick={() => setInicio(somarSemanas(dados.inicio, -1))} aria-label="Semana anterior">
            &larr;
          </Button>
          <Button variante="neutro" onClick={() => setInicio(null)}>
            Hoje
          </Button>
          <Button variante="neutro" onClick={() => setInicio(somarSemanas(dados.inicio, 1))} aria-label="Próxima semana">
            &rarr;
          </Button>
        </span>
      </div>

      <AgendarRetorno aoAgendar={() => void carregar()} />

      {pendentes === 0 && <p className="text-sm text-slate-500">Nada marcado para esta semana. Tudo em dia.</p>}

      <SecaoDeCartoes titulo="Atrasadas" dica="a data já passou e ainda não foram concluídas" total={atrasadas.length} tom="vermelho">
        {atrasadas.slice(0, 30).map((i) => cartao(i, 'alta', `atrasada desde ${diaCurto(i.prazo)}`, 'vermelho'))}
        {atrasadas.length > 30 && (
          <li className="px-1 text-xs text-slate-500">e mais {atrasadas.length - 30} atrasada(s): conclua ou cancele as de cima para ver as demais.</li>
        )}
      </SecaoDeCartoes>
      <SecaoDeCartoes titulo="Hoje" dica="compromissos de hoje" total={deHoje.length} tom="ambar">
        {deHoje.map((i) => cartao(i, 'media', `hoje ${hora(i.prazo)}`.trim(), 'ambar'))}
      </SecaoDeCartoes>
      <SecaoDeCartoes titulo="Próximos dias" dica="o resto desta semana" total={proximos.length} tom="verde">
        {proximos.map((i) => {
          const { nome, data } = rotuloDoDia(i.prazo ? hojeDe(i.prazo) : hoje);
          return cartao(i, 'ok', `${nome} ${data} ${hora(i.prazo)}`.trim(), 'verde');
        })}
      </SecaoDeCartoes>
      <SecaoDeCartoes
        titulo="Sem data"
        dica="a tarefa que a etapa do funil exige nasce sem prazo, de propósito"
        total={agenda.semPrazo.length}
        tom="cinza"
      >
        {agenda.semPrazo.slice(0, 15).map((i) => cartao(i, 'neutra', 'sem data', 'cinza'))}
        {agenda.semPrazo.length > 15 && (
          <li className="px-1 text-xs text-slate-500">
            e mais {agenda.semPrazo.length - 15} sem data: a lista completa está em Jornadas e nas fichas.
          </li>
        )}
      </SecaoDeCartoes>
    </div>
  );
}
