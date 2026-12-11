<#
.SYNOPSIS
  Agente da pasta de rede: envia as planilhas do Dep para a plataforma (manual do site, cap. 13).

.DESCRIPTION
  Le "Cadastros Starlink - consolidado Oficial.xlsm" e "Vivensis_Instaladores_Status_Bradel.xlsx"
  da pasta Matriz\Back office\Dep e envia para https://atendimento.bradel.com.br/api/planilhas-dep.
  So envia o arquivo que mudou (impressao SHA-256); tenta 3 vezes. Le o arquivo mesmo com o Excel
  aberto (copia com compartilhamento de leitura/escrita). Compativel com Windows PowerShell 5.1.

  Arquivos do agente ficam em %LOCALAPPDATA%\BradelPlanilhas:
    config.json   URL, pastas e a chave (cifrada pelo Windows/DPAPI: so este usuario neste computador le)
    estado.json   impressao do ultimo arquivo aceito pela plataforma
    agente.log    historico (gira em 1 MB)

.EXAMPLE
  .\SincronizarPlanilhas.ps1 -Instalar        # pede a chave, copia o agente e agenda a tarefa
  .\SincronizarPlanilhas.ps1 -Agora           # roda ja (so envia o que mudou)
  .\SincronizarPlanilhas.ps1 -Agora -Forcar   # envia os dois arquivos mesmo sem mudanca
  .\SincronizarPlanilhas.ps1 -Desinstalar     # remove a tarefa agendada
