#!/bin/sh
# Vigia do Chrome do conector WhatsApp (whatsapp-webjs-prod).
#
# O processo NetworkService do Chrome as vezes trava girando em falso (70-90% de um
# nucleo, sem rede e sem disco). Encerrar so esse processo faz o Chrome recriar o
# servico em segundos e o WhatsApp Web reconecta sozinho, sem QR (medido em 08/12/2026).
#
# Roda pelo cron a cada minuto. Mede cada NetworkService do conector por 15 s; se ficar
# acima de LIMITE_PCT em VEZES_SEGUIDAS medicoes seguidas, encerra o processo. No maximo
# MAX_POR_HORA encerramentos por hora, para nunca entrar em laco.
#
# Log: /var/log/vigia-chrome-conector.log (e syslog, tag vigia-chrome-conector).

PREFIXO_CONTAINER="${PREFIXO_CONTAINER:-g110tls1elzyzlceukoeyzge}"
LIMITE_PCT="${LIMITE_PCT:-40}"
VEZES_SEGUIDAS="${VEZES_SEGUIDAS:-3}"
MAX_POR_HORA="${MAX_POR_HORA:-3}"
JANELA_S=15
ESTADO=/var/lib/vigia-chrome-conector
LOG=/var/log/vigia-chrome-conector.log

mkdir -p "$ESTADO"
registrar() {
  echo "$(date '+%F %T') $*" >> "$LOG"
  logger -t vigia-chrome-conector "$*" 2>/dev/null || true
}

# Impede duas execucoes ao mesmo tempo.
exec 9>"$ESTADO/trava"
flock -n 9 || exit 0

CONTAINER=$(docker ps --format '{{.Names}}' | grep "^$PREFIXO_CONTAINER" | head -1)
[ -n "$CONTAINER" ] || exit 0

PIDS=$(docker top "$CONTAINER" -eo pid,args 2>/dev/null | grep 'network.mojom.NetworkService' | awk '{print $1}')
[ -n "$PIDS" ] || exit 0

TICKS=$(getconf CLK_TCK)
tempo_cpu() { awk '{print $14 + $15}' "/proc/$1/stat" 2>/dev/null; }

for PID in $PIDS; do
  A=$(tempo_cpu "$PID"); [ -n "$A" ] || continue
  sleep "$JANELA_S"
  B=$(tempo_cpu "$PID"); [ -n "$B" ] || continue
  PCT=$(( (B - A) * 100 / (TICKS * JANELA_S) ))
  CONTADOR="$ESTADO/alto-$PID"

  if [ "$PCT" -lt "$LIMITE_PCT" ]; then
    rm -f "$CONTADOR"
    continue
  fi

  N=$(( $(cat "$CONTADOR" 2>/dev/null || echo 0) + 1 ))
  echo "$N" > "$CONTADOR"
  registrar "pid=$PID cpu=${PCT}% alto ${N}/${VEZES_SEGUIDAS}"
  [ "$N" -ge "$VEZES_SEGUIDAS" ] || continue

  RECENTES=$(find "$ESTADO" -name 'encerrado-*' -mmin -60 | wc -l)
  if [ "$RECENTES" -ge "$MAX_POR_HORA" ]; then
    registrar "pid=$PID continua alto, mas ja houve $RECENTES encerramentos na ultima hora; nao encerra (verificar a linha manualmente)"
    continue
  fi

  kill "$PID" && touch "$ESTADO/encerrado-$(date +%s)-$PID"
  rm -f "$CONTADOR"
  registrar "pid=$PID ENCERRADO (cpu=${PCT}% por $N medicoes seguidas); o Chrome recria o servico de rede"
done

# Limpeza: contadores de processos que ja nao existem e marcas com mais de 1 dia.
for F in "$ESTADO"/alto-*; do
  [ -e "$F" ] || continue
  [ -d "/proc/${F##*-}" ] || rm -f "$F"
done
find "$ESTADO" -name 'encerrado-*' -mmin +1440 -delete
