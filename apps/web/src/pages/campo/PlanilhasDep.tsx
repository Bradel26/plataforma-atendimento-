import { useCallback, useEffect, useState } from 'react';
import { Button } from '../../components/ui';
import { useToast } from '../../components/ui/Toast';
import { ApiError, api } from '../../lib/api';
import {
  NOME_DO_ARQUIVO,
  avisoDasPlanilhas,
  camposDoEnvio,
  nomeDoCampo,
  resumoDoEnvio,
  valorDoExemplo,
  type EstadoPlanilhas,
  type ExecucaoPlanilha,
} from './planilhasCampo';

const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/**
 * Planilhas da pasta de rede (manual 13), para a gestão: último envio do agente,
 * os últimos envios com os campos que mudaram e um envio à mão (reserva, se o
 * agente parar). Enquanto PLANILHAS_GRAVAR=false, cada envio é uma simulação.
 */
export function PlanilhasDep() {
  const mostrar = useToast();
  const [estado, setEstado] = useState<EstadoPlanilhas | null>(null);
  const [aberta, setAberta] = useState(false);
  const [detalhe, setDetalhe] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [arquivos, setArquivos] = useState<{ consolidado?: File; vivensis?: File }>({});

  const carregar = useCallback(() => {
    api
      .get<EstadoPlanilhas>('/campo/planilhas')
      .then(setEstado)
      .catch(() => undefined);
  }, []);
  useEffect(carregar, [carregar]);

  if (!estado) return null;
  const aviso = avisoDasPlanilhas(estado, new Date());
  const ultima = estado.execucoes[0];

  const enviar = async () => {
    if (!arquivos.consolidado && !arquivos.vivensis) return;
    const corpo = new FormData();
    if (arquivos.consolidado) corpo.append('consolidado', arquivos.consolidado);
    if (arquivos.vivensis) corpo.append('vivensis', arquivos.vivensis);
    setEnviando(true);
    try {
      const r = await api.formulario<{ resumos: Array<{ arquivo: ExecucaoPlanilha['arquivo']; repetido: boolean }> }>('/campo/planilhas/enviar', corpo);
      const repetidos = r.resumos.filter((x) => x.repetido).map((x) => NOME_DO_ARQUIVO[x.arquivo]);
      mostrar('sucesso', repetidos.length ? `Já recebido antes, nada a fazer: ${repetidos.join(', ')}` : 'Planilhas processadas');
      setArquivos({});
      carregar();
    } catch (e) {
      mostrar('erro', e instanceof ApiError ? e.message : 'Não foi possível enviar as planilhas');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div
      className={`rounded-lg px-3 py-2 text-xs ${
        aviso ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200' : 'bg-slate-50 text-slate-700 dark:bg-slate-900 dark:text-slate-300'
      }`}
    >
      <span className="flex flex-wrap items-center gap-2">
        <strong>Planilhas da pasta de rede</strong>
        {ultima && !ultima.erro && (
          <span>
            · último envio {quando(ultima.iniciadaEm)} ({NOME_DO_ARQUIVO[ultima.arquivo]}): {resumoDoEnvio(ultima)}
          </span>
        )}
        {!estado.gravando && <span className="rounded bg-amber-200/60 px-1.5 font-semibold dark:bg-amber-800/50">simulação: nada é gravado</span>}
        {aviso && <span>· {aviso}</span>}
        <button type="button" className="font-semibold underline" onClick={() => setAberta((a) => !a)}>
          {aberta ? 'esconder' : 'ver'}
        </button>
      </span>

      {aberta && (
        <div className="mt-3 flex flex-col gap-3">
          <p className="opacity-80">
            O agente no computador da rede envia o consolidado oficial e a planilha Vivensis de 30 em 30 minutos (seg a sáb, 07:30–19:30), só quando o arquivo muda. O
            cadastral da planilha prevalece; o comercial (status, responsável, observações) nunca muda por ela.
          </p>

          {estado.execucoes.length > 0 && (
            <table className="w-full max-w-4xl">
              <thead>
                <tr className="text-left">
                  <th className="pr-3 font-semibold">Quando</th>
                  <th className="pr-3 font-semibold">Planilha</th>
                  <th className="pr-3 font-semibold">Resultado</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {estado.execucoes.slice(0, 8).map((e) => (
                  <FragmentoDoEnvio key={e.id} e={e} aberto={detalhe === e.id} alternar={() => setDetalhe((d) => (d === e.id ? null : e.id))} />
                ))}
              </tbody>
            </table>
          )}

          <div className="flex flex-wrap items-end gap-3 border-t border-current/10 pt-3">
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Consolidado (.xlsm)</span>
              <input type="file" accept=".xlsm,.xlsx" onChange={(ev) => setArquivos((a) => ({ ...a, consolidado: ev.target.files?.[0] }))} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Vivensis (.xlsx)</span>
              <input type="file" accept=".xlsx,.xlsm" onChange={(ev) => setArquivos((a) => ({ ...a, vivensis: ev.target.files?.[0] }))} />
            </label>
            <Button tamanho="sm" variante="neutro" disabled={enviando || (!arquivos.consolidado && !arquivos.vivensis)} onClick={enviar}>
              {enviando ? 'Enviando…' : 'Enviar à mão'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function FragmentoDoEnvio({ e, aberto, alternar }: { e: ExecucaoPlanilha; aberto: boolean; alternar: () => void }) {
  const campos = camposDoEnvio(e);
  const temDetalhe = campos.length > 0 || e.pendencias.length > 0;
  return (
    <>
      <tr className="align-top">
        <td className="whitespace-nowrap pr-3">{quando(e.iniciadaEm)}</td>
        <td className="whitespace-nowrap pr-3">
          {NOME_DO_ARQUIVO[e.arquivo]}
          {e.simulacao && <span className="ml-1 opacity-70">(simulação)</span>}
        </td>
        <td className="pr-3">{resumoDoEnvio(e)}</td>
        <td>
          {temDetalhe && (
            <button type="button" className="font-semibold underline" onClick={alternar}>
              {aberto ? 'menos' : 'detalhes'}
            </button>
          )}
        </td>
      </tr>
      {aberto && (
        <tr>
          <td colSpan={4} className="pb-3">
            {campos.length > 0 && (
              <div className="mt-1">
                <p className="font-semibold">Campos alterados (em quantas fichas)</p>
                <p>{campos.map((c) => `${c.nome}: ${c.vezes}`).join(' · ')}</p>
                <table className="mt-2 w-full">
                  <thead>
                    <tr className="text-left">
                      <th className="pr-3 font-semibold">Empresa</th>
                      <th className="pr-3 font-semibold">Campo</th>
                      <th className="pr-3 font-semibold">Antes</th>
                      <th className="font-semibold">Planilha</th>
                    </tr>
                  </thead>
                  <tbody>
                    {e.exemplos.map((x, i) => (
                      <tr key={i}>
                        <td className="pr-3">{x.nome ?? '—'}</td>
                        <td className="pr-3">{x.campo === '(novo)' ? 'Empresa nova' : nomeDoCampo(x.campo)}</td>
                        <td className="pr-3">{x.campo === '(novo)' ? '' : valorDoExemplo(x.de)}</td>
                        <td>{x.campo === '(novo)' ? '' : valorDoExemplo(x.para)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {e.pendencias.length > 0 && (
              <div className="mt-2">
                <p className="font-semibold">Linhas não aplicadas</p>
                <ul className="list-disc pl-5">
                  {e.pendencias.map((p, i) => (
                    <li key={i}>
                      Linha {p.linha}
                      {p.nome ? ` (${p.nome})` : ''}: {p.motivo}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