#>
[CmdletBinding()]
param(
  [switch]$Instalar,
  [switch]$Desinstalar,
  [switch]$Agora,
  [switch]$Forcar,
  [string]$Url = 'https://atendimento.bradel.com.br/api/planilhas-dep'
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2

$NomeTarefa = 'Plataforma-SincronizarPlanilhas'
$Dir = Join-Path $env:LOCALAPPDATA 'BradelPlanilhas'
$ArqConfig = Join-Path $Dir 'config.json'
$ArqEstado = Join-Path $Dir 'estado.json'
$ArqLog = Join-Path $Dir 'agente.log'
$PastasPadrao = @('\\192.168.172.145\Documentos\Matriz\Back office\Dep', 'U:\Matriz\Back office\Dep')
$Arquivos = @(
  @{ Campo = 'consolidado'; Nome = 'Cadastros Starlink - consolidado Oficial.xlsm' },
  @{ Campo = 'vivensis'; Nome = 'Vivensis_Instaladores_Status_Bradel.xlsx' }
)

function Escrever-Log([string]$Texto) {
  if (-not (Test-Path $Dir)) { New-Item -ItemType Directory -Path $Dir | Out-Null }
  if ((Test-Path $ArqLog) -and ((Get-Item $ArqLog).Length -gt 1MB)) { Move-Item $ArqLog "$ArqLog.1" -Force }
  $linha = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Texto
  Add-Content -Path $ArqLog -Value $linha -Encoding UTF8
  Write-Host $linha
}

function Ler-Json([string]$Caminho) {
  if (-not (Test-Path $Caminho)) { return $null }
  return Get-Content $Caminho -Raw -Encoding UTF8 | ConvertFrom-Json
}

function Salvar-Json([string]$Caminho, $Objeto) {
  $Objeto | ConvertTo-Json -Depth 5 | Set-Content -Path $Caminho -Encoding UTF8
}

function Chave-Do-Agente($Config) {
  $segura = ConvertTo-SecureString $Config.chaveCifrada
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($segura)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

function Achar-Pasta($Config) {
  foreach ($p in $Config.pastas) { if (Test-Path -LiteralPath $p) { return $p } }
  return $null
}

# Copia para o temporario lendo com FileShare.ReadWrite: o Excel aberto na planilha nao impede.
function Copiar-Arquivo([string]$Origem) {
  $destino = Join-Path ([IO.Path]::GetTempPath()) ('bradel-' + [Guid]::NewGuid().ToString('N') + [IO.Path]::GetExtension($Origem))
  $entrada = [IO.File]::Open($Origem, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete)
  try {
    $saida = [IO.File]::Create($destino)
    try { $entrada.CopyTo($saida) } finally { $saida.Dispose() }
  } finally { $entrada.Dispose() }
  return $destino
}

function Impressao([string]$Caminho) {
  return (Get-FileHash -Path $Caminho -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Enviar($Config, $Envios, [bool]$ForcarServidor) {
  Add-Type -AssemblyName System.Net.Http
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $cliente = New-Object System.Net.Http.HttpClient
  $cliente.Timeout = [TimeSpan]::FromMinutes(10)
  $cliente.DefaultRequestHeaders.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue('Bearer', (Chave-Do-Agente $Config))
  $corpo = New-Object System.Net.Http.MultipartFormDataContent
  $fluxos = @()
  try {
    foreach ($e in $Envios) {
      $fluxo = [IO.File]::OpenRead($e.Copia)
      $fluxos += $fluxo
      $parte = New-Object System.Net.Http.StreamContent($fluxo)
      $parte.Headers.ContentType = New-Object System.Net.Http.Headers.MediaTypeHeaderValue('application/octet-stream')
      $corpo.Add($parte, $e.Campo, $e.Nome)
    }
    if ($ForcarServidor) { $corpo.Add((New-Object System.Net.Http.StringContent('1')), 'forcar') }
    $resposta = $cliente.PostAsync($Config.url, $corpo).GetAwaiter().GetResult()
    $texto = $resposta.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    return @{ Status = [int]$resposta.StatusCode; Texto = $texto }
  } finally {
    foreach ($f in $fluxos) { $f.Dispose() }
    $corpo.Dispose()
    $cliente.Dispose()
  }
}

function Rodar([bool]$ForcarEnvio) {
  $config = Ler-Json $ArqConfig
  if ($null -eq $config) { throw "Agente sem configuracao: rode '.\SincronizarPlanilhas.ps1 -Instalar'." }
  $estado = Ler-Json $ArqEstado
  if ($null -eq $estado) { $estado = [pscustomobject]@{} }

  $pasta = Achar-Pasta $config
  if ($null -eq $pasta) { Escrever-Log ('ERRO pasta de rede inacessivel: ' + ($config.pastas -join ' | ')); return 2 }

  $envios = @()
  try {
    foreach ($a in $Arquivos) {
      $origem = Join-Path $pasta $a.Nome
      if (-not (Test-Path -LiteralPath $origem)) { Escrever-Log "AVISO arquivo nao encontrado: $origem"; continue }
      $copia = Copiar-Arquivo $origem
      $hash = Impressao $copia
      $anterior = $null
      $prop = $estado.PSObject.Properties[$a.Campo]
      if ($null -ne $prop) { $anterior = $prop.Value }
      if (-not $ForcarEnvio -and $anterior -eq $hash) { Remove-Item $copia -Force; continue }
      $envios += @{ Campo = $a.Campo; Nome = $a.Nome; Copia = $copia; Hash = $hash }
    }
    if ($envios.Count -eq 0) { Escrever-Log 'Sem mudanca nas planilhas; nada enviado.'; return 0 }

    $nomes = ($envios | ForEach-Object { $_.Nome }) -join ', '
    $esperas = @(0, 30, 120)
    for ($t = 0; $t -lt $esperas.Count; $t++) {
      if ($esperas[$t] -gt 0) { Start-Sleep -Seconds $esperas[$t] }
      try {
        $r = Enviar $config $envios $ForcarEnvio
        if ($r.Status -eq 200) {
          foreach ($e in $envios) { $estado | Add-Member -NotePropertyName $e.Campo -NotePropertyValue $e.Hash -Force }
          Salvar-Json $ArqEstado $estado
          $resumo = $r.Texto
          try {
            $j = $r.Texto | ConvertFrom-Json
            $partes = @()
            foreach ($x in $j.resumos) {
              if ($x.repetido) { $partes += ('{0}: ja recebido' -f $x.arquivo) }
              else { $partes += ('{0}: {1} linha(s), {2} nova(s), {3} atualizada(s), {4} pendencia(s){5}' -f $x.arquivo, $x.linhas, $x.criados, $x.atualizados, $x.pendencias, $(if ($x.simulacao) { ' [simulacao]' } else { '' })) }
            }
            $resumo = $partes -join '; '
          } catch { }
          Escrever-Log "OK enviado ($nomes): $resumo"
          return 0
        }
        # 4xx (chave errada, planilha ilegivel) nao melhora tentando de novo; 409 = ja rodando.
        Escrever-Log ('Tentativa {0}: HTTP {1} {2}' -f ($t + 1), $r.Status, $r.Texto.Substring(0, [Math]::Min(300, $r.Texto.Length)))
        if ($r.Status -ge 400 -and $r.Status -lt 500 -and $r.Status -ne 409 -and $r.Status -ne 429) { return 1 }
      } catch {
        Escrever-Log ('Tentativa {0}: falha de rede: {1}' -f ($t + 1), $_.Exception.Message)
      }
    }
    Escrever-Log "ERRO nao foi possivel enviar ($nomes) depois de 3 tentativas."
    return 1
  } finally {
    foreach ($e in $envios) { if (Test-Path $e.Copia) { Remove-Item $e.Copia -Force -ErrorAction SilentlyContinue } }
  }
}

function Instalar-Agente {
  if (-not (Test-Path $Dir)) { New-Item -ItemType Directory -Path $Dir | Out-Null }
  $config = Ler-Json $ArqConfig
  $chave = $null
  if ($null -ne $config -and $config.chaveCifrada) {
    $resp = Read-Host 'Ja existe uma chave configurada. Trocar? (s/N)'
    if ($resp -ne 's') { $chave = $config.chaveCifrada }
  }
  if ($null -eq $chave) {
    $segura = Read-Host 'Cole a chave do agente (PLANILHAS_TOKEN)' -AsSecureString
    $chave = ConvertFrom-SecureString $segura
  }
  $config = [pscustomobject]@{ url = $Url; pastas = $PastasPadrao; chaveCifrada = $chave }
  Salvar-Json $ArqConfig $config

  $alvo = Join-Path $Dir 'SincronizarPlanilhas.ps1'
  if ($PSCommandPath -ne $alvo) { Copy-Item -LiteralPath $PSCommandPath -Destination $alvo -Force }

  # De meia em meia hora, das 07:30 as 19:30, de segunda a sabado. So envia o que mudou.
  $acao = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "{0}" -Agora' -f $alvo)
  $gatilho = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday, Tuesday, Wednesday, Thursday, Friday, Saturday -At '07:30'
  $repeticao = New-ScheduledTaskTrigger -Once -At '07:30' -RepetitionInterval (New-TimeSpan -Minutes 30) -RepetitionDuration (New-TimeSpan -Hours 12)
  $gatilho.Repetition = $repeticao.Repetition
  $ajustes = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 20) -MultipleInstances IgnoreNew
  $principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName $NomeTarefa -Action $acao -Trigger $gatilho -Settings $ajustes -Principal $principal -Description 'Envia as planilhas da pasta de rede (Dep) para a plataforma Bradel quando mudam.' -Force | Out-Null
  Escrever-Log "Agente instalado em $Dir; tarefa '$NomeTarefa' agendada (seg a sab, 07:30-19:30, a cada 30 min)."
}

if ($Desinstalar) {
  Unregister-ScheduledTask -TaskName $NomeTarefa -Confirm:$false -ErrorAction SilentlyContinue
  Escrever-Log "Tarefa '$NomeTarefa' removida (config e log ficam em $Dir)."
  exit 0
}
if ($Instalar) { Instalar-Agente; exit 0 }
if ($Agora -or $Forcar) { exit (Rodar ([bool]$Forcar)) }
Get-Help $PSCommandPath -Detailed
