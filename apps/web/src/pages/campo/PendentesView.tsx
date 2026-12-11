import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Input, Select } from '../../components/ui';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { useToast } from '../../components/ui/Toast';
import { ApiError, api } from '../../lib/api';
import { consultoresDosPendentes, filtrarPendentes, linhaDaVarredura, type EstadoDaVarredura, type Pendente, type ResumoDaVarredura } from './pendentesCampo';
import { formatarCnpj, linkSeguro } from './prospeccaoCampo';

const UFS = ['PA', 'TO', 'MA', 'GO'];

/** Lotes do "salvar todos" (a API aceita até 100 por chamada) e do "descartar todos" (até 500). */
const emLotes = <T,>(lista: T[], tamanho: number): T[][] =>
  Array.from({ length: Math.ceil(lista.length / tamanho) }, (_, i) => lista.slice(i * tamanho, (i + 1) * tamanho));

/**
 * Varredura diária (10 cidades por dia de PA/TO/MA/GO na base da Receita) e a fila
 * do que ela achou, no formato do site de prospecção: filtro por consultor do
 * território, "Salvar todos na base" e "Descartar todos". Salvar vira parceiro
 * Starlink na carteira de quem salvou; descartar tira da fila e a varredura não
 * traz a mesma empresa de novo.
 */
