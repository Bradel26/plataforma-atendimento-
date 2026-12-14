import { useState } from 'react';
import { Button, Field, Input, Select, Textarea } from '../../components/ui';
import { useAuth } from '../../features/auth/AuthProvider';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { useToast } from '../../components/ui/Toast';
import { ApiError, api } from '../../lib/api';
import type { RespostaVinculo, VinculoDetalhe } from '../../lib/esteiraTypes';
import { avisarFollowUpMudou } from '../../lib/useFollowUpPendentes';
import { TIPOS_CONTATO_WEB, dataBr, validarReagendamento } from './followUpEsteira';
import { AVISO_CONTATO_ESPELHO } from './gavetaVinculo';
import { useNomes } from './useNomes';
import { useResponsaveis } from './BarraDeFiltros';

/** Dia civil de hoje em Brasília (`AAAA-MM-DD`): limite da data do contato. */
const hojeBrasilia = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });

/**
 * Aba Contatos da gaveta: registra o contato e já define a próxima ação (os cinco
 * campos são obrigatórios, como no site de prospecção), mostra o histórico e permite
 * remover a próxima ação. Toda escrita devolve o vínculo atualizado, que substitui o
 * detalhe aberto (a Agenda reclassifica o cartão ao recarregar).
 */
export function ContatosVinculo({
  detalhe,
  leitura,
  base,
  aoAtualizar,
}: {
  detalhe: VinculoDetalhe;
  leitura: boolean;
  base: string;
  aoAtualizar: (v: VinculoDetalhe) => void;
}) {
  const mostrar = useToast();
  const confirmar = useConfirm();
  const nomes = useNomes(detalhe);
  const { usuario } = useAuth();
  const responsaveis = useResponsaveis() ?? [];
  const hoje = hojeBrasilia();
  const [responsavelId, setResponsavelId] = useState('');
  const [tipo, setTipo] = useState('');
  const [data, setData] = useState(hoje);
  const [resumo, setResumo] = useState('');
  const [acao, setAcao] = useState('');
  const [acaoEm, setAcaoEm] = useState('');
  const [erros, setErros] = useState<string[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [reagendando, setReagendando] = useState(false);
  const [novaAcao, setNovaAcao] = useState('');
  const [novaData, setNovaData] = useState('');
  const [errosReagendar, setErrosReagendar] = useState<string[]>([]);

  const vencida = !!detalhe.proximaAcaoEm && detalhe.proximaAcaoEm < hoje;
  // Cartão do site de prospecção: reagendar/remover direto é recusado (o espelho desfaria);
  // registrar contato vale, como no site, e o espelho respeita o contato mais recente daqui.
  const acaoDoSite = detalhe.espelhado;

  const registrar = async () => {
    const faltando: string[] = [];
    if (!tipo) faltando.push('Tipo');
    if (!data) faltando.push('Data');
    if (!resumo.trim()) faltando.push('Resumo');
    if (!acao.trim()) faltando.push('Próxima ação');
    if (!acaoEm) faltando.push('Data da próxima ação');
    if (data && data > hoje) faltando.push('Data do contato não pode ser futura');
    setErros(faltando);
    if (faltando.length) return;
    setOcupado(true);
    try {
      const r = await api.post<RespostaVinculo>(`${base}/vinculos/${detalhe.id}/contatos`, {
        tipo,
        data,
        responsavelId: responsavelId || usuario?.id,
        resumo: resumo.trim(),
        proximaAcao: acao.trim(),
        proximaAcaoEm: acaoEm,
      });
      setTipo('');
      setResponsavelId('');
      setData(hoje);
      setResumo('');
      setAcao('');
      setAcaoEm('');
      aoAtualizar(r.vinculo);
      avisarFollowUpMudou();
      mostrar('sucesso', 'Contato registrado');
    } catch (e) {
      mostrar('erro', e instanceof ApiError ? e.message : 'Falha ao registrar o contato');
    } finally {
      setOcupado(false);
    }
  };

  const abrirReagendar = () => {
    setNovaAcao(detalhe.proximaAcao ?? '');
    setNovaData(detalhe.proximaAcaoEm ?? '');
    setErrosReagendar([]);
    setReagendando(true);
  };

  /** Muda a proxima acao sem registrar contato (ex.: "me liga semana que vem"). */
  const reagendar = async () => {
    const v = validarReagendamento(novaAcao, novaData);
    if (!v.ok) return setErrosReagendar(v.faltando);
    setOcupado(true);
    try {
      const r = await api.patch<RespostaVinculo>(`${base}/vinculos/${detalhe.id}`, v.corpo);
      aoAtualizar(r.vinculo);
      avisarFollowUpMudou();
      setReagendando(false);
      mostrar('sucesso', 'Próxima ação reagendada');
    } catch (e) {
      mostrar('erro', e instanceof ApiError ? e.message : 'Falha ao reagendar');
    } finally {
      setOcupado(false);
    }
  };

  const removerAcao = async () => {
    setOcupado(true);
    try {
      const r = await api.patch<RespostaVinculo>(`${base}/vinculos/${detalhe.id}`, { proximaAcao: null, proximaAcaoEm: null });
      aoAtualizar(r.vinculo);
      avisarFollowUpMudou();
      mostrar('sucesso', 'Próxima ação removida');
    } catch (e) {
      mostrar('erro', e instanceof ApiError ? e.message : 'Falha ao remover a próxima ação');
    } finally {
      setOcupado(false);
    }
  };

  const excluir = (contatoId: string) =>
    confirmar({
      titulo: 'Excluir este contato?',
      descricao: 'O contato some do histórico. A próxima ação e o último contato do parceiro não são recalculados.',
      rotuloConfirmar: 'Excluir',
      aoConfirmar: async () => {
        try {
          const r = await api.del<RespostaVinculo>(`${base}/vinculos/${detalhe.id}/contatos/${contatoId}`);
          aoAtualizar(r.vinculo);
      avisarFollowUpMudou();
        } catch (e) {
          mostrar('erro', e instanceof ApiError ? e.message : 'Falha ao excluir o contato');
        }
      },
    });

  return (
    <div className="flex flex-col gap-4 text-sm">
      {!leitura && acaoDoSite && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{AVISO_CONTATO_ESPELHO}</p>}
      {detalhe.proximaAcaoEm ? (
        <div className={`flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 ${vencida ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-700'}`}>
          <span>
            Próxima ação ({dataBr(detalhe.proximaAcaoEm)}): <b>{detalhe.proximaAcao}</b>
          </span>
          {!leitura && !acaoDoSite && (
            <span className="flex gap-2">
              <Button variante="neutro" tamanho="sm" disabled={ocupado} onClick={abrirReagendar}>
                Reagendar
              </Button>
              <Button variante="neutro" tamanho="sm" disabled={ocupado} onClick={() => void removerAcao()}>
                Remover próxima ação
              </Button>
            </span>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-100 px-3 py-2 text-slate-700">
          <span>Sem próxima ação agendada.{leitura ? '' : acaoDoSite ? ' Registre um contato com o próximo passo.' : ' Registre um contato ou agende o próximo passo.'}</span>
          {!leitura && !acaoDoSite && (
            <Button variante="neutro" tamanho="sm" disabled={ocupado} onClick={abrirReagendar}>
              Agendar
            </Button>
          )}
        </div>
      )}

      {!leitura && reagendando && (
        <form
          className="flex flex-col gap-3 rounded-lg border border-slate-200 p-3"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void reagendar();
          }}
        >
          <h3 className="text-sm font-bold">Reagendar sem registrar contato</h3>
          {errosReagendar.length > 0 && (
            <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
              Corrija: {errosReagendar.join(', ')}.
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nova próxima ação">
              <Input maxLength={500} value={novaAcao} onChange={(e) => setNovaAcao(e.target.value)} />
            </Field>
            <Field label="Nova data">
              <Input type="date" value={novaData} onChange={(e) => setNovaData(e.target.value)} />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variante="neutro" tamanho="sm" onClick={() => setReagendando(false)}>
              Cancelar
            </Button>
            <Button type="submit" tamanho="sm" disabled={ocupado}>
              Salvar nova data
            </Button>
          </div>
        </form>
      )}

      {!leitura && (
        <form
          className="flex flex-col gap-3"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void registrar();
          }}
        >
          <h3 className="text-sm font-bold">Registrar contato</h3>
          {erros.length > 0 && (
            <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
              Corrija: {erros.join(', ')}.
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo *">
              <Select value={tipo} onChange={(e) => setTipo(e.target.value)}>
                <option value="">Selecione…</option>
                {TIPOS_CONTATO_WEB.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Data do contato *">
              <Input type="date" value={data} max={hoje} onChange={(e) => setData(e.target.value)} />
            </Field>
          </div>
          <Field label="Responsável pelo contato">
            <Select value={responsavelId || usuario?.id || ''} onChange={(e) => setResponsavelId(e.target.value)}>
              {responsaveis.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nome}
                </option>
              ))}
              {usuario && !responsaveis.some((u) => u.id === usuario.id) && <option value={usuario.id}>{usuario.nome}</option>}
            </Select>
          </Field>
          <Field label="Resumo *">
            <Textarea rows={3} maxLength={5000} value={resumo} onChange={(e) => setResumo(e.target.value)} placeholder="O que foi conversado" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Próxima ação *">
              <Input maxLength={500} value={acao} onChange={(e) => setAcao(e.target.value)} placeholder="Ex.: enviar proposta" />
            </Field>
            <Field label="Data da próxima ação *">
              <Input type="date" value={acaoEm} onChange={(e) => setAcaoEm(e.target.value)} />
            </Field>
          </div>
          <div className="flex justify-end">
            <Button type="submit" tamanho="sm" disabled={ocupado}>
              {ocupado ? 'Gravando...' : 'Salvar contato'}
            </Button>
          </div>
        </form>
      )}

      <h3 className="mt-1 text-sm font-bold">Histórico de contatos</h3>
      {detalhe.contatos.length === 0 ? (
        <p className="text-xs text-slate-500">Nenhum contato registrado ainda.</p>
      ) : (
        <ul className="ml-1.5 border-l-2 border-slate-200 pl-3">
          {detalhe.contatos.map((c) => (
            <li key={c.id} className="mb-3">
              <div className="flex items-start justify-between gap-2">
                <span>
                  <b>
                    {dataBr(c.data)} · {c.tipo}
                  </b>{' '}
                  <span className="text-slate-500">· {(c.autorId && nomes.get(c.autorId)) ?? 'Usuário'}</span>
                  {c.responsavelId && <span className="text-slate-500">· Responsável: {nomes.get(c.responsavelId) ?? 'Usuário'}</span>}
                </span>
                {!leitura && (
                  <Button variante="neutro" tamanho="sm" aria-label={`Excluir contato de ${dataBr(c.data)}`} onClick={() => excluir(c.id)}>
                    Excluir
                  </Button>
                )}
              </div>
              <div className="whitespace-pre-wrap">{c.resumo}</div>
              {c.proximaAcao && (
                <div className="text-xs text-slate-500">
                  ▸ {c.proximaAcao}
                  {c.proximaAcaoEm ? ` · ${dataBr(c.proximaAcaoEm)}` : ''}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
