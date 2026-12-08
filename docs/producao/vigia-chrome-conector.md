# Vigia do Chrome do conector WhatsApp

Instalado na VPS de producao em 08/12/2026, fora do Coolify:

- Script: `/usr/local/bin/vigia-chrome-conector.sh` (copia neste diretorio)
- Cron: `/etc/cron.d/vigia-chrome-conector` com `* * * * * root /usr/local/bin/vigia-chrome-conector.sh`
- Log: `/var/log/vigia-chrome-conector.log` (so escreve quando a CPU passa do limite) e syslog, tag `vigia-chrome-conector`
- Estado: `/var/lib/vigia-chrome-conector`

## Por que existe

Em 08/12/2026 a VPS estava lenta e a API usava menos de 1% de CPU. O maior consumidor era o
processo `NetworkService` do Chrome da linha vendedor-6d7a58cf no conector `whatsapp-webjs-prod`:
55-90% de um nucleo, sem trafego de rede e sem gravacao em disco (laco interno do Chrome).
Encerrar so esse processo fez o Chrome recria-lo em segundos; o WhatsApp Web reconectou sozinho,
sem QR, e o novo processo ficou em ~0%.

## Regra

A cada minuto mede cada `NetworkService` do conector por 15 s. Acima de 40% de um nucleo em 3
medicoes seguidas, encerra o processo. No maximo 3 encerramentos por hora; passou disso, so
registra no log (verificar a linha manualmente). Limites ajustaveis por variavel no cron:
`LIMITE_PCT`, `VEZES_SEGUIDAS`, `MAX_POR_HORA`, `PREFIXO_CONTAINER`.

O prefixo do container (`g110tls1elzyzlceukoeyzge`) e o UUID do app `whatsapp-webjs-prod` no
Coolify; se o app for recriado com outro UUID, ajustar.

## Desligar

```sh
rm /etc/cron.d/vigia-chrome-conector
```
