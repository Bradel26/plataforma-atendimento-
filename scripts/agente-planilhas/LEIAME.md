# Agente das planilhas da pasta de rede

Envia as duas planilhas de `Matriz\Back office\Dep` para a plataforma, quando elas mudam:

- `Cadastros Starlink - consolidado Oficial.xlsm`: cria e atualiza os cadastros (manual do site, 13.2).
- `Vivensis_Instaladores_Status_Bradel.xlsx`: vendas, instalações, pendência e Status VSM (manual do site, 13.3).

## Como funciona

- Uma tarefa agendada do Windows (`Plataforma-SincronizarPlanilhas`) roda de 30 em 30 minutos, de segunda a sábado, das 07:30 às 19:30.
- O agente lê a pasta pelo caminho de rede (`\\192.168.172.145\Documentos\...`) e, se esse caminho falhar, pela unidade `U:`.
- Ele copia cada arquivo, mesmo com o Excel aberto, e compara a impressão SHA-256 com a do último envio aceito.
  - Só envia o arquivo que mudou.
  - Tenta 3 vezes (de novo após 30 s e após 2 min).
  - Chave errada não é tentada de novo.
- A tarefa só roda com o usuário logado, porque precisa do acesso dele à pasta de rede. O computador tem de ficar ligado.
- A plataforma também ignora um arquivo que já recebeu (mesma impressão).

## Instalar

No PowerShell, nesta pasta:

```powershell
.\SincronizarPlanilhas.ps1 -Instalar
```

O comando:
1. Pede a chave do agente: o valor de `PLANILHAS_TOKEN` no Coolify.
2. Guarda a chave cifrada pelo Windows (DPAPI), legível só por este usuário neste computador.
3. Copia o script para `%LOCALAPPDATA%\BradelPlanilhas`.
4. Agenda a tarefa.

## Usar

```powershell
& "$env:LOCALAPPDATA\BradelPlanilhas\SincronizarPlanilhas.ps1" -Agora           # roda já
& "$env:LOCALAPPDATA\BradelPlanilhas\SincronizarPlanilhas.ps1" -Agora -Forcar   # reenvia os dois
& "$env:LOCALAPPDATA\BradelPlanilhas\SincronizarPlanilhas.ps1" -Desinstalar     # tira a tarefa
Get-Content "$env:LOCALAPPDATA\BradelPlanilhas\agente.log" -Tail 20              # o que aconteceu
```

Se o agente parar, a gestão pode enviar os arquivos à mão em **Campo → Dashboard → Planilhas da pasta de rede → ver → Enviar à mão**.

## Na plataforma (Coolify)

| Variável | O que é |
| --- | --- |
| `PLANILHAS_TOKEN` | Chave do agente, com 32 caracteres ou mais. Sem ela, a rota responde 503. |
| `PLANILHAS_GRAVAR` | `false` (padrão): cada envio só calcula e registra o que mudaria. `true`: grava. |
| `PLANILHAS_ORGANIZACAO_ID` | Opcional. Sem ela, usa a `ESPELHO_ORGANIZACAO_ID`. |

Os campos que a planilha traz preenchidos passam a vir dela: o espelho do site deixa de regravá-los.

O resto continua vindo do site:
- status comercial;
- contatos;
- próxima ação;
- o que a equipe muda à mão lá.