export function PendentesView({ podeCadastrar, podeGerir }: { podeCadastrar: boolean; podeGerir: boolean }) {
  const mostrar = useToast();
  const confirmar = useConfirm();
  const [estado, setEstado] = useState<EstadoDaVarredura | null>(null);
  const [pendentes, setPendentes] = useState<Pendente[] | null>(null);
  const [uf, setUf] = useState('');
  const [busca, setBusca] = useState('');
  const [responsavel, setResponsavel] = useState('');
  const [emLote, setEmLote] = useState(false);
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [rodando, setRodando] = useState(false);

  const carregar = useCallback(() => {
    api.get<EstadoDaVarredura>('/campo/prospeccao/varredura').then(setEstado).catch(() => setEstado(null));
    api
      .get<{ pendentes: Pendente[] }>('/campo/prospeccao/pendentes')
      .then((r) => setPendentes(r.pendentes))
      .catch(() => setPendentes([]));
  }, []);

  useEffect(carregar, [carregar]);

  const visiveis = useMemo(() => filtrarPendentes(pendentes ?? [], { uf, busca, responsavel }), [pendentes, uf, busca, responsavel]);
  const consultores = useMemo(() => consultoresDosPendentes(pendentes ?? []), [pendentes]);
  const paraSalvar = visiveis.filter((p) => !p.jaNaBase);

  const tirarDaLista = (ids: string[]) => {
    const fora = new Set(ids);
    setPendentes((l) => (l ?? []).filter((p) => !fora.has(p.id)));
    setSelecionados((s) => new Set([...s].filter((id) => !fora.has(id))));
    setEstado((e) => (e ? { ...e, pendentes: Math.max(0, e.pendentes - ids.length) } : e));
  };

  const aprovar = async (p: Pendente) => {
    setOcupado(p.id);
    try {
      await api.post(`/campo/prospeccao/pendentes/${p.id}/aprovar`, {});
      tirarDaLista([p.id]);
      mostrar('sucesso', `"${p.nome}" entrou na esteira Starlink, na sua carteira`);
    } catch (e) {
      mostrar('erro', e instanceof ApiError ? e.message : 'Não foi possível aprovar');
      if (e instanceof ApiError && e.status === 409) tirarDaLista([p.id]);
    } finally {
      setOcupado(null);
    }
  };

  const descartar = (ids: string[], rotulo: string) =>
    confirmar({
      titulo: ids.length === 1 ? `Descartar "${rotulo}"?` : `Descartar ${ids.length} achados?`,
      descricao: 'Sai da fila e a varredura não traz de novo a mesma empresa.',
      variante: 'perigo',
      rotuloConfirmar: 'Descartar',
      aoConfirmar: async () => {
        for (const lote of emLotes(ids, 500)) {
          await api.post('/campo/prospeccao/pendentes/descartar', { ids: lote });
          tirarDaLista(lote);
        }
      },
    });

  const salvarTodos = () => {
    const ids = paraSalvar.map((p) => p.id);
    confirmar({
      titulo: `Salvar ${ids.length} achado${ids.length === 1 ? '' : 's'} na base?`,
      descricao: `Cada um vira um parceiro Starlink na sua carteira${responsavel ? ` (filtro: ${responsavel})` : ''}. Os que já estão na base ficam de fora.`,
      rotuloConfirmar: 'Salvar todos',
      aoConfirmar: async () => {
        setEmLote(true);
        let aprovados = 0;
        let falhas = 0;
        try {
          for (const lote of emLotes(ids, 100)) {
            const r = await api.post<{ aprovados: number; falhas: number }>('/campo/prospeccao/pendentes/aprovar', { ids: lote });
            aprovados += r.aprovados;
            falhas += r.falhas;
            tirarDaLista(lote);
          }
          mostrar('sucesso', `${aprovados} achado(s) entraram na esteira Starlink${falhas ? `; ${falhas} já tinham sido revisados` : ''}`);
        } catch (e) {
          mostrar('erro', e instanceof ApiError ? e.message : 'Não foi possível salvar todos');
          carregar();
        } finally {
          setEmLote(false);
        }
      },
    });
  };

  const rodarAgora = async () => {
    setRodando(true);
    try {
      const r = await api.post<ResumoDaVarredura>('/campo/prospeccao/varredura', {});
      mostrar('sucesso', `Varredura feita em ${r.buscas} cidades: ${r.novos} novo(s) na fila`);
      carregar();
    } catch (e) {
      mostrar('erro', e instanceof ApiError ? e.message : 'Não foi possível rodar a varredura');
    } finally {
      setRodando(false);
    }
  };

  const alternar = (id: string) =>
    setSelecionados((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const todosVisiveisMarcados = visiveis.length > 0 && visiveis.every((p) => selecionados.has(p.id));

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
      {estado && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
          <span className="mr-auto">{linhaDaVarredura(estado)}</span>
          {podeGerir && estado.configurada && (
            <Button variante="neutro" tamanho="sm" disabled={rodando} onClick={() => void rodarAgora()}>
              {rodando ? 'Rodando…' : 'Rodar varredura agora'}
            </Button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-baseline gap-2">
        <h2 className="text-base font-semibold text-slate-800">
          Pendentes da varredura ({responsavel ? `${visiveis.length} de ${pendentes?.length ?? 0}` : (estado?.pendentes ?? pendentes?.length ?? 0)})
        </h2>
        <span className="text-sm text-slate-500">Revise e salve na base quem vale virar parceiro, ou descarte. Eles não entram na base sozinhos.</span>
        {podeCadastrar && visiveis.length > 0 && (
          <div className="ml-auto flex flex-wrap gap-2">
            <Button tamanho="sm" disabled={emLote || paraSalvar.length === 0} onClick={salvarTodos}>
              {emLote ? 'Salvando…' : `+ Salvar todos na base (${paraSalvar.length})`}
            </Button>
            <Button variante="perigo" tamanho="sm" disabled={emLote} onClick={() => descartar(visiveis.map((p) => p.id), '')}>
              Descartar todos ({visiveis.length})
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs text-slate-500">
          Estado
          <Select value={uf} onChange={(e) => setUf(e.target.value)}>
            <option value="">Todos</option>
            {UFS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-500">
          Consultor
          <Select value={responsavel} onChange={(e) => setResponsavel(e.target.value)}>
            <option value="">Todos os consultores</option>
            {consultores.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-xs text-slate-500">
          Procurar
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome ou cidade" />
        </label>
        {podeCadastrar && visiveis.length > 0 && (
          <>
            <Button
              variante="neutro"
              tamanho="sm"
              onClick={() => setSelecionados(todosVisiveisMarcados ? new Set() : new Set(visiveis.map((p) => p.id)))}
            >
              {todosVisiveisMarcados ? 'Desmarcar todos' : 'Marcar todos'}
            </Button>
            <Button
              variante="perigo"
              tamanho="sm"
              disabled={selecionados.size === 0}
              onClick={() => descartar([...selecionados], '')}
            >
              Descartar marcados ({selecionados.size})
            </Button>
          </>
        )}
      </div>

      {pendentes === null ? (
        <p className="text-sm text-slate-500">Carregando…</p>
      ) : visiveis.length === 0 ? (
        <p className="text-sm text-slate-500">
          {pendentes.length === 0 ? 'Nenhum achado esperando revisão. A próxima varredura traz mais.' : 'Nenhum achado com esses filtros.'}
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {visiveis.map((p) => {
            const fonte = linkSeguro(p.fonte);
            const site = linkSeguro(p.site);
            return (
              <li key={p.id} className="flex flex-wrap items-start gap-3 py-2.5 text-sm">
                {podeCadastrar && (
                  <input
                    type="checkbox"
                    className="mt-1"
                    aria-label={`Marcar ${p.nome}`}
                    checked={selecionados.has(p.id)}
                    onChange={() => alternar(p.id)}
                  />
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-slate-800">{p.nome}</strong>
                    {p.jaNaBase && <Badge tom="sucesso">Já na base</Badge>}
                    {p.rede && <Badge>{p.rede}</Badge>}
                    {p.origem === 'SITE_ANTIGO' && <Badge>Site de prospecção</Badge>}
                    {p.origem === 'RECEITA' && <Badge>Receita Federal</Badge>}
                  </div>
                  <span className="text-slate-600">
                    {[
                      [p.cidade, p.uf].filter(Boolean).join('/'),
                      p.responsavel ? `Consultor: ${p.responsavel}` : null,
                      p.tipo && !p.rede ? p.tipo : null,
                      p.telefone && `${p.telefone}${p.whatsapp ? ' (WhatsApp)' : ''}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  {p.cnpj && (
                    <span className="text-xs text-slate-500">
                      CNPJ {formatarCnpj(p.cnpj)}
                      {p.razaoSocial ? ` · ${p.razaoSocial}` : ''}
                      {p.email ? ` · ${p.email}` : ''}
                    </span>
                  )}
                  {p.perfil && (
                    <span className="text-xs text-amber-700">
                      {p.origem === 'RECEITA' ? `Ramo (CNAE): ${p.perfil}` : `Perfil provável (a confirmar): ${p.perfil}`}
                    </span>
                  )}
                  <span className="text-xs text-slate-400">
                    Achado em {new Date(p.encontradoEm).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
                    {p.termo ? ` · busca “${p.termo}”` : ''}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {fonte && (
                    <a className="text-xs font-medium text-[var(--brand-primary)] underline" href={fonte} target="_blank" rel="noreferrer noopener">
                      {p.rede ? 'Abrir perfil' : 'Ver no Google Maps'}
                    </a>
                  )}
                  {site && site !== fonte && (
                    <a className="text-xs font-medium text-[var(--brand-primary)] underline" href={site} target="_blank" rel="noreferrer noopener">
                      Site
                    </a>
                  )}
                  {podeCadastrar && (
                    <>
                      <Button tamanho="sm" disabled={emLote || ocupado === p.id || p.jaNaBase} onClick={() => void aprovar(p)}>
                        {ocupado === p.id ? 'Salvando…' : 'Salvar'}
                      </Button>
                      <Button variante="neutro" tamanho="sm" onClick={() => descartar([p.id], p.nome)}>
                        Descartar
                      </Button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
