import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alerta, Badge, Button, EmptyState, Input, Select } from '../../components/ui';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { SkeletonBloco } from '../../components/ui/Skeleton';
import { useToast } from '../../components/ui/Toast';
import { ApiError, api } from '../../lib/api';
import {
  ROTULO_DA_CONFIANCA,
  ROTULO_DO_SINAL,
  filtrarPares,
  semOsCartoes,
  type Confianca,
  type ParConciliacao,
  type RespostaConciliacao,
} from './conciliacaoCampo';

/**
 * Conciliação do Campo Starlink: pares de cartões que parecem ser o mesmo
 * parceiro, para a gestão fundir ou recusar. Fundir arquiva o cartão absorvido
 * (nada é apagado) e traz notas e contatos do follow-up para o principal.
 */
export function ConciliacaoView() {
  const mostrar = useToast();
  const confirmar = useConfirm();
  const [dados, setDados] = useState<RespostaConciliacao | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [confianca, setConfianca] = useState<Confianca | ''>('');
  const [busca, setBusca] = useState('');
  /** Par → id do cartão que fica (quando a pessoa inverteu a sugestão). */
  const [principalEscolhido, setPrincipalEscolhido] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState<string | null>(null);

  const carregar = useCallback(() => {
    setErro(null);
    api
      .get<RespostaConciliacao>('/campo/conciliacao')
      .then(setDados)
      .catch((e) => setErro(e instanceof ApiError ? e.message : 'Não foi possível carregar a conciliação'));
  }, []);
  useEffect(carregar, [carregar]);

  const visiveis = useMemo(() => (dados ? filtrarPares(dados.pares, { confianca, busca }) : []), [dados, confianca, busca]);
  const contagem = useMemo(() => {
    const c: Record<Confianca, number> = { CERTEZA: 0, PROVAVEL: 0, POSSIVEL: 0 };
    for (const p of dados?.pares ?? []) c[p.confianca] += 1;
    return c;
  }, [dados]);

  const principalDe = (p: ParConciliacao) => principalEscolhido[p.chave] ?? p.principal;

  const fundir = (p: ParConciliacao) => {
    const principalId = principalDe(p);
    const [fica, sai] = principalId === p.a.id ? [p.a, p.b] : [p.b, p.a];
    confirmar({
      titulo: 'Fundir os dois cadastros?',
      descricao:
        `Fica o cartão de "${fica.nome}" (${fica.etapa}). O de "${sai.nome}" é arquivado: sai da esteira e do mapa, ` +
        'e as notas e contatos do follow-up dele vêm para o cartão que fica. Os campos vazios do cartão que fica são ' +
        'completados com os dados do outro. Não dá para separar depois.',
      variante: 'perigo',
      rotuloConfirmar: 'Fundir',
      aoConfirmar: async () => {
        setOcupado(p.chave);
        try {
          await api.post('/campo/conciliacao/fundir', { principalId: fica.id, absorvidoId: sai.id });
          setDados((d) => (d ? { ...d, pares: semOsCartoes(d.pares, [sai.id]) } : d));
          mostrar('sucesso', `Cadastros fundidos em "${fica.nome}"`);
        } catch (e) {
          mostrar('erro', e instanceof ApiError ? e.message : 'Não foi possível fundir');
        } finally {
          setOcupado(null);
        }
      },
    });
  };

  const recusar = async (p: ParConciliacao) => {
    const observacao = window.prompt('Por que estes cadastros são de parceiros diferentes?');
    if (observacao === null) return;
    if (!observacao.trim()) {
      mostrar('erro', 'Informe o motivo para recusar este par');
      return;
    }
    setOcupado(p.chave);
    try {
      await api.post('/campo/conciliacao/recusar', { a: p.a.id, b: p.b.id, observacao: observacao.trim() });
      setDados((d) => (d ? { ...d, pares: d.pares.filter((x) => x.chave !== p.chave) } : d));
      mostrar('sucesso', 'Marcado como parceiros diferentes; o par não volta à lista');
    } catch (e) {
      mostrar('erro', e instanceof ApiError ? e.message : 'Não foi possível registrar');
    } finally {
      setOcupado(null);
    }
  };

  if (erro) return <Alerta>{erro}</Alerta>;
  if (!dados) return <SkeletonBloco className="h-64" />;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="mr-auto">
          <h2 className="text-base font-semibold text-slate-800">Possíveis cadastros duplicados</h2>
          <p className="text-sm text-slate-500">
            {dados.pares.length} pares entre {dados.avaliados} parceiros Starlink · {contagem.CERTEZA} certeza ·{' '}
            {contagem.PROVAVEL} prováveis · {contagem.POSSIVEL} possíveis. Nome parecido sozinho nunca vira par.
          </p>
        </div>
        <label className="flex flex-col gap-1 text-xs text-slate-500">
          Confiança
          <Select value={confianca} onChange={(e) => setConfianca(e.target.value as Confianca | '')}>
            <option value="">Todas</option>
            {(Object.keys(ROTULO_DA_CONFIANCA) as Confianca[]).map((c) => (
              <option key={c} value={c}>
                {ROTULO_DA_CONFIANCA[c]}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-500">
          Buscar
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome, cidade ou telefone" />
        </label>
        <Button variante="neutro" onClick={carregar}>
          Atualizar
        </Button>
      </div>

      {visiveis.length === 0 ? (
        <EmptyState
          titulo={dados.pares.length ? 'Nenhum par com esses filtros' : 'Nenhum cadastro duplicado encontrado'}
          descricao="A lista compara os parceiros Starlink da sua carteira por contato, CPF, telefone, nome, cidade e e-mail."
        />
      ) : (
        visiveis.map((p) => {
          const principalId = principalDe(p);
          return (
            <section key={p.chave} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <Badge tom={p.confianca === 'CERTEZA' ? 'erro' : p.confianca === 'PROVAVEL' ? 'alerta' : 'neutro'}>
                  {ROTULO_DA_CONFIANCA[p.confianca]}
                </Badge>
                {!p.decisivo && <span className="text-xs text-slate-500">{p.score} pontos</span>}
                {Object.keys(p.sinais).map((s) => (
                  <Badge key={s} tom={s === 'cnpjDiferente' || s === 'idVsmDiferente' ? 'alerta' : 'marca'}>
                    {ROTULO_DO_SINAL[s as keyof typeof ROTULO_DO_SINAL] ?? s}
                  </Badge>
                ))}
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {[p.a, p.b].map((c) => {
                  const fica = c.id === principalId;
                  return (
                    <div
                      key={c.id}
                      className={`rounded-lg border p-3 text-sm ${fica ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/5' : 'border-slate-200'}`}
                    >
                      <div className="mb-1 flex items-center gap-2">
                        <strong className="text-slate-800">{c.nome}</strong>
                        {fica ? <Badge tom="marca">Fica</Badge> : <Badge>Será arquivado</Badge>}
                      </div>
                      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-slate-600">
                        <dt className="text-slate-400">Contato</dt>
                        <dd>{c.contato}</dd>
                        <dt className="text-slate-400">CNPJ</dt>
                        <dd>{c.cnpj ?? '—'}</dd>
                        <dt className="text-slate-400">ID VSM</dt>
                        <dd>{c.idVsm ?? '—'}</dd>
                        <dt className="text-slate-400">Telefone</dt>
                        <dd>{c.telefone ?? '—'}</dd>
                        <dt className="text-slate-400">E-mail</dt>
                        <dd className="truncate">{c.email ?? '—'}</dd>
                        <dt className="text-slate-400">Local</dt>
                        <dd>{[c.cidade, c.uf].filter(Boolean).join('/') || '—'}</dd>
                        <dt className="text-slate-400">Origem</dt>
                        <dd>{c.origemContato ?? '—'}</dd>
                        <dt className="text-slate-400">Status</dt>
                        <dd>{c.statusComercial ?? '—'}</dd>
                        <dt className="text-slate-400">Etapa</dt>
                        <dd>{c.etapa}</dd>
                        <dt className="text-slate-400">Responsável</dt>
                        <dd>{c.responsavel ?? '—'}</dd>
                        <dt className="text-slate-400">Cadastro</dt>
                        <dd>
                          {new Date(c.criadoEm).toLocaleDateString('pt-BR')} · {c.camposPreenchidos} campos preenchidos
                        </dd>
                      </dl>
                    </div>
                  );
                })}
              </div>
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                <Button
                  variante="neutro"
                  tamanho="sm"
                  disabled={ocupado === p.chave}
                  onClick={() => setPrincipalEscolhido((m) => ({ ...m, [p.chave]: principalId === p.a.id ? p.b.id : p.a.id }))}
                >
                  Trocar qual fica
                </Button>
                <Button variante="neutro" tamanho="sm" disabled={ocupado === p.chave} onClick={() => void recusar(p)}>
                  Não é o mesmo
                </Button>
                <Button variante="perigo" tamanho="sm" disabled={ocupado === p.chave} onClick={() => fundir(p)}>
                  Fundir
                </Button>
              </div>
            </section>
          );
        })
      )}
    </div>
  );
}
