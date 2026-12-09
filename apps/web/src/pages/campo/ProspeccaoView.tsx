import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Alerta, Badge, Button, EmptyState, Input, Select } from '../../components/ui';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { useToast } from '../../components/ui/Toast';
import { ApiError, api } from '../../lib/api';
import {
  ROTULO_DO_ESCOPO,
  SUGESTOES,
  UFS_DA_PROSPECCAO,
  descricaoDaPesquisa,
  formatarCnpj,
  linkSeguro,
  marcarCadastrado,
  type Candidato,
  type Escopo,
  type PesquisaResumo,
  type ResultadoDaBusca,
} from './prospeccaoCampo';
import { PendentesView } from './PendentesView';

/**
 * Prospecção do Campo Starlink: busca empresas no Google Maps (Google Places) e
 * em redes sociais (Serper.dev), mostra quem já está na plataforma e cadastra o
 * achado como parceiro Starlink. Embaixo, a varredura diária e a fila de
 * pendentes. Sem a chave no servidor, a busca avisa e o resto funciona.
 */
export function ProspeccaoView({ podeCadastrar, podeGerir }: { podeCadastrar: boolean; podeGerir: boolean }) {
  const mostrar = useToast();
  const confirmar = useConfirm();
  const [fontes, setFontes] = useState<{ configurada: boolean; maps: boolean; redes: boolean; receita: number } | null>(null);
  const configurada = fontes?.configurada ?? null;
  const [termo, setTermo] = useState('');
  const [uf, setUf] = useState('PA');
  const [cidade, setCidade] = useState('');
  const [escopo, setEscopo] = useState<Escopo>('MAPS');
  const [buscando, setBuscando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoDaBusca | null>(null);
  const [pesquisas, setPesquisas] = useState<PesquisaResumo[]>([]);
  const [cadastrando, setCadastrando] = useState<string | null>(null);

  const carregarHistorico = useCallback(() => {
    api
      .get<{ pesquisas: PesquisaResumo[] }>('/campo/prospeccao/pesquisas')
      .then((r) => setPesquisas(r.pesquisas))
      .catch(() => setPesquisas([]));
  }, []);

  useEffect(() => {
    api
      .get<{ configurada: boolean; maps: boolean; redes: boolean; receita: number }>('/campo/prospeccao/status')
      .then((r) => {
        setFontes(r);
        if (!r.maps && r.receita > 0) setEscopo('RECEITA');
        else if (!r.redes) setEscopo('MAPS');
      })
      .catch(() => setFontes({ configurada: false, maps: false, redes: false, receita: 0 }));
    carregarHistorico();
  }, [carregarHistorico]);

  const executar = async (p: { termo: string; uf: string; cidade: string; escopo: Escopo }) => {
    setBuscando(true);
    setErro(null);
    try {
      setResultado(await api.post<ResultadoDaBusca>('/campo/prospeccao/buscar', p));
      carregarHistorico();
    } catch (e) {
      setErro(e instanceof ApiError ? e.message : 'Não foi possível buscar');
    } finally {
      setBuscando(false);
    }
  };

  const aoBuscar = (e: FormEvent) => {
    e.preventDefault();
    void executar({ termo, uf, cidade, escopo });
  };

  const escopoDisponivel = (k: Escopo) =>
    !fontes ? true : k === 'RECEITA' ? fontes.receita > 0 : k === 'MAPS' ? fontes.maps : k === 'SOCIAL' ? fontes.redes : fontes.maps && fontes.redes;

  const usarSugestao = (s: { termo: string; escopo?: Escopo }) => {
    setTermo(s.termo);
    if (s.escopo && escopoDisponivel(s.escopo)) setEscopo(s.escopo);
  };

  const consultar = async (id: string) => {
    setErro(null);
    try {
      setResultado(await api.get<ResultadoDaBusca>(`/campo/prospeccao/pesquisas/${id}`));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      mostrar('erro', e instanceof ApiError ? e.message : 'Não foi possível abrir a pesquisa');
    }
  };

  const pesquisarDeNovo = (p: PesquisaResumo) => {
    setTermo(p.termo);
    setUf(p.uf);
    setCidade(p.cidade);
    setEscopo(p.escopo);
    void executar({ termo: p.termo, uf: p.uf, cidade: p.cidade, escopo: p.escopo });
  };

  const excluir = (p: PesquisaResumo) =>
    confirmar({
      titulo: 'Excluir esta pesquisa do histórico?',
      descricao: `${descricaoDaPesquisa(p)}. Quem já foi cadastrado continua na esteira.`,
      variante: 'perigo',
      rotuloConfirmar: 'Excluir',
      aoConfirmar: async () => {
        await api.del(`/campo/prospeccao/pesquisas/${p.id}`);
        setPesquisas((l) => l.filter((x) => x.id !== p.id));
        if (resultado?.pesquisaId === p.id) setResultado(null);
      },
    });

  const cadastrar = async (c: Candidato) => {
    const chave = `${c.nome}|${c.fonte}|${c.cnpj ?? ''}`;
    setCadastrando(chave);
    try {
      await api.post('/campo/prospeccao/cadastrar', {
        nome: c.nome,
        telefone: c.telefone || undefined,
        cidade: c.cidade || undefined,
        uf: c.uf || undefined,
        fonte: c.fonte || undefined,
        site: c.site || undefined,
        tipo: c.tipo || undefined,
        perfil: c.perfil || undefined,
        cnpj: c.cnpj || undefined,
        razaoSocial: c.razaoSocial || undefined,
        email: c.email || undefined,
      });
      setResultado((r) => (r ? { ...r, resultados: marcarCadastrado(r.resultados, c), novos: Math.max(0, r.novos - 1) } : r));
      mostrar('sucesso', `"${c.nome}" entrou na esteira Starlink, na sua carteira`);
    } catch (e) {
      mostrar('erro', e instanceof ApiError ? e.message : 'Não foi possível cadastrar');
    } finally {
      setCadastrando(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {configurada === false && (
        <Alerta tipo="aviso">
          <strong>Busca aguardando a base da Receita Federal.</strong> O formulário, o histórico e a fila de pendentes já funcionam; a
          busca e a varredura diária passam a responder assim que a base de CNPJs for importada. Enquanto isso, dá para{' '}
          <Link className="font-medium underline" to="/esteira/starlink?acao=novo">
            cadastrar um parceiro manualmente
          </Link>
          .
        </Alerta>
      )}

      <form onSubmit={aoBuscar} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="text-base font-semibold text-slate-800">Buscar empresas e potenciais parceiros</h2>
          <p className="text-sm text-slate-500">
            Busca na web por região, com foco em quem já atua com Starlink, antenas via satélite (VSAT/KU) e segurança eletrônica.
            Grandes redes e marketplaces são excluídos automaticamente.
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-[2fr_auto_1fr_1.4fr_auto] md:items-end">
          <label className="flex flex-col gap-1 text-xs text-slate-500">
            O que buscar
            <Input value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Ex.: revenda Starlink · instalador de antena · CFTV" />
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-500">
            Estado
            <Select value={uf} onChange={(e) => setUf(e.target.value)}>
              {UFS_DA_PROSPECCAO.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-500">
            Cidade
            <Input value={cidade} onChange={(e) => setCidade(e.target.value)} placeholder="Ex.: Rio Verde" />
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-500">
            Onde buscar
            <Select value={escopo} onChange={(e) => setEscopo(e.target.value as Escopo)}>
              {(Object.keys(ROTULO_DO_ESCOPO) as Escopo[]).map((k) => (
                <option key={k} value={k} disabled={!!fontes && !escopoDisponivel(k)}>
                  {ROTULO_DO_ESCOPO[k]}
                  {!!fontes && !escopoDisponivel(k) ? ' (indisponível)' : ''}
                </option>
              ))}
            </Select>
          </label>
          <Button type="submit" disabled={buscando || configurada === false || !podeCadastrar}>
            {buscando ? 'Buscando…' : 'Buscar'}
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {SUGESTOES.map((g) => (
            <span key={g.grupo} className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-slate-500">{g.grupo}:</span>
              {g.termos.map((t) => (
                <button
                  key={t.rotulo}
                  type="button"
                  onClick={() => usarSugestao(t)}
                  className="anel-de-foco rounded-full border border-slate-200 px-2.5 py-1 text-slate-600 hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                >
                  {t.rotulo}
                </button>
              ))}
            </span>
          ))}
        </div>
      </form>

      {erro && <Alerta>{erro}</Alerta>}

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-baseline gap-2">
          <h2 className="text-base font-semibold text-slate-800">Resultados</h2>
          {resultado && (
            <span className="text-sm text-slate-500">
              {resultado.total} encontrados · {resultado.novos} novos
              {resultado.excluidos > 0 ? ` · ${resultado.excluidos} grandes redes excluídas` : ''} · busca “{resultado.consulta}”
            </span>
          )}
        </div>
        {!resultado ? (
          <EmptyState
            titulo="Faça uma busca"
            descricao="Encontre empresas na região que podem virar parceiras: Starlink, antenas via satélite ou segurança eletrônica."
          />
        ) : resultado.resultados.length === 0 ? (
          <EmptyState titulo="Nada encontrado" descricao="Tente outro termo, outra cidade ou buscar também nas redes sociais." />
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {resultado.resultados.map((c) => {
              const chave = `${c.nome}|${c.fonte}|${c.cnpj ?? ''}`;
              const fonte = linkSeguro(c.fonte);
              const site = linkSeguro(c.site);
              return (
                <li key={chave} className="flex flex-col gap-1.5 rounded-lg border border-slate-200 p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-slate-800">{c.nome}</strong>
                    {c.jaNaBase ? <Badge tom="sucesso">Já na base</Badge> : <Badge tom="marca">Novo</Badge>}
                    {c.rede && <Badge>{c.rede}</Badge>}
                  </div>
                  {c.tipo && !c.rede && <span className="text-slate-500">{c.tipo}</span>}
                  {c.cnpj && (
                    <span className="text-xs text-slate-500">
                      CNPJ {formatarCnpj(c.cnpj)}
                      {c.razaoSocial ? ` · ${c.razaoSocial}` : ''}
                      {c.email ? ` · ${c.email}` : ''}
                    </span>
                  )}
                  {c.perfil && (
                    <span className="text-xs text-amber-700">
                      {c.origem === 'RECEITA' ? `Ramo (CNAE): ${c.perfil}` : `Perfil provável (a confirmar): ${c.perfil}`}
                    </span>
                  )}
                  <span className="text-slate-600">
                    {[c.endereco || [c.cidade, c.uf].filter(Boolean).join('/'), c.telefone && `${c.telefone}${c.whatsapp ? ' (WhatsApp)' : ''}`, c.handle]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  <div className="mt-1 flex flex-wrap gap-2">
                    {fonte && (
                      <a className="text-xs font-medium text-[var(--brand-primary)] underline" href={fonte} target="_blank" rel="noreferrer noopener">
                        {c.origem === 'MAPS' ? 'Ver no Google Maps' : 'Abrir perfil'}
                      </a>
                    )}
                    {site && site !== fonte && (
                      <a className="text-xs font-medium text-[var(--brand-primary)] underline" href={site} target="_blank" rel="noreferrer noopener">
                        Site
                      </a>
                    )}
                    {podeCadastrar && !c.jaNaBase && (
                      <Button className="ml-auto" tamanho="sm" disabled={cadastrando === chave} onClick={() => void cadastrar(c)}>
                        {cadastrando === chave ? 'Cadastrando…' : 'Cadastrar como parceiro'}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <PendentesView podeCadastrar={podeCadastrar} podeGerir={podeGerir} />

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-base font-semibold text-slate-800">Histórico de pesquisas</h2>
        <p className="mb-3 text-sm text-slate-500">Cada busca fica salva. “Consultar” reabre os resultados sem gastar nova consulta.</p>
        {pesquisas.length === 0 ? (
          <p className="text-sm text-slate-500">As pesquisas realizadas aparecerão aqui.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {pesquisas.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <span className="mr-auto text-slate-700">
                  {descricaoDaPesquisa(p)}
                  <span className="ml-2 text-xs text-slate-400">
                    {p.total} resultados · {p.novos} novos · {new Date(p.atualizadoEm).toLocaleString('pt-BR')}
                  </span>
                </span>
                <Button variante="neutro" tamanho="sm" onClick={() => void consultar(p.id)}>
                  Consultar
                </Button>
                <Button variante="neutro" tamanho="sm" disabled={buscando || configurada === false || !podeCadastrar} onClick={() => pesquisarDeNovo(p)}>
                  Pesquisar de novo
                </Button>
                <Button variante="perigo" tamanho="sm" onClick={() => excluir(p)}>
                  Excluir
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
