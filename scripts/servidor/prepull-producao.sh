#!/bin/sh
# Baixa no servidor a imagem de producao assim que o GitHub a publica.
#
# O build do Coolify (Dockerfile.producao = FROM ghcr.io/...:<sha>) cai com
# exit 255 quando ele mesmo baixa a imagem: o SSH do Coolify derruba a sessao
# que fica minutos sem log. Com a imagem ja no servidor, o build leva segundos.
# O deploy e disparado pelo job `implantar` de .github/workflows/imagem-producao.yml,
# que espera este script e tenta de novo se o build falhar.
#
# Instalado em /usr/local/bin/prepull-producao.sh; roda pelo cron
# /etc/cron.d/prepull-producao (a cada 2 min). Log: /var/log/prepull-producao.log.
# A branch de producao fica em /etc/prepull-producao.branch (uma linha).
set -eu

exec 9>/var/lock/prepull-producao.lock
flock -n 9 || exit 0

REPO=Bradel26/plataforma-atendimento-
IMAGEM=ghcr.io/bradel26/plataforma-atendimento
BRANCH=$(cat /etc/prepull-producao.branch 2>/dev/null || echo release/resumos-reabertura-2026-11-26)

# Uma chamada a API publica do GitHub por rodada (limite: 60 por hora).
sha=$(curl -fsS --max-time 20 "https://api.github.com/repos/$REPO/branches/$BRANCH" | jq -r '.commit.sha // empty') || exit 0
[ -n "$sha" ] || exit 0

# Ja esta aqui: nada a fazer.
docker image inspect "$IMAGEM:$sha" >/dev/null 2>&1 && exit 0

# A imagem ainda nao foi publicada (workflow rodando ou falhou): tenta na proxima.
docker manifest inspect "$IMAGEM:$sha" >/dev/null 2>&1 || exit 0

inicio=$(date +%s)
echo "$(date -Is) baixando $sha ($BRANCH)"
if docker pull -q "$IMAGEM:$sha" >/dev/null; then
  echo "$(date -Is) pronto $sha em $(( $(date +%s) - inicio ))s"
else
  echo "$(date -Is) ERRO ao baixar $sha"
fi
