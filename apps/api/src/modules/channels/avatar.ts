export type FotoPerfil = { buffer: Buffer; contentType: 'image/jpeg' | 'image/png' | 'image/webp' };

const HOSTS_CDN_PERMITIDOS = ['whatsapp.net', 'whatsapp.com', 'fbcdn.net', 'fbsbx.com'];
const TAMANHO_MAXIMO = 2 * 1024 * 1024;

/** Baixa apenas imagens dos CDNs usados pelo WhatsApp/Meta, evitando SSRF por URL devolvida pelo provider. */
export async function baixarFotoDePerfil(url: string): Promise<FotoPerfil | null> {
  let endereco: URL;
  try {
    endereco = new URL(url);
  } catch {
    return null;
  }

  const hostPermitido = HOSTS_CDN_PERMITIDOS.some(
    (host) => endereco.hostname === host || endereco.hostname.endsWith(`.${host}`),
  );
  if (endereco.protocol !== 'https:' || !hostPermitido) return null;

  try {
    const resposta = await fetch(endereco, { signal: AbortSignal.timeout(8_000), redirect: 'error' });
    if (!resposta.ok) return null;
    const tipo = resposta.headers.get('content-type')?.split(';')[0]?.toLowerCase();
    if (tipo !== 'image/jpeg' && tipo !== 'image/png' && tipo !== 'image/webp') return null;

    const tamanho = Number(resposta.headers.get('content-length'));
    if (Number.isFinite(tamanho) && tamanho > TAMANHO_MAXIMO) return null;
    const buffer = Buffer.from(await resposta.arrayBuffer());
    if (buffer.length === 0 || buffer.length > TAMANHO_MAXIMO) return null;
    return { buffer, contentType: tipo };
  } catch {
    return null;
  }
}

/**
 * Por quanto tempo guardar o resultado de uma busca de foto de perfil.
 * - Com foto: 6 h.
 * - Sem foto (o WhatsApp respondeu que nao ha): 10 min.
 * - Falha (conector sem resposta a tempo, linha desconectada, erro): 1 min. Com a
 *   VPS sem CPU o conector as vezes passa do limite, e 10 min sem foto por causa
 *   de uma lentidao passageira parecia que as fotos tinham sumido.
 */
export const VALIDADE_DA_FOTO = { encontrada: 6 * 60 * 60_000, semFoto: 10 * 60_000, falha: 60_000 } as const;

/** Espera a busca e avisa ate quando o resultado vale; uma falha vira "sem foto" por pouco tempo. */
export function buscarFotoComValidade(
  busca: Promise<FotoPerfil | null>,
  definirValidade: (expiraEm: number) => void,
): Promise<FotoPerfil | null> {
  return busca.then(
    (foto) => {
      definirValidade(Date.now() + (foto ? VALIDADE_DA_FOTO.encontrada : VALIDADE_DA_FOTO.semFoto));
      return foto;
    },
    () => {
      definirValidade(Date.now() + VALIDADE_DA_FOTO.falha);
      return null;
    },
  );
}

/** URL de foto nas respostas dos diferentes servidores WhatsApp. */
export function urlDaFotoPerfil(corpo: unknown): string | null {
  if (!corpo || typeof corpo !== 'object') return null;
  const objeto = corpo as Record<string, unknown>;
  const camadas = [objeto.results, objeto.data, objeto.response, corpo].flatMap((valor) =>
    Array.isArray(valor) ? valor : valor && typeof valor === 'object' ? [valor] : [],
  ) as Record<string, unknown>[];
  for (const camada of camadas) {
    const miniaturas = [camada.profilePicThumbObj, camada.profilePicThumb, camada.avatar].filter(
      (valor): valor is Record<string, unknown> => Boolean(valor && typeof valor === 'object'),
    );
    const candidatos = [
      camada.eurl,
      camada.url,
      camada.profile_picture,
      ...miniaturas.flatMap((miniatura) => [miniatura.eurl, miniatura.imgFull, miniatura.img, miniatura.url]),
    ];
    for (const valor of candidatos) {
      if (typeof valor === 'string' && valor.trim()) return valor.trim();
    }
  }
  return null;
}
